"""Collect the feeds in sources.json into posts.json. Standard library only."""
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PER_SOURCE = 8
EXCERPT_LENGTH = 200
ATOM = "{http://www.w3.org/2005/Atom}"
MEDIA = "{http://search.yahoo.com/mrss/}"
CONTENT = "{http://purl.org/rss/1.0/modules/content/}encoded"
# Emoji, avatars and tracking pixels are <img> tags too.
NOT_A_PICTURE = ("s.w.org/", "gravatar.com/", "/emoji/", "feedburner.com/", "stats.wp.com/",
                 "/wp-content/plugins/")  # e.g. the pieces of an embedded chess diagram


def excerpt(markup):
    """Plain-text teaser: a short quote that sends the reader to the source."""
    text = html.unescape(re.sub(r"<[^>]+>", " ", markup or ""))
    # WordPress appends "Het bericht X verscheen eerst op Y." to descriptions.
    text = re.split(r"\b(?:Het bericht|The post) ", text)[0]
    text = " ".join(text.split())
    if len(text) <= EXCERPT_LENGTH:
        return text
    return text[:EXCERPT_LENGTH].rsplit(" ", 1)[0] + "…"


def usable_image(url):
    """The url if it looks like a real picture that an https page can show, else ""."""
    url = html.unescape(url or "").strip()
    if not url.startswith("https://") or any(part in url for part in NOT_A_PICTURE):
        return ""
    # Substack links to a 1456px wide version; the page never shows it that large.
    return url.replace("w_1456,", "w_640,") if url.startswith("https://substackcdn.com/") else url


def feed_image(item):
    enclosure = item.find("enclosure")
    if enclosure is not None and enclosure.get("type", "").startswith("image"):
        candidates = [enclosure.get("url")]
    else:
        candidates = []
    candidates += [e.get("url") for tag in ("thumbnail", "content") for e in item.findall(MEDIA + tag)]
    markup = (item.findtext(CONTENT) or "") + (item.findtext("description") or "")
    candidates += re.findall(r"""<img[^>]+?\ssrc=["']([^"']+)""", markup)
    return next(filter(None, map(usable_image, candidates)), "")


def page_image(url, fetch):
    """The article's own link-preview picture (og:image), for feeds that carry none."""
    page = fetch(url).decode("utf-8", "replace")
    for tag in re.findall(r"<meta\s[^>]*>", page):
        if re.search(r"""property=["']og:image["']""", tag):
            content = re.search(r"""content=["']([^"']+)""", tag)
            return usable_image(content.group(1)) if content else ""
    return ""


def add_missing_images(posts, previous, fetch):
    """Looks each article up once; "image": "" records that there is none."""
    known = {p["url"]: p["image"] for p in previous.get("posts", []) if "image" in p}
    for post in posts:
        if post.get("image"):
            continue
        if post["url"] in known:
            post["image"] = known[post["url"]]
            continue
        try:
            post["image"] = page_image(post["url"], fetch)
        except Exception as error:  # try again on the next run
            print(f"WARNING image for {post['url']}: {error}", file=sys.stderr)


def parse_date(value):
    if not value:
        return None
    try:
        date = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        try:
            date = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if date.tzinfo is None:
        date = date.replace(tzinfo=timezone.utc)
    return date.astimezone(timezone.utc)


def parse_feed(data, source):
    """Posts from an RSS or Atom document, newest first."""
    root = ET.fromstring(data.strip())
    posts = []
    for item in root.findall(".//item") or root.findall(ATOM + "entry"):
        link = item.findtext("link")
        if not link:
            element = item.find(ATOM + "link")
            link = element.get("href") if element is not None else None
        title = item.findtext("title") or item.findtext(ATOM + "title")
        date = parse_date(item.findtext("pubDate") or item.findtext(ATOM + "published")
                          or item.findtext(ATOM + "updated"))
        if not (title and date and link and link.strip().startswith(("https://", "http://"))):
            continue
        posts.append({
            "title": " ".join(html.unescape(title).split()),
            "url": link.strip(),
            "date": date.isoformat(),
            "source": source["name"],
            "excerpt": excerpt(item.findtext("description") or item.findtext(ATOM + "summary")),
        })
        image = feed_image(item)
        if image:
            posts[-1]["image"] = image
    posts.sort(key=lambda post: post["date"], reverse=True)
    return posts[:PER_SOURCE]


def download(url):
    request = urllib.request.Request(url, headers={"User-Agent": "schaaknieuws-feed-reader/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def build(sources, previous, fetch=download):
    """A source that fails keeps the posts it had in the previous run."""
    posts, statuses = [], []
    for source in sources:
        try:
            found, ok = parse_feed(fetch(source["feed"]), source), True
        except Exception as error:  # one broken site must not stop the others
            print(f"WARNING {source['name']}: {error}", file=sys.stderr)
            found = [p for p in previous.get("posts", []) if p["source"] == source["name"]]
            ok = False
        if ok:
            add_missing_images(found, previous, fetch)
        posts.extend(found)
        statuses.append({key: source[key] for key in ("name", "country", "type", "site")} | {"ok": ok})
    posts.sort(key=lambda post: post["date"], reverse=True)
    return {"sources": statuses, "posts": posts}


def main():
    sources = json.loads((ROOT / "sources.json").read_text(encoding="utf-8"))
    target = ROOT / "posts.json"
    previous = json.loads(target.read_text(encoding="utf-8")) if target.exists() else {}
    result = build(sources, previous)
    if not any(source["ok"] for source in result["sources"]):
        sys.exit("Every feed failed; posts.json left untouched.")
    # Only rewrite on a real change, so the scheduled job does not commit every run.
    if all(result[key] == previous.get(key) for key in ("sources", "posts")):
        print("No changes.")
        return
    result["updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    target.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(result['posts'])} posts written.")


if __name__ == "__main__":
    main()
