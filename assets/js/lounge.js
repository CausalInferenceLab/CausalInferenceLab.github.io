/* The lounge: the latest GitHub Discussions of this repo, collected into data/lounge.json on every deploy
   and whenever a discussion changes (scripts/build_lounge.py), together with the team's own posts
   (data/articles.json, shown as 연재 once their date comes). Posts marked "pin" stay on top.
   The home page shows the pinned posts and the newest few ([data-lounge="home"]); lounge.html shows
   everything with a board filter ([data-lounge="page"]). Writing happens on GitHub. */
(() => {
  "use strict";
  const ROOT = new URL("../../", document.currentScript ? document.currentScript.src : location.href).href;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /* the boards in the order people meet them; 연재 is the team's posts, the rest are GitHub Discussions categories */
  const SERIES = "연재";
  const BOARDS = ["질문", "공유", "회고", "소식"];
  const REPO = "CausalInferenceLab/CausalInferenceLab.github.io";
  const HOME_LATEST = 3;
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
      url: a.url || `article.html#${a.slug}`, ext: !!a.url, excerpt: a.summary || "",
      who: a.author || "인과추론팀", avatar: login ? `https://avatars.githubusercontent.com/${encodeURIComponent(login)}` : "",
      builder: !!login, at: `${a.date}T09:00:00+09:00`, pin: !!a.pin,
    };
  }
  const newestFirst = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
  const ordered = (rows) => [...rows.filter((r) => r.pin).sort(newestFirst), ...rows.filter((r) => !r.pin).sort(newestFirst)];

  const writeUrl = (data) => `https://github.com/${data.repo || REPO}/discussions/new/choose`;
  const writeBtn = (data, where) => `<a class="btn lg-btn" href="${esc(writeUrl(data))}" target="_blank" rel="noopener" data-event="lounge_write" data-event-params='${esc(JSON.stringify({ category: "any", placement: where }))}'>글쓰기</a>`;

  function rowHTML(r, where) {
    const ev = r.kind === "series"
      ? `data-event="read_post" data-event-params='${esc(JSON.stringify({ post: r.slug, placement: `lounge_${where}` }))}' data-post`
      : `data-event="lounge_open" data-event-params='${esc(JSON.stringify({ category: r.board, placement: where }))}'`;
    const pic = r.avatar ? `<img src="${esc(`${r.avatar}${r.avatar.includes("?") ? "&" : "?"}s=64`)}" alt="" loading="lazy" data-fallback="1">` : "";
    const meta = r.kind === "talk" ? [
      r.answered ? '<span class="lg-done">답변 채택</span>' : "",
      r.comments ? `<span>답 ${r.comments}</span>` : (r.board === "질문" ? '<span class="lg-wait">답을 기다려요</span>' : ""),
      r.upvotes ? `<span>추천 ${r.upvotes}</span>` : "",
    ].filter(Boolean).join("") : "";
    return `<li class="lg-r${r.kind === "series" ? " is-ours" : ""}">
      <p class="lg-src"><span class="avatar sm" aria-hidden="true">${esc(String(r.who).slice(0, 1).toUpperCase())}${pic}</span><span class="lg-by">${esc(r.who)}</span>${r.kind === "talk" && r.builder ? '<span class="lg-badge">Builder</span>' : ""}<span class="lg-where"><b>${esc(r.board)}</b>${r.sub ? `<span class="lg-sub"> › ${esc(r.sub)}</span>` : ""}</span><span>${esc(ago(r.at))}</span>${r.pin ? '<span class="lg-pin">고정</span>' : ""}</p>
      <a class="lg-h" href="${esc(r.url)}"${r.ext ? ' target="_blank" rel="noopener"' : ""} ${ev}>${esc(r.title)}</a>
      ${r.excerpt ? `<p class="lg-x">${esc(r.excerpt)}</p>` : ""}
      ${meta ? `<p class="lg-meta">${meta}</p>` : ""}
    </li>`;
  }
  const listHTML = (rows, where) => `<ol class="lg-res">${rows.map((r) => rowHTML(r, where)).join("")}</ol>`;

  function renderHome(el, data, rows) {
    const pins = rows.filter((r) => r.pin);
    const shown = [...pins, ...rows.filter((r) => !r.pin).slice(0, HOME_LATEST)];
    el.innerHTML = `<div class="lg-head"><p>데이터 실무자가 묻고 나누는 곳입니다. 인과추론팀의 연재도 여기에 올라옵니다.</p>${writeBtn(data, "home")}</div>
      ${shown.length ? listHTML(shown, "home") : '<p class="lg-none">아직 올라온 글이 없습니다. 첫 질문을 올려 주세요.</p>'}
      <p class="lg-more"><a href="lounge.html" data-event="lounge_more" data-event-params='{"placement":"home"}'>라운지 전체 보기<span aria-hidden="true"> →</span></a></p>`;
  }

  function renderPage(el, data, rows) {
    const boards = [SERIES, ...BOARDS.filter((b) => (data.categories || []).some((c) => c.name === b) || rows.some((r) => r.board === b))];
    const params = new URLSearchParams(location.search);
    let pick = boards.includes(params.get("c")) ? params.get("c") : "";
    const draw = () => {
      const shown = rows.filter((r) => !pick || r.board === pick);
      const f = (name, label) => `<button type="button" class="lg-f" aria-pressed="${pick === name}" data-lg-cat="${esc(name)}">${esc(label)}</button>`;
      el.innerHTML = `<div class="lg-bar"><div class="lg-fs" role="group" aria-label="게시판">${f("", "전체")}${boards.map((b) => f(b, b)).join("")}</div>${writeBtn(data, "lounge")}</div>
        ${shown.length ? listHTML(shown, "lounge") : `<p class="lg-none">${esc(pick)} 게시판에 아직 글이 없습니다.</p>`}
        <p class="lg-more"><a href="https://github.com/${esc(data.repo || REPO)}/discussions" target="_blank" rel="noopener">GitHub에서 토론 모두 보기<span aria-hidden="true"> ↗</span></a></p>`;
    };
    el.addEventListener("click", (e) => {
      const c = e.target.closest("[data-lg-cat]");
      if (!c) return;
      pick = c.dataset.lgCat;
      window.hubTrack && window.hubTrack("lounge_filter", { category: pick || "all" });
      const q = new URLSearchParams(location.search);
      if (pick) q.set("c", pick); else q.delete("c");
      history.replaceState(null, "", `${location.pathname}${q.toString() ? `?${q}` : ""}${location.hash}`);
      draw();
    });
    draw();
  }

  /* ---------- 레포 소식: the team's GitHub activity (data/activity.json), one line per person, repo, kind and day ---------- */
  const KIND = {
    pr_open: (n) => (n > 1 ? `PR ${n}개를 올렸습니다` : "PR을 올렸습니다"), pr_merge: (n) => (n > 1 ? `PR ${n}개를 머지했습니다` : "PR을 머지했습니다"), push: (n) => (n > 1 ? `커밋을 ${n}번 올렸습니다` : "커밋을 올렸습니다"),
    issue: (n) => (n > 1 ? `이슈 ${n}개를 열었습니다` : "이슈를 열었습니다"), comment: (n) => (n > 1 ? `댓글 ${n}개를 남겼습니다` : "댓글을 남겼습니다"), review: (n) => (n > 1 ? `리뷰 ${n}개를 남겼습니다` : "리뷰를 남겼습니다"),
    release: () => "새 버전을 냈습니다", star: () => "별을 달았습니다", repo: () => "새 레포를 열었습니다",
  };
  const kstDay = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
  async function renderRepoNews(el) {
    const get = (f) => fetch(`${ROOT}data/${f}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [act, people] = await Promise.all([get("activity.json"), get("builders.json")]);
    const names = new Map((Array.isArray(people) ? people : []).filter((p) => p.github).map((p) => [p.github.toLowerCase(), p.name]));
    const items = ((act && act.items) || []).filter((x) => x && x.login && x.repo && KIND[x.kind]).sort((a, b) => (a.at < b.at ? 1 : -1));
    const groups = [];
    items.forEach((x) => {
      const key = `${x.login}|${x.repo}|${x.kind}|${kstDay(x.at)}`;
      const g = groups.find((y) => y.key === key);
      if (g) { g.n += 1; return; }
      groups.push({ key, n: 1, first: x });
    });
    if (!groups.length) { el.innerHTML = '<p class="lg-none">최근 소식이 아직 없습니다.</p>'; return; }
    el.innerHTML = `<ol class="lg-res rn-list">${groups.slice(0, 12).map(({ n, first: x }) => {
      const who = names.get(x.login.toLowerCase()) || x.login;
      const url = x.url && /^https:\/\/github\.com\//.test(x.url) ? x.url : `https://github.com/CausalInferenceLab/${encodeURIComponent(x.repo)}`;
      const line = x.kind === "star" ? `${esc(who)}님이 <b>${esc(x.repo)}</b>에 ${KIND.star(n)}` : `${esc(who)}님이 <b>${esc(x.repo)}</b>에 ${KIND[x.kind](n)}`;
      return `<li class="lg-r rn-${esc(x.kind)}"><a class="rn-main" href="${esc(url)}" target="_blank" rel="noopener" data-event="repo_news_open" data-event-params='${esc(JSON.stringify({ repo: x.repo, kind: x.kind }))}'>
        <span class="avatar sm" aria-hidden="true">${esc(who.slice(0, 1).toUpperCase())}<img src="https://github.com/${esc(encodeURIComponent(x.login))}.png?size=64" alt="" loading="lazy" data-fallback="1"></span>
        <span class="rn-tx"><span class="rn-t">${line}</span>${x.title ? `<span class="rn-x">${esc(x.title)}${n > 1 ? ` 외 ${n - 1}개` : ""}</span>` : ""}</span><span class="rn-at">${esc(ago(x.at))}</span></a></li>`;
    }).join("")}</ol><p class="lg-more"><a href="https://github.com/CausalInferenceLab" target="_blank" rel="noopener">GitHub에서 팀 레포 보기<span aria-hidden="true"> ↗</span></a></p>`;
  }

  /* ---------- home tabs: 라운지 (default), 커리큘럼, 자료, 연재, 레포 소식 under the question box ---------- */
  function wireTabs() {
    const bar = document.querySelector(".ht-bar");
    if (!bar) return;
    const tabs = [...bar.querySelectorAll("[role=tab]")];
    const panels = tabs.map((t) => document.getElementById(t.getAttribute("aria-controls"))).filter(Boolean);
    const drawn = new Set();
    const show = (id, how) => {
      const tab = tabs.find((t) => t.getAttribute("aria-controls") === id);
      if (!tab) return false;
      tabs.forEach((t) => { const on = t === tab; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; });
      panels.forEach((p) => { p.hidden = p.id !== id; });
      if (id === "repo-news" && !drawn.has(id)) { drawn.add(id); const box = document.querySelector("[data-repo-news]"); if (box) renderRepoNews(box); }
      /* parts of a panel that measure themselves (the map, sparklines) draw again now that it is shown */
      window.dispatchEvent(new Event("resize"));
      if (how) window.hubTrack && window.hubTrack("home_tab", { tab: id, placement: how });
      return true;
    };
    window.hubShowTab = (id) => show(id);
    bar.addEventListener("click", (e) => {
      const t = e.target.closest("[role=tab]");
      if (!t) return;
      const id = t.getAttribute("aria-controls");
      show(id, "tab");
      history.replaceState(null, "", id === tabs[0].getAttribute("aria-controls") ? location.pathname + location.search : `#${id}`);
    });
    bar.addEventListener("keydown", (e) => {
      const i = tabs.indexOf(document.activeElement);
      if (i < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const j = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs[j].focus(); tabs[j].click();
    });
    /* a link to a panel (the header stops, "#lounge" links) opens its tab first, then the page scrolls there */
    const panelOf = (hash) => { const el = hash && hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null; return el ? panels.find((p) => p === el || p.contains(el)) : null; };
    document.addEventListener("click", (e) => {
      const a = e.target.closest('a[href^="#"], a[href^="/#"]');
      if (!a) return;
      const p = panelOf(a.getAttribute("href").replace(/^\//, ""));
      if (p && p.hidden) show(p.id, "link");
    }, true);
    const fromHash = () => { const p = panelOf(location.hash); if (p && p.hidden) { show(p.id); requestAnimationFrame(() => p.scrollIntoView()); } };
    addEventListener("hashchange", fromHash);
    fromHash();
  }

  async function start() {
    wireTabs();
    const rules = document.getElementById("rules");
    if (rules && location.hash === "#rules") rules.open = true;
    const boxes = [...document.querySelectorAll("[data-lounge]")];
    if (!boxes.length) return;
    const get = (f, empty) => fetch(`${ROOT}data/${f}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : empty)).catch(() => empty);
    const [data, articles, people] = await Promise.all([get("lounge.json", { posts: [], categories: [] }), get("articles.json", []), get("builders.json", [])]);
    const github = new Map((Array.isArray(people) ? people : []).filter((p) => p.github).map((p) => [p.name, p.github]));
    const today = todayKST();
    const rows = ordered([
      ...(data.posts || []).map(fromTalk),
      ...(Array.isArray(articles) ? articles : []).filter((a) => a && a.title && a.date && String(a.date) <= today).map((a) => fromArticle(a, github)),
    ]);
    boxes.forEach((el) => (el.dataset.lounge === "page" ? renderPage(el, data, rows) : renderHome(el, data, rows)));
    const n = document.getElementById("n-lounge");
    if (n && (data.posts || []).length) n.textContent = String(data.posts.length);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
