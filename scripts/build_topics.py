"""Build one page per library topic, the topic index, the glossary page and llms.txt.

The library (library.html) draws everything in the browser from data/topics.json and data/glossary.json.
These pages hold the same content in plain HTML at an address of its own, so a search for a method can land
on it: topics/<id>.html, topics/index.html and topics/glossary.html. llms.txt lists the main pages in one
short text file for tools that look for it.

The output is generated, so it is not committed. Run after build_articles.py in the deploy workflow.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_articles import FOOT, HUB, PUBLISHER, TEAM, crumbs, jsonld, path_of, today, write  # noqa: E402
from build_builders import SITE, esc, head, load, safe_url  # noqa: E402

IMAGE = f"{SITE}/assets/img/og-hub.png"
TOPICS = f"{SITE}/topics/"
BOOK = f"{SITE}/Causal-Inference-with-Python/"
KIND_ORDER = ["post", "video", "read", "code", "slides", "case"]
KIND_NAME = {"post": "연재 글", "video": "영상", "read": "글과 웹북", "code": "코드", "slides": "발표 자료", "case": "사례 모음"}


def norm(s):
    return re.sub(r"\s+", "", str(s).lower())


def topic_terms(topic, terms):
    """Glossary terms that share a name with the topic or one of its search words."""
    keys = {norm(k) for k in [topic["name"], topic["en"], *topic.get("keys", [])]}
    title = norm(topic["name"])
    out = []
    for x in terms:
        names = [norm(re.sub(r"\([^)]*\)", "", n)) for raw in [x["ko"], x.get("en", ""), *x.get("alias", [])] for n in raw.split("/")]
        if any(n and (n in keys or (len(n) >= 4 and n in title)) for n in names):
            out.append(x)
    return out


def term_dl(terms, defs):
    return "<dl class=\"terms\">" + "".join(
        f'<div id="{esc(x["id"])}"><dt>{esc(x["ko"])} <span lang="en">{esc(x["en"])}</span></dt><dd>{esc(defs.get(x["id"], ""))}{chapters(x)}</dd></div>' for x in terms) + "</dl>"


def chapters(x):
    rows = x.get("chapters") or []
    if not rows:
        return ""
    links = ", ".join(f'<a href="{BOOK}{esc(c["slug"])}.html">{esc(c["num"])} {esc(c["title"])}</a>' for c in rows[:3])
    return f'<span class="ch">웹북 {links}</span>'


def item_li(i, repos):
    url = i["url"] if i["url"].startswith("/") else safe_url(i["url"])
    here = url.startswith((SITE, "/"))
    src = (repos.get(i.get("repo")) or {}).get("title") or ""
    more = []
    if i.get("by"):
        more.append(esc(i["by"]))
    if src:
        more.append(esc(src))
    extra = "".join(f'<a href="{esc(safe_url(i[k]))}" target="_blank" rel="noopener">{name}</a>' for k, name in (("notebook", "노트북"), ("slides", "슬라이드")) if i.get(k))
    return (f'<li><a class="t" href="{esc(url)}"{"" if here else " target=_blank rel=noopener"}>{esc(i["title"])}</a>'
            f'<span class="m">{" ".join(f"<span>{m}</span>" for m in more)}{extra}</span></li>')


def shell(title, desc, url, data, body):
    here = url[len(SITE):]
    top = head(f"{title} | {HUB}", desc, url, IMAGE, "website", '\n<base href="/">' + data, ["post.css"]).replace('href="#main"', f'href="{here}#main"')
    return top.replace('class="stn s-topics"', 'class="stn s-topics" aria-current="page"') + body + FOOT


def topic_page(t, items, terms, defs, repos, shelf, siblings):
    url = f"{TOPICS}{t['id']}.html"
    n = len(items)
    kinds = [k for k in KIND_ORDER if any(i["kind"] == k for i in items)]
    have = ", ".join(KIND_NAME[k] for k in kinds)
    desc = f"{t['about']} {TEAM}이 만든 무료 자료 {n}개({have})와 용어 풀이를 모았습니다."
    blocks = "".join(f'<section class="tp-kind"><h2>{KIND_NAME[k]} <span>{sum(i["kind"] == k for i in items)}</span></h2><ul class="tp-list">'
                     + "".join(item_li(i, repos) for i in items if i["kind"] == k) + "</ul></section>" for k in kinds)
    words = f'<section class="tp-terms"><h2>먼저 알아 둘 용어</h2>{term_dl(terms, defs)}</section>' if terms else ""
    side = "".join(f'<li{" class=on" if s is t else ""}><a href="/topics/{s["id"]}.html"{" aria-current=page" if s is t else ""}>{esc(s["name"])}</a></li>' for s in siblings)
    data = jsonld({"@type": "CollectionPage", "@id": url, "url": url, "name": t["name"], "alternateName": t["en"], "description": t["about"],
                   "inLanguage": "ko", "isAccessibleForFree": True, "publisher": PUBLISHER,
                   "mainEntity": {"@type": "ItemList", "numberOfItems": n, "itemListElement": [
                       {"@type": "ListItem", "position": p, "name": i["title"], "url": SITE + i["url"] if i["url"].startswith("/") else i["url"]} for p, i in enumerate(items, 1)]}},
                  crumbs((HUB, f"{SITE}/"), ("주제별 자료", TOPICS), (t["name"], url)))
    return shell(f"{t['name']}({t['en']}) 자료", desc, url, data, f"""<main id="main" class="reader tp">
  <div class="wrap tp-grid">
    <div>
      <header class="ix-top"><a class="back" href="/topics/">주제별 자료</a><h1>{esc(t["name"])}</h1><p class="en" lang="en">{esc(t["en"])}</p><p>{esc(t["about"])}</p>
      <p><a class="btn ghost sm" href="/library.html#{esc(t["id"])}">자료실에서 난이도와 종류로 고르기</a></p></header>
      {words}
      {blocks}
    </div>
    <aside class="tp-side"><nav aria-labelledby="tp-side-t"><h2 id="tp-side-t">{esc(shelf["name"])}의 다른 주제</h2><ul>{side}</ul></nav></aside>
  </div>
</main>

""")


def index_page(data, count):
    desc = f"상관과 인과, 이중차분법, 성향점수, 도구변수, 메타러너부터 A/B 테스트와 실험 플랫폼까지. {TEAM}이 만든 무료 인과추론·온라인 실험 자료를 주제 {len(data['topics'])}개로 나눴습니다."
    out = ""
    for s in data["shelves"]:
        rows = "".join(f'<li><a href="/topics/{t["id"]}.html"><b>{esc(t["name"])}</b><span class="en" lang="en">{esc(t["en"])}</span><span>{esc(t["about"])}</span><span class="c">자료 {count[t["id"]]}개</span></a></li>'
                       for t in data["topics"] if t["shelf"] == s["id"])
        out += f'<section class="ix-series"><h2>{esc(s["name"])}</h2><p>{esc(s["about"])}</p><ul class="tp-cards">{rows}</ul></section>'
    ld = jsonld({"@type": "CollectionPage", "@id": TOPICS, "url": TOPICS, "name": "주제별 자료", "description": desc, "inLanguage": "ko", "publisher": PUBLISHER},
                crumbs((HUB, f"{SITE}/"), ("주제별 자료", TOPICS)))
    return shell("인과추론·온라인 실험 주제별 자료", desc, TOPICS, ld, f"""<main id="main" class="reader ix">
  <div class="wrap">
    <header class="ix-top"><h1>주제별 자료</h1><p>인과추론과 온라인 실험을 주제 {len(data["topics"])}개로 나누고, 주제마다 팀이 만든 무료 자료와 용어를 모았습니다. 난이도와 종류로 고르려면 <a href="/library.html">자료실</a>로, 말뜻이 궁금하면 <a href="/topics/glossary.html">용어집</a>으로 가세요.</p></header>
    {out}
  </div>
</main>

""")


def glossary_page(sections, defs):
    url = f"{TOPICS}glossary.html"
    n = sum(len(s["terms"]) for s in sections)
    desc = f"인과추론과 온라인 실험 용어 {n}개를 한국어와 영어로 풀었습니다. 실험군과 대조군, 잠재적 결과, 교란, 평행 추세, 검정력 같은 말의 뜻과 웹북에서 다루는 장을 함께 볼 수 있습니다."
    toc = "".join(f'<li><a href="/topics/glossary.html#g{i}">{esc(s["name"])} <span>{len(s["terms"])}</span></a></li>' for i, s in enumerate(sections, 1))
    body = "".join(f'<section class="tp-terms" id="g{i}"><h2>{esc(s["name"])}</h2>{term_dl(s["terms"], defs)}</section>' for i, s in enumerate(sections, 1))
    ld = jsonld({"@type": "DefinedTermSet", "@id": url, "url": url, "name": "인과추론·온라인 실험 용어집", "inLanguage": "ko", "publisher": PUBLISHER,
                 "hasDefinedTerm": [{"@type": "DefinedTerm", "name": x["ko"], "alternateName": [x["en"], *x.get("alias", [])], "description": defs[x["id"]], "url": f"{url}#{x['id']}"}
                                    for s in sections for x in s["terms"] if defs.get(x["id"])]},
                crumbs((HUB, f"{SITE}/"), ("주제별 자료", TOPICS), ("용어집", url)))
    return shell("인과추론 용어집", desc, url, ld, f"""<main id="main" class="reader tp">
  <div class="wrap tp-grid">
    <div>
      <header class="ix-top"><a class="back" href="/topics/">주제별 자료</a><h1>인과추론·온라인 실험 용어집</h1><p>용어 {n}개의 뜻을 짧게 풀었습니다. 번역어는 『실무로 통하는 인과추론 with 파이썬』과 Brave &amp; True 웹북을 기준으로 합니다.</p>
      <p><a class="btn ghost sm" href="/library.html?view=glossary">검색하면서 보기</a></p></header>
      {body}
    </div>
    <aside class="tp-side"><nav aria-labelledby="tp-side-t"><h2 id="tp-side-t">분류</h2><ul>{toc}</ul></nav></aside>
  </div>
</main>

""")


def llms(data, posts):
    topics = "\n".join(f"- [{t['name']} ({t['en']})]({TOPICS}{t['id']}.html): {t['about']}" for t in data["topics"])
    arts = "\n".join(f"- [{a['title']}]({SITE}{path_of(a)}): {a['summary']}" for a in posts)
    return f"""# {HUB}

> {TEAM}이 2022년부터 만든 인과추론·온라인 실험 오픈소스와 무료 학습 자료를 모은 한국어 사이트입니다.

## 시작하기

- [허브]({SITE}/): 단계별 커리큘럼과 최신 소식
- [Brave & True 한국어판 웹북]({BOOK}): Causal Inference for The Brave and True 전 장과 부록의 한국어 번역, 파이썬 코드 포함
- [용어집]({TOPICS}glossary.html): 인과추론과 온라인 실험 용어의 한국어·영어 풀이
- [팀 소개]({SITE}/about.html): 팀, Builder, 행사

## 주제별 자료

{topics}

## 연재 글

{arts}
"""


def main():
    data, gloss = load("topics.json"), load("glossary.json")
    defs = load("pseudo.json").get("defs") or {}
    repos = {r["repo"]: r for r in load("repos.json")}
    live = sorted((a for a in load("articles.json") if a["date"] <= today() and not a.get("url")), key=lambda a: a["date"], reverse=True)
    terms = [x for s in gloss["sections"] for x in s["terms"]]
    shelves = {s["id"]: s for s in data["shelves"]}
    count = {}
    for t in data["topics"]:
        posts = sorted((a for a in live if t["id"] in (a.get("topics") or [])), key=lambda a: (a.get("series") or "", a.get("episode") or 0))
        items = [{"kind": "post", "title": a["title"], "url": path_of(a), "by": a["author"]} for a in posts] + t["items"]
        items.sort(key=lambda i: KIND_ORDER.index(i["kind"]))
        count[t["id"]] = len(items)
        write(f"topics/{t['id']}.html", topic_page(t, items, topic_terms(t, terms), defs, repos, shelves[t["shelf"]], [x for x in data["topics"] if x["shelf"] == t["shelf"]]))
    write("topics/index.html", index_page(data, count))
    write("topics/glossary.html", glossary_page(gloss["sections"], defs))
    write("llms.txt", llms(data, live))
    print(f"topics: {len(count)} pages, glossary of {len(terms)} terms")


if __name__ == "__main__":
    main()
