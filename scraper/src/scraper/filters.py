"""Rules that need no Gemini: exclusions, applied before it sees anything, and blog posts.

The exclusions catch the obvious cases cheaply and deterministically. Gemini's review catches
the rest.
"""

import re
from urllib.parse import urlsplit

from scraper.models import NewsItem

# Personal code repositories, gists and other code-hosting pages.
CODE_HOSTS = {
    "github.com",
    "gist.github.com",
    "gitlab.com",
    "codeberg.org",
    "bitbucket.org",
    "git.sr.ht",
    "sr.ht",
}

# Shopping and promotional headlines. Narrow on purpose: "Capita's outsourcing deal" or
# "Amazon's $1B plan" must not match. Anything subtler is left to Gemini.
PROMO_PATTERNS = re.compile(
    r"""
      \b(prime\ (big\ deal\ )?days?|black\ friday|cyber\ monday)\b
    | \bbest\b.*\bdeals\b
    | \bdeals?\ (on|for)\ (your|the\ best)\b
    | \bdon[’']t\ miss\ this\b.*\bdeal\b
    | \b\d+%\ off\b
    | \$\d+(\.\d\d)?\ off\b
    | \b(coupon|promo\ code|discount\ code|voucher\ code)s?\b
    | \bgift\ guide\b
    | \bon\ sale\b
    """,
    re.IGNORECASE | re.VERBOSE,
)


# Sites whose pages aren't blog posts: papers, videos, discussions, archives and news.
NOT_BLOG_HOSTS = CODE_HOSTS | {
    "acm.org",
    "archive.org",
    "arxiv.org",
    "doi.org",
    "lobste.rs",
    "lwn.net",
    "news.ycombinator.com",
    "phoronix.com",
    "reddit.com",
    "theregister.com",
    "vimeo.com",
    "wikipedia.org",
    "youtu.be",
    "youtube.com",
}
NOT_BLOG_SUBDOMAINS = re.compile(r"(bugs|community|discourse|discuss|docs|forum|groups|lists|wiki)\.")
# Quotations, project launches and releases ("PostgreSQL 19 Released"). A version at the end
# only means a release after a name of up to three words ("datasette 1.0a47"): "Making
# searchsorted up to 25x Faster in NumPy 2.5" is a post.
NOT_BLOG_TITLES = re.compile(
    r"""
      ^(quoting|show\ hn|ask\ hn|tell\ hn)\b
    | ^(\S+\s+){0,2}\S*\bv?\d+(\.\d+)+\w*$
    | \breleased?$
    """,
    re.IGNORECASE | re.VERBOSE,
)


def is_blog_post(item: NewsItem) -> bool:
    """Whether an item from a source marked `blogs` is a blog post, by its link and title.

    A rule, not Gemini's call: asked every hour, it changed its mind and missed most posts.
    """
    parts = urlsplit(item.url)
    host = (parts.hostname or "").removeprefix("www.")
    path = parts.path.rstrip("/").lower()
    if any(host == h or host.endswith(f".{h}") for h in NOT_BLOG_HOSTS):
        return False
    if not (path or parts.query) or path.endswith(".pdf") or NOT_BLOG_SUBDOMAINS.match(host):
        return False  # a bare domain (without even a ?query) is a project's or tool's home page
    return not NOT_BLOG_TITLES.search(item.title.strip())


def exclusion_reason(item: NewsItem) -> str | None:
    host = (urlsplit(item.url).hostname or "").removeprefix("www.")
    if host in CODE_HOSTS:
        return "code hosting"
    if PROMO_PATTERNS.search(item.title):
        return "promotion"
    return None


def apply_rules(items: list[NewsItem]) -> tuple[list[NewsItem], dict[str, str]]:
    """Mark pending items that match a rule as excluded. Returns the items and {id: reason}."""
    excluded: dict[str, str] = {}
    out = []
    for item in items:
        reason = exclusion_reason(item) if item.review == "pending" else None
        if reason:
            excluded[item.id] = reason
            item = item.model_copy(update={"review": "excluded"})
        out.append(item)
    return out, excluded
