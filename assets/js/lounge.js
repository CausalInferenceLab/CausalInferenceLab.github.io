/* 커뮤니티 (the lounge): one list of what is new around the team.
   - 연재: the team's own posts (data/articles.json), shown once their date comes; posts marked "pin" stay on top
   - 질문·공유·회고·소식: this repo's GitHub Discussions, collected into data/lounge.json on every deploy and
     whenever a discussion changes (scripts/build_lounge.py)
   The home page shows the pinned posts and the newest few ([data-lounge="home"]); lounge.html shows everything
   with a board filter ([data-lounge="page"]). Writing happens on GitHub. */
(() => {
  "use strict";
  const ROOT = new URL("../../", document.currentScript ? document.currentScript.src : location.href).href;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /* the boards in the order people meet them; 연재 is the team's posts, the rest are GitHub Discussions categories */
  const SERIES = "연재";
  const BOARDS = ["질문", "공유", "회고", "소식"];
  const REPO = "CausalInferenceLab/CausalInferenceLab.github.io";
  /* the home list: the pinned posts, then the newest few */
  const HOME_LATEST = 4;
  const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

  function ago(iso) {
    const t = Date.parse(iso);
    if (!t) return "";
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 60) return `${Math.max(1, m)}분 전`;
    if (m < 1440) return `${Math.round(m / 60)}시간 전`;
    if (m < 1440 * 14) return `${Math.round(m / 1440)}일 전`;
    const d = new Date(t + 9 * 3600e3);
    return `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
  }

  /* one shape for both kinds of rows */
  function fromTalk(p) {
    return {
      kind: "talk", board: p.category, title: p.title, url: p.url, ext: true, excerpt: p.excerpt,
      who: p.builder || p.login, avatar: p.avatar, builder: !!p.builder, at: p.at,
      comments: p.comments || 0, upvotes: p.upvotes || 0, answered: !!p.answered,
    };
  }
  function fromArticle(a, github) {
    const login = github.get(a.author) || "";
    return {
      kind: "series", board: SERIES, sub: a.series || "", slug: a.slug, title: a.title,
      url: a.url || `articles/${a.slug}.html`, ext: !!a.url, excerpt: a.summary || "",
      who: a.author || "인과추론팀", avatar: login ? `https://avatars.githubusercontent.com/${encodeURIComponent(login)}` : "",
      builder: !!login, at: `${a.date}T09:00:00+09:00`, pin: !!a.pin, episode: Number(a.episode) || 0,
    };
  }
  const newestFirst = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
  const ordered = (rows) => [...rows.filter((r) => r.pin).sort(newestFirst), ...rows.filter((r) => !r.pin).sort(newestFirst)];

  const writeUrl = (data) => `https://github.com/${data.repo || REPO}/discussions/new/choose`;
  /* the home page's side column: short rows (title, then where and who), and two ways into the community */
  function sideRowHTML(r) {
    const ev = r.kind === "series"
      ? `data-event="read_post" data-event-params='${esc(JSON.stringify({ post: r.slug, placement: "lounge_home" }))}' data-post`
      : `data-event="lounge_open" data-event-params='${esc(JSON.stringify({ category: r.board, placement: "home" }))}'`;
    const reply = r.kind === "talk" ? (r.answered ? "답변 채택" : r.comments ? `답 ${r.comments}` : r.board === "질문" ? "답을 기다려요" : "") : "";
    return `<li class="cm-r is-${r.kind}">
      <a class="cm-t" href="${esc(r.url)}"${r.ext ? ' target="_blank" rel="noopener"' : ""} ${ev}>${esc(r.title)}</a>
      <p class="cm-m"><b>${esc(r.board)}</b><span>${esc(r.who)}</span><span>${esc(ago(r.at))}</span>${reply ? `<span>${esc(reply)}</span>` : ""}${r.pin ? '<span class="lg-pin">고정</span>' : ""}</p>
    </li>`;
  }
  function renderHome(el, data, rows) {
    const latest = rows.filter((r) => !r.pin).slice(0, HOME_LATEST);
    const shown = [...rows.filter((r) => r.pin), ...latest];
    el.innerHTML = `${shown.length ? `<ol class="cm-list">${shown.map(sideRowHTML).join("")}</ol>` : '<p class="lg-none">아직 올라온 글이 없습니다.</p>'}
      <p class="cm-acts"><a class="btn" href="${esc(writeUrl(data))}" target="_blank" rel="noopener" data-event="lounge_write" data-event-params='{"category":"any","placement":"home"}'>질문하기</a><a class="cm-all" href="lounge.html" data-event="lounge_more" data-event-params='{"placement":"home"}'>커뮤니티 전체 보기<span aria-hidden="true"> →</span></a></p>`;
  }

  /* ---------- the community page: picks first, the boards as tiles, the series, then every post as a card ---------- */
  const BOARD_INFO = {
    "": ["전체", "올라온 모든 글", "--muted"],
    "연재": ["연재", "인과추론팀이 매주 쓰는 글", "--accent"],
    "질문": ["질문", "막힌 문제를 묻고 답합니다", "--l-lounge"],
    "공유": ["공유", "써 본 방법과 자료를 나눕니다", "--l-behavior"],
    "회고": ["회고", "프로젝트와 커리어를 돌아봅니다", "--l-ml"],
    "소식": ["소식", "행사, 모집, 채용 소식", "--l-exp"],
  };
  const SERIES_COLORS = ["--accent", "--l-lounge", "--l-ml", "--l-exp", "--l-behavior"];
  const tone = (r) => (BOARD_INFO[r.board] ? BOARD_INFO[r.board][2] : "--muted");
  const face = (r) => `<span class="avatar sm" aria-hidden="true">${esc(String(r.who).slice(0, 1).toUpperCase())}${r.avatar ? `<img src="${esc(`${r.avatar}${r.avatar.includes("?") ? "&" : "?"}s=64`)}" alt="" loading="lazy" data-fallback="1">` : ""}</span>`;
  const openAttrs = (r, where) => `href="${esc(r.url)}"${r.ext ? ' target="_blank" rel="noopener"' : ""} ${r.kind === "series"
    ? `data-event="read_post" data-event-params='${esc(JSON.stringify({ post: r.slug, placement: `lounge_${where}` }))}' data-post`
    : `data-event="lounge_open" data-event-params='${esc(JSON.stringify({ category: r.board, placement: where }))}'`}`;

  function cardHTML(r) {
    const reply = r.kind === "talk" ? (r.answered ? '<span class="lg-done">답변 채택</span>' : r.comments ? `<span>답 ${r.comments}</span>` : r.board === "질문" ? '<span class="lg-wait">답을 기다려요</span>' : "") : "";
    return `<li class="cp-card" style="--c: var(${tone(r)})">
      <p class="cp-tag"><b>${esc(r.board)}</b>${r.sub ? `<span>${esc(r.sub)}${r.episode ? ` · ${r.episode}편` : ""}</span>` : ""}${r.pin ? '<span class="lg-pin">고정</span>' : ""}</p>
      <a class="cp-t" ${openAttrs(r, "lounge")}>${esc(r.title)}</a>
      ${r.excerpt ? `<p class="cp-x">${esc(r.excerpt)}</p>` : ""}
      <p class="cp-by">${face(r)}<b>${esc(r.who)}</b>${r.kind === "talk" && r.builder ? '<span class="lg-badge">Builder</span>' : ""}<span>${esc(ago(r.at))}</span>${reply}${r.upvotes ? `<span>추천 ${r.upvotes}</span>` : ""}</p>
    </li>`;
  }

  function renderPage(el, data, rows, articles) {
    const boards = ["", SERIES, ...BOARDS];
    const params = new URLSearchParams(location.search);
    let pick = boards.includes(params.get("c")) ? params.get("c") : "", series = "", query = "";
    /* the series, in the order they started, with how many parts are out of how many planned */
    const planned = new Map();
    (articles || []).forEach((a) => { if (a && a.series) planned.set(a.series, (planned.get(a.series) || 0) + 1); });
    const seriesList = [...planned.keys()].map((name) => {
      const out = rows.filter((r) => r.kind === "series" && r.sub === name).sort((x, y) => (x.episode - y.episode) || (x.at < y.at ? -1 : 1));
      return { name, out, total: planned.get(name) };
    }).filter((x) => x.out.length).sort((x, y) => (x.out[0].at < y.out[0].at ? -1 : 1));
    const count = (b) => rows.filter((r) => !b || r.board === b).length;
    const match = (r) => { const q = query.trim().toLowerCase(); return !q || [r.title, r.excerpt, r.who, r.sub].some((t) => String(t || "").toLowerCase().includes(q)); };

    el.innerHTML = `<div class="cp-cats" role="group" aria-label="게시판"></div>
      <div class="cp-cols">
        <div class="cp-main">
          <section class="cp-picks" aria-labelledby="cp-picks-t" hidden></section>
          <section class="cp-series" aria-labelledby="cp-series-t" hidden></section>
          <div class="cp-tools"><h2 id="cp-list-t"></h2><label class="cp-search"><span class="sr-only">글 찾기</span><input type="search" placeholder="제목이나 내용으로 찾기" autocomplete="off" maxlength="60"></label></div>
          <ol class="cp-list" aria-labelledby="cp-list-t"></ol>
        </div>
        <aside class="cp-side" aria-label="글쓰기 안내"></aside>
      </div>`;
    const side = document.getElementById("cp-side-src");
    if (side) { el.querySelector(".cp-side").append(...side.content.cloneNode(true).childNodes); }
    el.querySelectorAll("[data-write]").forEach((a) => { a.href = writeUrl(data); });
    const $ = (q) => el.querySelector(q);

    const draw = () => {
      $(".cp-cats").innerHTML = boards.map((b) => { const [name, desc, c] = BOARD_INFO[b]; return `<button type="button" class="cp-cat" style="--c: var(${c})" aria-pressed="${pick === b}" data-lg-cat="${esc(b)}"><span class="cp-cat-n"><b>${esc(name)}</b><i>${count(b)}</i></span><span class="cp-cat-d">${esc(desc)}</span></button>`; }).join("");
      const plain = !query.trim() && !series;
      const picks = rows.filter((r) => r.pin);
      const pk = $(".cp-picks");
      pk.hidden = !(plain && !pick && picks.length);
      if (!pk.hidden) pk.innerHTML = `<h2 id="cp-picks-t">먼저 읽어 보세요</h2><ul>${picks.map((r) => `<li style="--c: var(${tone(r)})"><a ${openAttrs(r, "lounge_pick")}><span class="cp-pick-k">${esc(r.sub || r.board)}</span><b>${esc(r.title)}</b><span class="cp-pick-x">${esc(r.excerpt)}</span><span class="cp-pick-go">읽기<span aria-hidden="true"> →</span></span></a></li>`).join("")}</ul>`;
      const sr = $(".cp-series");
      sr.hidden = !(!query.trim() && (!pick || pick === SERIES) && seriesList.length);
      if (!sr.hidden) sr.innerHTML = `<h2 id="cp-series-t">연재 시리즈</h2><ul>${seriesList.map((x, i) => { const last = x.out[x.out.length - 1]; return `<li style="--c: var(${SERIES_COLORS[i % SERIES_COLORS.length]})"><button type="button" class="cp-ser" aria-pressed="${series === x.name}" data-lg-series="${esc(x.name)}"><b>${esc(x.name)}</b><span class="cp-ser-n">${x.out.length}편 공개${x.total > x.out.length ? ` · 전체 ${x.total}편` : ""}</span><span class="cp-ser-l">최근 글: ${esc(last.title)}</span></button><a class="cp-ser-go" ${openAttrs(x.out[0], "lounge_series")}>1편부터 읽기<span aria-hidden="true"> →</span></a></li>`; }).join("")}</ul>`;
      /* the picks already sit on top of the plain view, so the list under them does not repeat them */
      const shown = rows.filter((r) => (!pick || r.board === pick) && (!series || r.sub === series) && match(r) && !(r.pin && !pk.hidden));
      const label = series || (pick ? BOARD_INFO[pick][0] : "전체");
      $("#cp-list-t").innerHTML = `${esc(pk.hidden ? `${label} 글` : "최신 글")} <i>${shown.length}</i>${series ? ' <button type="button" class="cp-clear" data-lg-series="">시리즈 해제</button>' : ""}`;
      $(".cp-list").innerHTML = shown.length ? shown.map(cardHTML).join("")
        : `<li class="cp-empty"><p>${query.trim() ? "찾는 글이 없습니다. 다른 말로 찾아보거나 직접 물어보세요." : `아직 ${esc(label)} 게시판에 글이 없습니다. 첫 글을 올려 보세요.`}</p><a class="btn" href="${esc(writeUrl(data))}" target="_blank" rel="noopener" data-event="lounge_write" data-event-params='${esc(JSON.stringify({ category: pick || "any", placement: "lounge_empty" }))}'>글쓰기</a></li>`;
    };
    el.addEventListener("click", (e) => {
      const c = e.target.closest("[data-lg-cat]"), sbtn = e.target.closest("[data-lg-series]");
      if (c) {
        pick = c.dataset.lgCat; series = "";
        window.hubTrack && window.hubTrack("lounge_filter", { category: pick || "all" });
        const q = new URLSearchParams(location.search);
        if (pick) q.set("c", pick); else q.delete("c");
        history.replaceState(null, "", `${location.pathname}${q.toString() ? `?${q}` : ""}${location.hash}`);
        draw();
      } else if (sbtn) {
        series = series === sbtn.dataset.lgSeries ? "" : sbtn.dataset.lgSeries;
        if (series) { pick = SERIES; window.hubTrack && window.hubTrack("lounge_filter", { category: "series", series }); }
        draw();
        if (series) $(".cp-tools").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }
    });
    el.querySelector(".cp-search input").addEventListener("input", (e) => {
      query = e.target.value;
      const sel = [e.target.selectionStart, e.target.selectionEnd];
      draw();
      /* only the list and the sections above it are redrawn, so the box keeps its focus and caret */
      e.target.setSelectionRange(sel[0], sel[1]);
    });
    draw();
  }

  /* old links to the tabs this page once had land on the section that holds them now */
  const MOVED = { "#lounge": "news", "#posts": "news", "#repo-news": "news", "#topics": "materials" };
  /* Builder and the events moved to the about page */
  const ABOUT = ["#contrib", "#events", "#stage", "#roster"];
  function oldHash() {
    if (ABOUT.includes(location.hash) && !document.getElementById(location.hash.slice(1))) { location.replace(`${ROOT}about.html${location.hash}`); return; }
    const id = MOVED[location.hash];
    const el = id && document.getElementById(id);
    if (!el) return;
    history.replaceState(history.state, "", `${location.pathname}${location.search}#${id}`);
    el.scrollIntoView();
  }

  async function start() {
    oldHash();
    addEventListener("hashchange", oldHash);
    const boxes = [...document.querySelectorAll("[data-lounge]")];
    if (!boxes.length) return;
    const get = (f, empty) => fetch(`${ROOT}data/${f}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : empty)).catch(() => empty);
    const [data, articles, people] = await Promise.all([get("lounge.json", { posts: [], categories: [] }), get("articles.json", []), get("builders.json", [])]);
    const team = Array.isArray(people) ? people : [];
    const github = new Map(team.filter((p) => p.github).map((p) => [p.name, p.github]));
    const today = todayKST();
    const rows = ordered([
      ...(data.posts || []).map(fromTalk),
      ...(Array.isArray(articles) ? articles : []).filter((a) => a && a.title && a.date && String(a.date) <= today).map((a) => fromArticle(a, github)),
    ]);
    boxes.forEach((el) => (el.dataset.lounge === "page" ? renderPage(el, data, rows, Array.isArray(articles) ? articles : []) : renderHome(el, data, rows)));
    const rules = location.hash === "#rules" && document.getElementById("rules");
    if (rules) rules.scrollIntoView();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
