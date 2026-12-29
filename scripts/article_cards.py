"""Make the 1200x630 share image for each article.

Writes assets/og/articles/<slug>.jpg for articles that have none. Needs Playwright with Chromium:

    pip install playwright && python -m playwright install chromium
    python3 scripts/article_cards.py          # only the missing ones
    python3 scripts/article_cards.py --all    # after changing titles or this design

Commit the images. An article without one falls back to the hub's share image.
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_builders import ROOT, esc, load  # noqa: E402

TEMPLATE = """<!doctype html><html lang="ko"><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>
*{{margin:0;box-sizing:border-box}}
body{{width:1200px;height:630px;font-family:"Pretendard Variable",Pretendard,"Noto Sans KR","Noto Sans CJK KR",sans-serif;color:#fff;word-break:keep-all;
background:linear-gradient(118deg,#23276A 0%,#333689 46%,#5B54B0 82%,#6E68BC 100%);padding:76px 84px;display:flex;flex-direction:column}}
.s{{font-size:30px;font-weight:700;color:#D9D6FF}}
h1{{font-size:{size}px;font-weight:800;letter-spacing:-.03em;line-height:1.28;margin-top:22px;text-wrap:balance}}
.f{{margin-top:auto;display:flex;justify-content:space-between;font-size:27px;color:rgba(255,255,255,.82)}}
.f b{{color:#fff}}
</style></head><body><p class="s">{series}</p><h1>{title}</h1>
<p class="f"><b>{author}</b><span>Causal Inference Hub</span></p></body></html>"""


async def main():
    from playwright.async_api import async_playwright
    out = os.path.join(ROOT, "assets", "og", "articles")
    os.makedirs(out, exist_ok=True)
    todo = [a for a in load("articles.json") if not a.get("url") and ("--all" in sys.argv or not os.path.exists(os.path.join(out, f"{a['slug']}.jpg")))]
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page(viewport={"width": 1200, "height": 630})
        for a in todo:
            series = esc(a.get("series") or "연재 글") + (f" {a['episode']}편" if a.get("episode") else "")
            size = 74 if len(a["title"]) <= 26 else 64 if len(a["title"]) <= 40 else 56
            await page.set_content(TEMPLATE.format(size=size, series=series, title=esc(a["title"]), author=esc(a["author"])), wait_until="networkidle")
            await page.evaluate("document.fonts.ready")
            await page.screenshot(path=os.path.join(out, f"{a['slug']}.jpg"), type="jpeg", quality=84)
        await browser.close()
    print(f"{len(todo)} article images")


if __name__ == "__main__":
    asyncio.run(main())
