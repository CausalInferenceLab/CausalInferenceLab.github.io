/* Turn article Markdown into HTML while the site is being built (called by build_articles.py).

   Reads {"slug": "markdown", ...} on stdin and writes {"slug": {"html", "toc", "chars", "tables"}, ...}.
   Uses the copy of marked in assets/vendor, so nothing has to be installed. Articles arrive in pull
   requests: raw HTML in them is shown as text, apart from a few plain inline tags. */
"use strict";
const path = require("path");
const { Marked } = require(path.join(__dirname, "..", "assets", "vendor", "marked-12.0.2.min.js"));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const plain = (html) => html.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
const INLINE = /^<\/?(?:strong|em|b|i|sub|sup|br)\s*\/?>$/i;
const LINK = /^(?:https?:\/\/|\/(?!\/)|#|mailto:)/i;

function render(md) {
  const toc = [], used = new Set();
  let tables = 0;
  const renderer = {
    html(raw) { return raw.replace(/<[^>]*>|[^<]+|</g, (t) => (INLINE.test(t.trim()) ? t : t.startsWith("<") ? esc(t) : t)); },
    heading(text, level) {
      const title = plain(text);
      const base = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "section";
      let id = base;
      for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
      used.add(id);
      /* the page title is the only h1 */
      const h = Math.max(2, level);
      toc.push({ id, title, level: h });
      return `<h${h} id="${esc(id)}">${text}</h${h}>\n`;
    },
    link(href, title, text) {
      if (!LINK.test(href || "")) return text;
      const out = /^https?:/i.test(href);
      return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ""}${out ? ' target="_blank" rel="noopener"' : ""}>${text}</a>`;
    },
    image(href, title, text) {
      return LINK.test(href || "") ? `<img src="${esc(href)}" alt="${esc(text || "")}" loading="lazy" decoding="async">` : esc(text || "");
    },
    /* wide tables scroll sideways on phones, so the scroll area has to be reachable by keyboard */
    table(header, body) {
      tables += 1;
      return `<div class="table-wrap" tabindex="0" role="region" aria-label="표, 가로로 스크롤할 수 있습니다"><table>\n<thead>\n${header}</thead>\n${body ? `<tbody>${body}</tbody>\n` : ""}</table></div>\n`;
    }
  };
  const html = new Marked({ renderer }).parse(md);
  return { html, toc, chars: plain(html).replace(/\s+/g, "").length, tables };
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  const out = {};
  for (const [slug, md] of Object.entries(JSON.parse(input))) out[slug] = render(md);
  process.stdout.write(JSON.stringify(out));
});
