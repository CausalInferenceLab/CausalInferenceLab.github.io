"""Check the data files before the site is built and published.

Run by the deploy workflow, and worth running before opening a PR:

    python3 scripts/check_data.py

Data files are edited by pull requests, so this is where bad values are stopped
rather than trusted downstream: ids must be plain tokens, numbers must be numbers,
and every link must be https (or http) or a path on this site.
"""
import json
import os
import re
import sys
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = re.compile(r"[A-Za-z0-9_.-]+")
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
URL_KEYS = {"url", "link", "linkedin", "site", "cover", "href", "builderUrl", "preview", "poster", "timetableImage", "slides", "notebook"}
errors = []
warnings = []


def load(name):
    path = os.path.join(ROOT, "data", name)
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as e:
        errors.append(f"{name}: cannot read ({e})")
        return None


def err(where, msg):
    errors.append(f"{where}: {msg}")


def warn(where, msg):
    """Printed, and shown on the Actions run, but does not stop the deploy."""
    warnings.append(f"{where}: {msg}")


def is_int(v, allow_none=False):
    return (v is None and allow_none) or (isinstance(v, int) and not isinstance(v, bool))


def check_urls(node, where):
    """Every value under a link-like key: http(s) or a site path. No javascript:, data:, etc."""
    if isinstance(node, dict):
        for k, v in node.items():
            if k in URL_KEYS and isinstance(v, str) and v:
                scheme = urlsplit(v).scheme
                if scheme and scheme not in ("http", "https"):
                    err(where, f"{k} has a disallowed scheme: {v!r}")
                if v.lstrip().lower().startswith(("javascript:", "data:", "vbscript:")):
                    err(where, f"{k} is not a web link: {v!r}")
            check_urls(v, f"{where}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            check_urls(v, f"{where}[{i}]")


def token(v, where, field):
    if not (isinstance(v, str) and TOKEN.fullmatch(v)):
        err(where, f"{field} must be a plain id (letters, digits, - _ .), got {v!r}")


def main():
    files = sorted(f for f in os.listdir(os.path.join(ROOT, "data")) if f.endswith(".json"))
    data = {f: load(f) for f in files}
    for f, d in data.items():
        if d is not None:
            check_urls(d, f)

    levels = {lv.get("id") for lv in data.get("levels.json") or []}
    for lv in data.get("levels.json") or []:
        token(lv.get("id"), "levels.json", "id")
        for q in lv.get("quests") or []:
            token(q, f"levels.json {lv.get('id')!r}", "quests")
    # each library topic sits in one level's topic order (the curriculum shows them per level)
    topic_ids = [t.get("id") for t in (data.get("topics.json") or {}).get("topics") or []]
    if data.get("levels.json") and topic_ids:
        seen = {}
        for lv in data.get("levels.json"):
            for t in lv.get("topics") or []:
                if t not in topic_ids:
                    err(f"levels.json {lv.get('id')!r}", f"topic {t!r} is not in topics.json")
                if t in seen:
                    err(f"levels.json {lv.get('id')!r}", f"topic {t!r} is already in {seen[t]}")
                seen[t] = lv.get("id")
        for t in topic_ids:
            if t not in seen:
                warn("levels.json", f"topic {t!r} is in no level's topics; the curriculum will not show it")
    lines = {ln.get("id") for ln in data.get("lines.json") or []}
    for ln in data.get("lines.json") or []:
        token(ln.get("id"), "lines.json", "id")

    repos = set()
    for r in data.get("repos.json") or []:
        w = f"repos.json {r.get('repo')!r}"
        token(r.get("repo"), w, "repo")
        repos.add(r.get("repo"))
        if r.get("level") and r["level"] not in levels:
            err(w, f"level {r['level']!r} is not in levels.json")
        for ln in r.get("lines") or []:
            if ln not in lines:
                err(w, f"line {ln!r} is not in lines.json")
        if not all(is_int(c) for c in r.get("cohorts") or []):
            err(w, "cohorts must be whole numbers")
        if not is_int(r.get("stars", 0)):
            err(w, "stars must be a whole number")
        tags = r.get("tags")
        if tags is not None and not (isinstance(tags, list) and len(tags) <= 3 and all(isinstance(t, str) and t and len(t) <= 20 for t in tags)):
            err(w, "tags must be a list of up to 3 short labels")
        for k in ("format", "previewLabel"):
            if r.get(k) is not None and not (isinstance(r[k], str) and r[k].strip()):
                err(w, f"{k} must be a non-empty string")
        if r.get("previewLabel") and not (r.get("preview") or r.get("site")):
            err(w, "previewLabel needs a preview or site link")
        paid_ids = {p.get("id") for p in (data.get("map.json") or {}).get("paid") or []}
        if r.get("textbook") is not None and r["textbook"] not in paid_ids:
            err(w, f"textbook {r['textbook']!r} must be a paid item id in map.json")

    for i, p in enumerate(data.get("projects.json") or []):
        w = f"projects.json[{i}]"
        if not is_int(p.get("cohort")):
            err(w, "cohort must be a whole number")
        if not is_int(p.get("runners"), allow_none=True):
            err(w, "runners must be a whole number or null")
        if p.get("repo") and p["repo"] not in repos:
            err(w, f"repo {p['repo']!r} is not in repos.json")

    slugs = set()
    for b in data.get("builders.json") or []:
        w = f"builders.json {b.get('name')!r}"
        s = b.get("slug")
        if not (isinstance(s, str) and SLUG.fullmatch(s)):
            err(w, f"slug must be lowercase letters, digits and hyphens, got {s!r}")
        elif s in slugs:
            err(w, f"slug {s!r} is used twice")
        slugs.add(s)
        if b.get("github") and not TOKEN.fullmatch(b["github"]):
            err(w, "github must be a GitHub user name")
        for x in b.get("runnerOf") or []:
            if not is_int(x.get("cohort")):
                err(w, "runnerOf cohort must be a whole number")

    for i, e in enumerate(data.get("events.json") or []):
        w = f"events.json[{i}]"
        for k in ("order", "year"):
            if not is_int(e.get(k)):
                err(w, f"{k} must be a whole number")
        if not is_int(e.get("participants"), allow_none=True):
            err(w, "participants must be a whole number or null")
        if e.get("date") is not None and not DATE.fullmatch(str(e["date"])):
            err(w, "date must look like 2026-11-21")
        for k in ("signupStart", "signupEnd"):
            if e.get(k) is not None and not DATE.fullmatch(str(e[k])):
                err(w, f"{k} must look like 2026-11-04")
        if e.get("capacity") is not None and not is_int(e.get("capacity")):
            err(w, "capacity must be a whole number")
        rc = e.get("recap")
        if rc is not None and not (isinstance(rc, dict) and re.fullmatch(r"https://\S+", str(rc.get("url", "")))):
            err(w, "recap must look like {\"label\": \"후기 보기\", \"url\": \"https://...\"}")
        for k in ("poster", "timetableImage"):
            v = e.get(k)
            if v is not None and not re.fullmatch(r"assets/img/[\w.-]+\.(?:jpg|png|webp)", str(v)):
                err(w, f"{k} must be an image under assets/img/")
            elif v is not None and not os.path.exists(os.path.join(ROOT, v)):
                err(w, f"{k} {v!r} does not exist")
        for j, t in enumerate(e.get("timetable") or []):
            if not (isinstance(t.get("time"), str) and t.get("kind") and t.get("title")):
                err(f"{w}.timetable[{j}]", "each row needs time, kind and title")

    for i, a in enumerate(data.get("articles.json") or []):
        w = f"articles.json[{i}]"
        if not a.get("author"):
            err(w, "author is required (the name shown on the post)")
        if a.get("episode") is not None and not is_int(a.get("episode")):
            err(w, "episode must be a whole number")
        rel_ok = {p.get("id") for p in (data.get("map.json") or {}).get("paid") or []} | {
            r.get("repo") for r in data.get("repos.json") or [] if r.get("site")}
        for x in a.get("related") or []:
            if not (isinstance(x, str) and TOKEN.fullmatch(x) and x in rel_ok):
                err(w, f"related {x!r} must be a paid item id in map.json or a repo with a site in repos.json")
        if a.get("weekOf") is not None and not DATE.fullmatch(str(a["weekOf"])):
            err(w, "weekOf must be the Monday of that week, like 2026-11-02")
        if not (isinstance(a.get("slug"), str) and re.fullmatch(r"[A-Za-z0-9-]+", a["slug"])):
            err(w, f"slug must be letters, digits and hyphens, got {a.get('slug')!r}")
        if not DATE.fullmatch(str(a.get("date", ""))):
            err(w, "date must look like 2026-11-21")
        if a.get("updated") is not None and not DATE.fullmatch(str(a["updated"])):
            err(w, "updated must look like 2026-11-21")
        if not (a.get("title") and a.get("summary")):
            err(w, "title and summary are required (they are what search results and shared links show)")
        if not a.get("url") and not os.path.exists(os.path.join(ROOT, "articles", f"{a.get('slug')}.md")):
            err(w, f"articles/{a.get('slug')}.md does not exist")

    # addresses that used to exist: each forwards to a page the build writes, or to a page in the repository
    topic_ids = {t.get("id") for t in (data.get("topics.json") or {}).get("topics") or []}
    pages = {f"/articles/{a.get('slug')}.html" for a in data.get("articles.json") or [] if not a.get("url")} | {f"/topics/{t}.html" for t in topic_ids} | {
        "/", "/articles/", "/topics/", "/topics/glossary.html", "/builders/"}
    old = set()
    for i, r in enumerate(data.get("redirects.json") or []):
        w, src, to = f"redirects.json[{i}]", str(r.get("from", "")), str(r.get("to", ""))
        if not (src.startswith(("/posts/", "/articles/")) and src.endswith(".html")) or ".." in src or src in old or src in pages:
            err(w, f"from must be a page under /posts/ or /articles/ that no longer exists, listed once, got {src!r}")
        old.add(src)
        if to not in pages and not (re.fullmatch(r"/[a-z0-9-]+\.html", to) and os.path.exists(os.path.join(ROOT, to[1:]))):
            err(w, f"to must be a page of the hub, got {to!r}")
        if not r.get("title"):
            err(w, "title is required")

    for r in data.get("routes.json") or []:
        w = f"routes.json {r.get('id')!r}"
        token(r.get("id"), w, "id")
        for s in r.get("stops") or []:
            if s not in repos and s != "external":
                err(w, f"stop {s!r} is not in repos.json")

    # each level's study order: steps name repos (or the outside library), extra links are site paths or https
    for lv in data.get("levels.json") or []:
        w = f"levels.json {lv.get('id')!r}"
        for s in lv.get("steps") or []:
            if s.get("repo") not in repos and s.get("repo") != "external":
                err(w, f"step {s.get('repo')!r} is not in repos.json")
        for m in lv.get("more") or []:
            h = str(m.get("href", ""))
            if not (h.startswith("https://") or re.fullmatch(r"[a-z0-9-]+\.html", h)):
                err(w, f"more href must be an https link or a page on this site, got {h!r}")

    # the level test: every question sits in a level band, has one right answer, and points at a chapter
    lt = data.get("leveltest.json")
    if lt is not None:
        bands = {b.get("level") for b in lt.get("bands") or []}
        for b in lt.get("bands") or []:
            if b.get("level") not in levels:
                err("leveltest.json bands", f"level {b.get('level')!r} is not in levels.json")
        for q in lt.get("questions") or []:
            w = f"leveltest.json {q.get('id')!r}"
            token(q.get("id"), w, "id")
            if q.get("band") not in bands:
                err(w, f"band {q.get('band')!r} is not one of the bands")
            opts = q.get("opts") or []
            if len(opts) < 2 or not all(isinstance(o, str) and o for o in opts):
                err(w, "opts must be two or more answers")
            if not (is_int(q.get("answer")) and 0 <= q["answer"] < len(opts)):
                err(w, "answer must be the index of one of opts")
            if not str((q.get("chapter") or {}).get("url", "")).startswith("https://"):
                err(w, "chapter.url must be an https link")
        route_ids = {r.get("id") for r in data.get("routes.json") or []}
        for o in (lt.get("interest") or {}).get("opts") or []:
            if not (isinstance(o, list) and len(o) == 2 and o[0] in route_ids):
                err("leveltest.json interest", f"option {o!r} must be [route id, label]")

    tp = data.get("topics.json")
    if tp is not None:
        shelves = {x.get("id") for x in tp.get("shelves") or []}
        kinds = set((tp.get("kinds") or {}).keys())
        repo_ids = {r.get("repo") for r in data.get("repos.json") or []}
        seen = set()
        for i, t in enumerate(tp.get("topics") or []):
            w = f"topics.json topics[{i}]"
            token(t.get("id"), w, "id")
            if t.get("id") in seen:
                err(w, f"id {t.get('id')!r} is used twice")
            seen.add(t.get("id"))
            if t.get("shelf") not in shelves:
                err(w, f"shelf {t.get('shelf')!r} is not in shelves")
            if not (isinstance(t.get("name"), str) and t["name"].strip()):
                err(w, "name is required")
            if not t.get("items"):
                err(w, "a topic needs at least one item")
            for j, x in enumerate(t.get("items") or []):
                wi = f"{w}.items[{j}]"
                if x.get("kind") not in kinds:
                    err(wi, f"kind {x.get('kind')!r} is not in kinds")
                if x.get("repo") not in repo_ids:
                    err(wi, f"repo {x.get('repo')!r} is not in repos.json")
                for k in ("url", "slides", "notebook"):
                    if x.get(k) is not None and not str(x[k]).startswith("https://"):
                        err(wi, f"{k} must be an https link")
        for i, a in enumerate(data.get("articles.json") or []):
            for x in a.get("topics") or []:
                if x not in seen:
                    err(f"articles.json[{i}]", f"topic {x!r} is not in topics.json")
    gl = data.get("glossary.json")
    if gl is not None:
        if not isinstance(gl.get("sections"), list) or not gl["sections"]:
            err("glossary.json", "sections must be a non-empty list (rebuild with scripts/build_glossary.py)")
        for i, s in enumerate(gl.get("sections") or []):
            for j, t in enumerate(s.get("terms") or []):
                if not (str(t.get("id", "")).startswith("term-") and t.get("ko")):
                    err(f"glossary.json sections[{i}].terms[{j}]", "needs an id starting with term- and ko")
                for c in t.get("chapters") or []:
                    if not re.fullmatch(r"[A-Za-z0-9-]+", str(c.get("slug", ""))):
                        err(f"glossary.json sections[{i}].terms[{j}]", f"chapter slug {c.get('slug')!r} is not a page name")
    # Pseudo's explanations follow the web book glossary, which the deploy re-reads every time. A term the
    # web book renamed or dropped, or an explanation that uses a term's other spelling instead of the
    # glossary's own, is reported but does not stop the deploy (Pseudo then answers from the glossary alone).
    ps = data.get("pseudo.json")
    if ps is not None:
        gl_terms = [t for s in (data.get("glossary.json") or {}).get("sections") or [] for t in s.get("terms") or []]
        gl_ids = {t.get("id") for t in gl_terms}
        defs = ps.get("defs") or {}
        for k, v in defs.items():
            if k not in gl_ids:
                warn("pseudo.json defs", f"{k!r} is no longer a term in the web book glossary; Pseudo skips it")
            if not (isinstance(v, str) and 10 <= len(v) <= 240):
                err("pseudo.json defs", f"{k!r} needs a one- or two-sentence explanation (10-240 characters)")
        for t in gl_terms:
            main = re.sub(r"\([^)]*\)", "", t.get("ko", "")).split("/")[0].strip()
            for alt in t.get("alias") or []:
                alt = alt.strip()
                if not alt or alt in (main, t.get("ko")):
                    continue
                for k, v in defs.items():
                    if isinstance(v, str) and alt in v:
                        warn("pseudo.json defs", f"{k!r} writes {alt!r}; the glossary's form is {main!r}")
    # the team materials per glossary term (scripts/build_term_links.py): a term the web book dropped is
    # reported; a link must be https and say what kind of material it is
    tl = data.get("term_links.json")
    if tl is not None:
        gl_ids = {t.get("id") for s in (data.get("glossary.json") or {}).get("sections") or [] for t in s.get("terms") or []}
        for k, docs in (tl.get("terms") or {}).items():
            if k not in gl_ids:
                warn("term_links.json terms", f"{k!r} is no longer a term in the web book glossary; it is not shown")
            for j, d in enumerate(docs or []):
                w = f"term_links.json {k!r}[{j}]"
                if not str(d.get("url", "")).startswith("https://"):
                    err(w, "url must be an https address")
                if d.get("kind") not in ("slides", "code", "read"):
                    err(w, f"kind {d.get('kind')!r} must be slides, code or read")
                if not d.get("title") or not d.get("repo"):
                    err(w, "needs a title and a repo")
    ex = data.get("experiments.json")
    if ex is not None:
        if not str(ex.get("baseUrl", "")).startswith("https://"):
            err("experiments.json", "baseUrl must be an https address ending in /api/v1")
        ids = set()
        for i, x in enumerate(ex.get("experiments") or []):
            w = f"experiments.json experiments[{i}]"
            token(x.get("id"), w, "id")
            if x.get("id") in ids:
                err(w, f"id {x.get('id')!r} is used twice")
            ids.add(x.get("id"))
            if ex.get("enabled") and not (x.get("flagKey") and x.get("experimentId")):
                err(w, "an enabled setup needs flagKey and experimentId for every experiment")
        if ex.get("apiKey"):
            err("experiments.json", "leave apiKey empty; the deploy adds the public SDK key from the ITERGLOW_SDK_KEY secret")
    for i, x in enumerate((data.get("hanbit.json") or {}).get("banners") or []):
        w = f"hanbit.json banners[{i}]"
        token(x.get("id"), w, "id")
        days = [str(x.get(k, "")) for k in ("from", "until")]
        if not all(DATE.fullmatch(d) for d in days):
            err(w, "from and until must be dates like 2027-01-31")
        elif days[0] > days[1]:
            err(w, "from is after until")
        if not re.match(r"https://([\w-]+\.)*hanbit\.co\.kr/", str(x.get("url", ""))):
            err(w, "url must be an https page on hanbit.co.kr")
        if not x.get("alt"):
            err(w, "alt must say what the image says")
        if not isinstance(x.get("first", False), bool):
            err(w, "first must be true or false")
        card = x.get("card")
        if card is not None:
            if card.get("id") not in {p.get("id") for p in (data.get("map.json") or {}).get("paid") or []}:
                err(w, f"card.id must be a paid item in map.json, got {card.get('id')!r}")
            if not (card.get("badge") and card.get("note")):
                err(w, "card needs badge and note")
        for size, keys in (("wide", ("src",)), ("narrow", ("src", "src2x"))):
            im = x.get(size) or {}
            if not (is_int(im.get("w")) and is_int(im.get("h"))):
                err(w, f"{size} needs w and h in pixels")
            for k in keys:
                if not (im.get(k) and os.path.isfile(os.path.join(ROOT, im[k]))):
                    err(w, f"{size}.{k} is not a file in the repository: {im.get(k)!r}")
    for i, x in enumerate((data.get("stages.json") or {}).get("items", [])):
        w = f"stages.json items[{i}]"
        token(x.get("id"), w, "id")
        if not is_int(x.get("year")):
            err(w, "year must be a whole number")
        if not str(x.get("url", "")).startswith("https://"):
            err(w, "url must be an https link")

    for name in ("game.json", "daily.json"):
        for q in (data.get(name) or {}).get("questions", []):
            w = f"{name} {q.get('id')!r}"
            token(q.get("id"), w, "id")
            if q.get("answer") not in ("corr", "cause"):
                err(w, "answer must be corr or cause")
            if not str((q.get("chapter") or {}).get("url", "")).startswith("https://"):
                err(w, "chapter.url must be an https link")

    for w in warnings:
        print(f"::warning::{w}" if os.environ.get("GITHUB_ACTIONS") else f"warning: {w}")
    if errors:
        print("Data check failed:")
        for e in errors:
            print(" -", e)
        sys.exit(1)
    print(f"Data check passed ({len(files)} files)")


if __name__ == "__main__":
    main()
