"""Reads and writes `news.json`, merging new items with the previous run.

The previous `news.json` is the dedupe state: there is no database.
"""

import json
import logging
import os
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

from pydantic import ValidationError

from scraper.dedupe import item_id
from scraper.models import NewsFeed, NewsItem, TopStory

log = logging.getLogger(__name__)


class StoreError(Exception):
    """The existing news.json can't be read. Raised instead of silently discarding history."""


def load_existing(path: Path) -> list[NewsItem]:
    """Load items from a previous run.

    A missing file means a first run. Individual invalid items are dropped with a warning.
    Raises `StoreError` if the file as a whole is unreadable, so the caller can stop rather
    than overwrite it.
    """
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_bytes().decode("utf-8"))
        raw_items = data["items"]
        if not isinstance(raw_items, list):
            raise TypeError("'items' is not a list")
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError) as exc:
        raise StoreError(f"Can't read {path}: {exc!r}") from exc

    items = []
    for index, raw in enumerate(raw_items):
        try:
            item = NewsItem.model_validate(raw)
            # Re-derive the id so changes to URL normalisation don't create duplicates.
            items.append(item.model_copy(update={"id": item_id(item.url)}))
        except (ValidationError, ValueError) as exc:
            reason = exc.errors()[0]["msg"] if isinstance(exc, ValidationError) else exc
            log.warning("Dropping invalid item %d from %s: %s", index, path, reason)
    return items


def load_top_stories(path: Path) -> tuple[list[TopStory], list[TopStory]]:
    """Current and past top stories from a previous run. Anything unreadable counts as none:
    they are recomputed every run, so losing them only costs some stability."""
    try:
        data = json.loads(path.read_bytes().decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return [], []

    def stories(key: str) -> list[TopStory]:
        raw_stories = data.get(key) if isinstance(data, dict) else None
        out = []
        for raw in raw_stories if isinstance(raw_stories, list) else []:
            try:
                out.append(TopStory.model_validate(raw))
            except ValidationError:
                continue
        return out

    return stories("top_stories"), stories("past_top_stories")


def _sort_key(item: NewsItem) -> datetime:
    return item.published_at or item.fetched_at


def is_blog(item: NewsItem) -> bool:
    """A shown blog post (engineering blog, or `blog` set): kept longer than news.

    Only reviewed-and-kept items count, so an engineering feed's backlog of old posts (never
    reviewed, as they're pruned like news) isn't hoarded.
    """
    return item.review == "kept" and (item.engineering or item.blog is True)


def merge(
    existing: list[NewsItem],
    fresh: list[NewsItem],
    now: datetime,
    max_age: timedelta,
    max_items: int,
    blog_max_age: timedelta | None = None,
    max_blog_items: int = 0,
) -> list[NewsItem]:
    """Dedupe by id, drop items older than `max_age`, sort newest first, cap at `max_items`.

    Blog posts (see `is_blog`) have their own limits, `blog_max_age` and `max_blog_items`, so
    they outlast the news and never count towards `max_items`. Without `blog_max_age` they're
    treated like news.

    An item already in `existing` keeps its original `fetched_at` (and review and score),
    but takes the fresh copy's discussion counts. Undated items are aged by
    `fetched_at`, so one that is still in its feed is kept past `max_age`. Otherwise it would
    be pruned and then re-fetched as new on the next run.
    """
    fresh_ids = {item.id for item in fresh}
    by_id: dict[str, NewsItem] = {}
    for item in [*existing, *fresh]:
        kept = by_id.setdefault(item.id, item)
        if kept is item or not item.discussion_url:
            continue
        # Discussion counts grow between runs: take the latest, keep everything else. The
        # summary too, as aggregator summaries are mostly the boilerplate those come from.
        update: dict = {"summary": item.summary}
        if item.source_id != kept.source_id:
            # Another source's copy of the same article: never lose the first one's summary.
            update["summary"] = kept.summary or item.summary
        # Only Hacker News has points: a copy without them must not wipe the ones we have.
        if item.points is not None or kept.points is None:
            update |= {
                "discussion_url": item.discussion_url,
                "points": item.points,
                "comments": item.comments,
            }
        by_id[item.id] = kept.model_copy(update=update)

    def keep(item: NewsItem, cutoff: datetime) -> bool:
        if _sort_key(item) >= cutoff:
            return True
        return item.published_at is None and item.id in fresh_ids

    def newest(items: list[NewsItem], cutoff: datetime, limit: int) -> list[NewsItem]:
        kept = [i for i in items if keep(i, cutoff)]
        kept.sort(key=_sort_key, reverse=True)
        return kept[:limit]

    if blog_max_age is None:
        return newest(list(by_id.values()), now - max_age, max_items)
    blogs = [i for i in by_id.values() if is_blog(i)]
    news = [i for i in by_id.values() if not is_blog(i)]
    merged = newest(news, now - max_age, max_items) + newest(
        blogs, now - blog_max_age, max_blog_items
    )
    merged.sort(key=_sort_key, reverse=True)
    return merged


def write_feed(
    path: Path,
    items: list[NewsItem],
    generated_at: datetime,
    top_stories: list[TopStory] | None = None,
    past_top_stories: list[TopStory] | None = None,
) -> None:
    """Write atomically so the dashboard never reads a half-written file.

    The parent directory must already exist: a wrong path should fail, not create
    directories somewhere unexpected.
    """
    if not path.parent.is_dir():
        raise StoreError(f"Output directory does not exist: {path.parent}")
    feed = NewsFeed(
        generated_at=generated_at,
        items=items,
        top_stories=top_stories or [],
        past_top_stories=past_top_stories or [],
    )
    payload = feed.model_dump_json(indent=2)
    with tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=path.parent, prefix=f".{path.name}.", suffix=".tmp", delete=False
    ) as tmp:
        tmp_path = Path(tmp.name)
        try:
            tmp.write(payload + "\n")
            tmp.flush()
            os.fsync(tmp.fileno())
        except BaseException:
            tmp.close()
            tmp_path.unlink(missing_ok=True)
            raise
    try:
        os.chmod(tmp_path, 0o644)  # NamedTemporaryFile is 0600; the site needs it world-readable
        os.replace(tmp_path, path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise
