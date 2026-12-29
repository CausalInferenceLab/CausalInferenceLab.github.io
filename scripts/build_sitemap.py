"""Write sitemap.xml for the whole causalinferencelab.github.io domain.

The hub owns the domain root, so its sitemap also lists the team's other sites served under it
(the web book, Causal Studio and the rest, from data/repos.json) and the pages of those sites that the
library links to: several of them have no working sitemap of their own.
lastmod is written only where the date is known (articles); search engines ignore a date that changes on
every deploy. Run after the other build scripts in the deploy workflow; the file is not committed.
"""
import os
import sys
from urllib.parse import quote, urlsplit, urlunsplit
from xml.sax.saxutils import escape

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_articles import path_of, today  # noqa: E402
from build_builders import ROOT, SITE, load  # noqa: E402

BASE = SITE + "/"


def clean(url):
    p = urlsplit(url)
    return urlunsplit((p.scheme, p.netloc, quote(p.path, safe="/%"), "", ""))


def main():
    live = [a for a in load("articles.json") if a["date"] <= today() and not a.get("url")]
    topics = load("topics.json")["topics"]
    changed = {f"{SITE}{path_of(a)}": a.get("updated") or a["date"] for a in live}
    if live:
        changed[BASE + "articles/"] = max(changed.values())
    urls = [BASE] + [BASE + p for p in ("articles/", "topics/", "topics/glossary.html", "library.html", "lounge.html", "about.html", "game.html", "lab.html", "builders/")]
    urls += [SITE + path_of(a) for a in live]
    urls += [f"{BASE}topics/{t['id']}.html" for t in topics]
    urls += [f"{BASE}builders/{b['slug']}.html" for b in load("builders.json") if b.get("slug")]
    for r in load("repos.json"):
        site = (r.get("site") or "").split("#")[0]
        if site.startswith(BASE) and "." not in site.rstrip("/").rsplit("/", 1)[-1] and not site.endswith("/"):
            site += "/"
        if site.startswith(BASE):
            urls.append(clean(site))
    urls += [clean(i["url"]) for t in topics for i in t["items"] if i["url"].startswith(BASE)]
    rows = []
    for loc in dict.fromkeys(urls):
        day = f"<lastmod>{changed[loc]}</lastmod>" if loc in changed else ""
        rows.append(f"  <url><loc>{escape(loc)}</loc>{day}</url>")
    xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(rows) + "\n</urlset>\n"
    with open(os.path.join(ROOT, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"sitemap.xml: {len(rows)} URLs")


if __name__ == "__main__":
    main()
