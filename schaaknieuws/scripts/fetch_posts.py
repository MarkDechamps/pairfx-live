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


def excerpt(markup):
    """Plain-text teaser: a short quote that sends the reader to the source."""
    text = html.unescape(re.sub(r"<[^>]+>", " ", markup or ""))
    # WordPress appends "Het bericht X verscheen eerst op Y." to descriptions.
    text = re.split(r"\b(?:Het bericht|The post) ", text)[0]
    text = " ".join(text.split())
    if len(text) <= EXCERPT_LENGTH:
        return text
    return text[:EXCERPT_LENGTH].rsplit(" ", 1)[0] + "…"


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
