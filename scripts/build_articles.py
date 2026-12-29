"""Build one page per article, the article index, the feed and the pages that forward old addresses.

Reads data/articles.json, articles/*.md and data/redirects.json, and writes

    articles/<slug>.html   the article with its text, title and description in the HTML itself, so search
                           engines, link previews and AI assistants can read it without running scripts
    articles/index.html    every published article, by series
    feed.xml               RSS, newest first
    <old address>.html     for each entry of data/redirects.json: a page that forwards to the new address

An article opens on its date (Korean time). Its page is built AHEAD days early and marked noindex, because
the site is rebuilt once a day while the lists open the article at midnight. Until its day nothing links to
the page and it is not in the index, the feed or the sitemap.

The output is generated, so it is not committed; the deploy workflow runs this script. To preview:

    python3 scripts/build_articles.py --all && python3 -m http.server 8000

--all also builds the articles that are still waiting for their day.
"""
import datetime
import json
import os
import re
import subprocess
import sys
from email.utils import format_datetime
from urllib.parse import quote

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_builders import ROOT, SITE, avatar, builder_stats, esc, head, load, safe_url  # noqa: E402

HUB = "Causal Inference Hub"
TEAM = "가짜연구소 인과추론팀"
KST = datetime.timezone(datetime.timedelta(hours=9))
AHEAD = 2
CHARS_PER_MINUTE = 500
ARTICLES = f"{SITE}/articles/"

FOOT = """<footer class="site-footer">
  <div class="wrap footer-row">
    <div><p class="footer-brand">가짜연구소 인과추론팀</p><p>고칠 곳을 찾으셨다면 <a href="https://github.com/CausalInferenceLab/CausalInferenceLab.github.io/issues" target="_blank" rel="noopener">이슈</a>로 알려 주세요.</p></div>
    <ul class="footer-links"><li><a href="/">허브</a></li><li><a href="/articles/">연재 글</a></li><li><a href="/topics/">주제별 자료</a></li><li><a href="/topics/glossary.html">용어집</a></li><li><a href="/builders/">Builder</a></li><li><a href="https://github.com/CausalInferenceLab" target="_blank" rel="noopener">GitHub</a></li></ul>
  </div>
</footer>
<script src="/assets/js/track.js" defer></script>
<script src="/assets/js/passport.js" defer></script>
<script src="/assets/js/header.js" defer></script>
<script src="/assets/js/post.js" defer></script>
<script src="/assets/js/experiment.js" defer></script>
<script src="/assets/js/helper.js" defer></script>
</body>
</html>
"""


def today():
    return datetime.datetime.now(KST).date().isoformat()


def dot(iso):
    return iso.replace("-", ".")


def jsonld(*things):
    """Structured data. "<" is escaped so the text can never close the script element."""
    graph = {"@context": "https://schema.org", "@graph": list(things)}
    return '\n<script type="application/ld+json">' + json.dumps(graph, ensure_ascii=False).replace("<", "\\u003c") + "</script>"


def crumbs(*steps):
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i, "name": name, "item": url} for i, (name, url) in enumerate(steps, 1)]}


PUBLISHER = {"@type": "Organization", "@id": f"{SITE}/#org", "name": TEAM, "url": f"{SITE}/",
             "logo": {"@type": "ImageObject", "url": f"{SITE}/assets/img/team-mark.png"}}
FEED = f'\n<link rel="alternate" type="application/rss+xml" title="{HUB} 연재" href="/feed.xml">'


def write(path, text):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8") as f:
        f.write(text)


def path_of(a):
    return f"/articles/{a['slug']}.html"


def share_image(slug):
    own = f"assets/og/articles/{slug}.jpg"
    return f"{SITE}/{own}" if os.path.exists(os.path.join(ROOT, own)) else f"{SITE}/assets/img/og-hub.png"


def render(articles):
    texts = {}
    for a in articles:
        with open(os.path.join(ROOT, "articles", f"{a['slug']}.md"), encoding="utf-8") as f:
            texts[a["slug"]] = f.read()
    out = subprocess.run(["node", os.path.join(ROOT, "scripts", "render_markdown.js")],
                         input=json.dumps(texts), capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def link_articles(html, me, by_slug):
    """Articles point at each other as [title](#slug). Send that to the page; drop it if the other opens later."""
    def one(m):
        other = by_slug.get(m.group(1))
        if not other:
            return m.group(0)
        return f'<a href="{path_of(other)}">{m.group(2)}</a>' if other["date"] <= me["date"] else m.group(2)
    return re.sub(r'<a href="#([a-z0-9-]+)">(.*?)</a>', one, html)


def minutes(body):
    """Reading time; None for a list of links in tables, which nobody reads from top to bottom."""
    return None if body["tables"] >= 5 else max(1, round(body["chars"] / CHARS_PER_MINUTE))


def related_html(a, paid, sites):
    rows = []
    for key in a.get("related") or []:
        r = sites.get(key)
        if r and str(r.get("site") or "").startswith(SITE + "/"):
            level = f"{esc(r['level'])} · " if r.get("level") else ""
            rows.append((0, f'<li><a href="{esc(r["site"])}"><img src="/assets/img/team-mark.png" alt="" width="40" height="40"><span><b>{esc(r["title"])}</b><span>{level}무료 · {TEAM}</span></span></a></li>'))
        p = paid.get(key)
        url = safe_url(((p or {}).get("links") or [{}])[0].get("url"))
        if p and url != "#":
            book = p["type"] == "도서"
            who = "인과추론팀 옮김" if book else f"강사 {p.get('credit', '')}"
            rows.append((1, f'<li><a href="{esc(url)}" target="_blank" rel="noopener"><img src="/{esc(p["cover"])}" alt="" width="{30 if book else 52}" height="40"><span><b>{esc(p.get("shortTitle") or p["title"])}</b><span>{esc(p["type"])} · {esc(who)} · 한빛미디어</span></span></a></li>'))
    if not rows:
        return ""
    rows.sort(key=lambda r: r[0])
    return f'<section class="post-related" aria-labelledby="rel-t"><h2 class="k" id="rel-t">이 글과 이어지는 자료</h2><ul>{"".join(r[1] for r in rows)}</ul></section>'


def article_page(a, body, live, people, paid, sites, by_slug, hidden):
    url = SITE + path_of(a)
    image = share_image(a["slug"])
    html = link_articles(body["html"], a, by_slug)
    person = people.get(a["author"])
    info = (person or {}).get("info") or {}
    slug = info.get("slug")
    mins = minutes(body)

    toc = [h for h in body["toc"] if h["level"] == 2]
    if len(toc) < 4:
        toc = [h for h in body["toc"] if h["level"] <= 3]
    # the page has a <base>, so links inside the page carry its full path
    here = path_of(a)
    toc_li = "".join(f'<li class="l{h["level"]}"><a href="{here}#{quote(h["id"])}">{esc(h["title"])}</a></li>' for h in toc)
    toc_nav = f'<nav class="toc" aria-labelledby="toc-t"><h2 id="toc-t">목차</h2><ol>{toc_li}</ol></nav>' if len(toc) > 1 else ""
    toc_small = f'<details class="toc-small"><summary>목차 <span>{len(toc)}</span></summary><ol>{toc_li}</ol></details>' if len(toc) > 1 else ""

    series = sorted((x for x in live if a.get("series") and x.get("series") == a["series"]), key=lambda x: x.get("episode") or 0)
    if a not in series and a.get("series"):
        series = sorted(series + [a], key=lambda x: x.get("episode") or 0)
    i = series.index(a) if a in series else -1
    prev, nxt = (series[i - 1] if i > 0 else None), (series[i + 1] if 0 <= i < len(series) - 1 else None)

    def step(x, cls, label):
        return f'<a class="{cls}" href="{path_of(x)}"><span>{label}</span>{esc(x["title"])}</a>' if x else "<span></span>"
    steps = f'<nav class="series-nav" aria-label="이전 편과 다음 편">{step(prev, "prev", "이전 편")}{step(nxt, "next", "다음 편")}</nav>' if prev or nxt else ""
    parts = ""
    if len(series) > 1:
        def part_li(x):
            name = f'<b>{esc(x["title"])}</b>' if x is a else f'<a href="{path_of(x)}">{esc(x["title"])}</a>'
            now = ' aria-current="true"' if x is a else ""
            return f'<li{now}><span class="n">{esc(x.get("episode") or "")}편</span>{name}</li>'
        rows = "".join(part_li(x) for x in series)
        parts = f'<section class="parts" aria-labelledby="parts-t"><h2 id="parts-t">{esc(a["series"])}</h2><ol>{rows}</ol></section>'

    part = f" {a['episode']}편" if a.get("episode") else ""
    kicker = f'<p class="post-series"><a href="/articles/#{series_id(a["series"], live)}">{esc(a["series"])}</a>{part}</p>' if a.get("series") else ""
    who = f'<a href="/builders/{esc(slug)}.html" rel="author">{esc(a["author"])}</a>' if slug else esc(a["author"])
    copy = f"{url}?utm_source=share&utm_medium=copy"
    linkedin = f"https://www.linkedin.com/sharing/share-offsite/?url={quote(url + '?utm_source=share&utm_medium=linkedin', safe='')}"
    share = f"""<div class="post-share"><button type="button" class="btn ghost sm" data-copy="{esc(copy)}" data-share="post">링크 복사</button><a class="btn ghost sm" href="{esc(linkedin)}" target="_blank" rel="noopener" data-event="share" data-event-params='{{"content":"post","method":"linkedin"}}'>LinkedIn에 공유</a></div>"""

    writer = f"""<div class="writer">{avatar(person, "md") if person else ""}<div><b>{esc(a["author"])}</b><p>{esc(info.get("intro") or TEAM)}</p></div>{f'<a href="/builders/{esc(slug)}.html">Builder 페이지</a>' if slug else ""}</div>"""

    author = {"@type": "Person", "name": a["author"]}
    if slug:
        author["url"] = f"{SITE}/builders/{slug}.html"
    if info.get("linkedin"):
        author["sameAs"] = [info["linkedin"]]
    post = {"@type": "BlogPosting", "@id": f"{url}#post", "mainEntityOfPage": url, "headline": a["title"], "description": a["summary"],
            "datePublished": f"{a['date']}T00:00:00+09:00", "dateModified": f"{a.get('updated') or a['date']}T00:00:00+09:00",
            "inLanguage": "ko", "image": image, "author": author, "publisher": PUBLISHER}
    if a.get("series"):
        post["isPartOf"] = {"@type": "CreativeWorkSeries", "name": a["series"], "url": ARTICLES}
        if a.get("episode"):
            post["position"] = a["episode"]
    extra = (f'\n<base href="/">\n<meta property="article:published_time" content="{a["date"]}T00:00:00+09:00">' + FEED
             + ('\n<meta name="robots" content="noindex">' if hidden else "")
             + jsonld(post, crumbs((HUB, f"{SITE}/"), ("연재 글", ARTICLES), (a["title"], url))))
    top = head(f"{a['title']} | {HUB}", a["summary"], url, image, "article", extra, ["post.css"]).replace('href="#main"', f'href="{here}#main"')
    return top + f"""<main id="main" class="reader post" data-post="{esc(a["slug"])}">
  <div class="wrap post-grid2">
    <article class="post-main">
      <header class="post-top">
        <a class="back" href="/articles/">연재 글</a>
        {kicker}
        <h1 id="article-title">{esc(a["title"])}</h1>
        <p class="post-lead">{esc(a["summary"])}</p>
        <p class="meta">{who}<time datetime="{a["date"]}">{dot(a["date"])}</time>{f"<span>읽는 데 약 {mins}분</span>" if mins else ""}</p>
      </header>
      {toc_small}
      <div class="prose" id="article-body">
{html}</div>
      <div class="post-after" id="article-after">
        {steps}
        {share}
        {writer}
        {related_html(a, paid, sites)}
        {parts}
      </div>
    </article>
    <aside class="post-side">{toc_nav}</aside>
  </div>
</main>

""" + FOOT


def series_id(name, live):
    order = []
    for a in live:
        if a.get("series") and a["series"] not in order:
            order.append(a["series"])
    return f"series-{order.index(name) + 1}" if name in order else "main"


def index_page(live, bodies):
    url = ARTICLES
    desc = f"{TEAM}이 쓰는 인과추론과 온라인 실험 글 {len(live)}편. 실험 문화 만들기, 인과추론 번역 용어와 정오표, 『실무로 통하는 인과추론 with 파이썬』 논문·자료 모음을 연재별로 모았습니다."
    groups = {}
    for a in live:
        groups.setdefault(a.get("series") or "그 밖의 글", []).append(a)
    out = []
    for name, items in groups.items():
        items = sorted(items, key=lambda a: a.get("episode") or 0)
        rows = []
        for a in items:
            mins = minutes(bodies[a["slug"]]) if a["slug"] in bodies else None
            href = path_of(a) if not a.get("url") else a["url"]
            rows.append(f"""<li><a href="{esc(href)}"{' target="_blank" rel="noopener"' if a.get("url") else ""} data-event="read_post" data-event-params='{esc(json.dumps({"post": a["slug"], "placement": "article_index"}))}'>
          <span class="n">{f"{a['episode']}편" if a.get("episode") else ""}</span><span class="t"><b>{esc(a["title"])}</b><span>{esc(a["summary"])}</span></span><span class="d"><time datetime="{a["date"]}">{dot(a["date"])}</time>{f"<span>약 {mins}분</span>" if mins else ""}</span></a></li>""")
        out.append(f"""<section class="ix-series" id="{series_id(name, live)}"><h2>{esc(name)} <span>{len(items)}편</span></h2><ol>{"".join(rows)}</ol></section>""")
    data = jsonld({"@type": "CollectionPage", "@id": url, "url": url, "name": "연재 글", "description": desc, "inLanguage": "ko", "publisher": PUBLISHER,
                   "hasPart": [{"@type": "BlogPosting", "headline": a["title"], "url": SITE + path_of(a), "datePublished": a["date"]} for a in live if not a.get("url")]},
                  crumbs((HUB, f"{SITE}/"), ("연재 글", url)))
    top = head(f"인과추론·실험 연재 글 | {HUB}", desc, url, f"{SITE}/assets/img/og-hub.png", "website", '\n<base href="/">' + FEED + data, ["post.css"]).replace('href="#main"', 'href="/articles/#main"')
    return top + f"""<main id="main" class="reader ix">
  <div class="wrap">
    <header class="ix-top"><h1>연재 글</h1><p>인과추론팀이 쓰는 글입니다. 연재마다 1편부터 순서대로 읽을 수 있습니다. 질문이나 다른 사람의 글은 <a href="/lounge.html">커뮤니티</a>에 있습니다.</p></header>
    {"".join(out)}
  </div>
</main>

""" + FOOT


def feed(live):
    items = []
    for a in live:
        url = a.get("url") or SITE + path_of(a)
        when = datetime.datetime.combine(datetime.date.fromisoformat(a["date"]), datetime.time(), KST)
        items.append(f"<item><title>{esc(a['title'])}</title><link>{esc(url)}</link><guid isPermaLink=\"true\">{esc(url)}</guid>"
                     f"<pubDate>{format_datetime(when)}</pubDate><dc:creator>{esc(a['author'])}</dc:creator>"
                     + (f"<category>{esc(a['series'])}</category>" if a.get("series") else "") + f"<description>{esc(a['summary'])}</description></item>")
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>'
            f"<title>{HUB} 연재</title><link>{ARTICLES}</link><description>{TEAM}이 쓰는 인과추론과 온라인 실험 글</description><language>ko</language>"
            f'<atom:link href="{SITE}/feed.xml" rel="self" type="application/rss+xml"/>\n' + "\n".join(items) + "\n</channel></rss>\n")


def forward_page(to, title):
    """GitHub Pages cannot answer with a 301, so the old address holds a page that forwards at once.
    Search engines read an instant refresh as a permanent move."""
    full = to if to.startswith("https://") else SITE + to
    return f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>{esc(title)}</title>
<link rel="canonical" href="{esc(full)}">
<script src="/assets/js/moved.js" data-to="{esc(to)}"></script>
<meta http-equiv="refresh" content="0; url={esc(to)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
<p>글이 새 주소로 옮겨졌습니다. <a href="{esc(to)}">{esc(title)}</a></p>
</body>
</html>
"""


def write_forwards():
    rows = load("redirects.json")
    for r in rows:
        write(r["from"].lstrip("/"), forward_page(r["to"], r["title"]))
    return len(rows)


def main():
    now = today()
    soon = (datetime.date.fromisoformat(now) + datetime.timedelta(days=AHEAD)).isoformat()
    every = sorted(load("articles.json"), key=lambda a: a["date"], reverse=True)
    live = [a for a in every if a["date"] <= now]
    build = [a for a in every if not a.get("url") and ("--all" in sys.argv or a["date"] <= soon)]
    bodies = render(build)
    people = {p["name"]: p for p in builder_stats()[0]}
    paid = {p["id"]: p for p in load("map.json").get("paid") or []}
    sites = {r["repo"]: r for r in load("repos.json")}
    by_slug = {a["slug"]: a for a in every if not a.get("url")}
    for a in build:
        write(path_of(a).lstrip("/"), article_page(a, bodies[a["slug"]], live, people, paid, sites, by_slug, a["date"] > now))
    write("articles/index.html", index_page(live, bodies))
    write("feed.xml", feed(live))
    print(f"articles: {len(build)} pages ({sum(a['date'] > now for a in build)} waiting for their day), {write_forwards()} old addresses forwarded")


if __name__ == "__main__":
    main()
