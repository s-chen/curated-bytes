import pytest

from scraper.filters import apply_rules, exclusion_reason, is_blog_post

from conftest import NOW, make_item


@pytest.mark.parametrize(
    "url",
    [
        "https://github.com/someone/project",
        "https://www.github.com/someone/project",
        "https://gist.github.com/someone/abc",
        "https://gitlab.com/someone/project",
        "https://codeberg.org/someone/project",
    ],
)
def test_code_hosting_links_are_excluded(url):
    assert exclusion_reason(make_item("x", NOW, url=url)) == "code hosting"


@pytest.mark.parametrize(
    "title",
    [
        "The best early October Prime Day deals happening now",
        "The Best Early Amazon Echo Deals (and the Worst) Ahead of Prime Big Deal Days",
        "Affected by layoffs? Don’t miss this $75 deal for your TechCrunch Disrupt 2026 Expo+ Pass",
        "Black Friday 2026: what to expect",
        "Get 40% off a VPN this week",
        "$50 off the Pixel 11",
        "Our favourite promo codes for October",
        "The 2026 gift guide for developers",
        "The Steam Deck is on sale again",
    ],
)
def test_promotional_titles_are_excluded(title):
    assert exclusion_reason(make_item("x", NOW, title=title)) == "promotion"


@pytest.mark.parametrize(
    "title",
    [
        "Sopra Steria widens legal challenge to Capita's Whitehall outsourcing deal",
        "Amazon’s $1B plan to combat data center backlash draws more backlash",
        "Microsoft closes deal to buy a games studio",
        "The 7-year-old Nvidia Shield TV is now $100 more expensive due to AI",
        "Why sales of EVs are slowing",
    ],
)
def test_ordinary_news_is_not_excluded(title):
    assert exclusion_reason(make_item("x", NOW, title=title)) is None


def test_github_blog_is_not_a_code_host():
    assert exclusion_reason(make_item("x", NOW, url="https://github.blog/news/x")) is None


def test_apply_rules_only_touches_pending_items():
    promo = "Huge Black Friday savings"
    items = [
        make_item("p", NOW, title=promo),
        make_item("k", NOW, title=promo, review="kept"),
        make_item("ok", NOW),
    ]
    out, excluded = apply_rules(items)
    assert [i.review for i in out] == ["excluded", "kept", "pending"]
    assert excluded == {"p": "promotion"}


@pytest.mark.parametrize(
    "url, title",
    [
        ("https://alistair.sh/thenables", "Fixing a WebKit bug"),
        ("https://blog.jetbrains.com/rust/2026/debugging", "Debugging Rust in 2026"),
        ("https://blog.x.com/en/engineering/rebuilding", "Rebuilding the town square from scratch"),
        ("https://simonwillison.net/2026/Dec/13/shot-scraper/", "shot-scraper video, to help agents"),
        ("https://example.com/numpy", "Making np.searchsorted up to 25× Faster in NumPy 2.5"),
        ("https://blog.nil.im/?88", "Porting to a new compiler"),
    ],
)
def test_blog_posts(url, title):
    assert is_blog_post(make_item("x", NOW, url=url, title=title))


@pytest.mark.parametrize(
    "url, title",
    [
        ("https://arxiv.org/abs/2607.02512", "Program-as-Weights"),
        ("https://dl.acm.org/doi/10.1145/38304", "Validating an Object Store"),
        ("https://www.youtube.com/watch?v=x", "The Invisible Prison"),
        ("https://lobste.rs/s/abc/what", "What are you doing this week?"),
        ("https://discourse.nixos.org/t/colmena", "NixOS deployment tool Colmena"),
        ("https://example.com/paper.pdf", "Understanding is Compression"),
        ("https://ant-lang.org/", "Ant Programming Language"),
        ("https://simonwillison.net/2026/Dec/1/datasette/", "datasette 1.0a47"),
        ("https://example.com/news", "Context-Generic Programming v0.8.0"),
        ("https://simonwillison.net/2026/Nov/25/x/", "Quoting Scott Aaronson"),
        ("https://www.postgresql.org/about/news/1", "PostgreSQL 19 Released"),
    ],
)
def test_not_blog_posts(url, title):
    assert not is_blog_post(make_item("x", NOW, url=url, title=title))
