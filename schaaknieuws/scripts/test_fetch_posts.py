import unittest

from fetch_posts import build, excerpt, parse_feed

SOURCE = {"name": "Test", "country": "BE", "type": "blog", "site": "https://x.be/", "feed": "https://x.be/feed"}


def rss(*items):
    body = "".join(f"<item><title>{t}</title><link>{u}</link><pubDate>{d}</pubDate></item>" for t, u, d in items)
    return f"<rss><channel>{body}</channel></rss>".encode()


class FetchPostsTest(unittest.TestCase):
    def test_parses_rss_newest_first(self):
        posts = parse_feed(rss(("Oud", "https://x.be/1", "Mon, 07 Dec 2026 10:00:00 +0000"),
                               ("Nieuw", "https://x.be/2", "Fri, 01 Jan 2027 20:33:03 GMT")), SOURCE)
        self.assertEqual(["Nieuw", "Oud"], [p["title"] for p in posts])

    def test_parses_atom(self):
        feed = (b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>A</title>'
                b'<link href="https://x.be/a"/><updated>2027-01-01T10:00:00Z</updated></entry></feed>')
        self.assertEqual("https://x.be/a", parse_feed(feed, SOURCE)[0]["url"])

    def test_skips_unsafe_links(self):
        self.assertEqual([], parse_feed(rss(("X", "javascript:alert(1)", "Fri, 01 Jan 2027 20:00:00 GMT")), SOURCE))

    def test_excerpt_strips_markup_and_wordpress_footer(self):
        self.assertEqual("Mat in 2 & meer", excerpt("<p>Mat in <b>2</b> &amp; meer</p> Het bericht X verscheen eerst op Y."))
        self.assertTrue(excerpt("woord " * 100).endswith("…"))

    def test_takes_picture_from_feed_and_skips_emoji(self):
        feed = (b'<rss><channel><item><title>A</title><link>https://x.be/a</link>'
                b'<pubDate>Fri, 01 Jan 2027 20:00:00 GMT</pubDate><description>'
                b'&lt;img src="https://s.w.org/emoji/1.png"&gt; &lt;img class="x" src="https://x.be/foto.jpg"&gt;'
                b'</description></item></channel></rss>')
        self.assertEqual("https://x.be/foto.jpg", parse_feed(feed, SOURCE)[0]["image"])

    def test_looks_up_missing_picture_once(self):
        asked = []

        def fetch(url):
            asked.append(url)
            if url == SOURCE["feed"]:
                return rss(("A", "https://x.be/a", "Fri, 01 Jan 2027 20:00:00 GMT"))
            return b'<meta property="og:image" content="https://x.be/og.jpg">'

        first = build([SOURCE], {}, fetch)
        self.assertEqual("https://x.be/og.jpg", first["posts"][0]["image"])
        build([SOURCE], first, fetch)
        self.assertEqual(1, asked.count("https://x.be/a"))

    def test_failed_source_keeps_previous_posts(self):
        def fail(url):
            raise OSError("403")
        previous = {"posts": [{"source": "Test", "date": "2026-01-01", "title": "Bewaard"}]}
        result = build([SOURCE], previous, fail)
        self.assertEqual("Bewaard", result["posts"][0]["title"])
        self.assertFalse(result["sources"][0]["ok"])


if __name__ == "__main__":
    unittest.main()
