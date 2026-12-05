/* 커뮤니티 (the lounge): one list of what is new around the team.
   - 연재: the team's own posts (data/articles.json), shown once their date comes; posts marked "pin" stay on top
   - 레포 소식: the team's GitHub activity (data/activity.json), one row per person, repo, kind and day
   - 질문·공유·회고·소식: this repo's GitHub Discussions, collected into data/lounge.json on every deploy and
     whenever a discussion changes (scripts/build_lounge.py)
   The home page shows the pinned posts and the newest few ([data-lounge="home"]); lounge.html shows everything
   with a board filter ([data-lounge="page"]). Writing happens on GitHub. */
(() => {
  "use strict";
  const ROOT = new URL("../../", document.currentScript ? document.currentScript.src : location.href).href;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /* the boards in the order people meet them; 연재 is the team's posts, the rest are GitHub Discussions categories */
  const SERIES = "연재", REPO_NEWS = "레포 소식";
  const BOARDS = ["질문", "공유", "회고", "소식"];
  const REPO = "CausalInferenceLab/CausalInferenceLab.github.io";
  /* the home list: the pinned posts, then the newest few, of which at most two are repo news */
  const HOME_LATEST = 4, HOME_REPO = 2, PAGE_REPO = 12;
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
      : r.kind === "repo" ? `data-event="repo_news_open" data-event-params='${esc(JSON.stringify({ repo: r.repo, kind: r.act, placement: where }))}'`
      : `data-event="lounge_open" data-event-params='${esc(JSON.stringify({ category: r.board, placement: where }))}'`;
    const pic = r.avatar ? `<img src="${esc(`${r.avatar}${r.avatar.includes("?") ? "&" : "?"}s=64`)}" alt="" loading="lazy" data-fallback="1">` : "";
    const meta = r.kind === "talk" ? [
      r.answered ? '<span class="lg-done">답변 채택</span>' : "",
      r.comments ? `<span>답 ${r.comments}</span>` : (r.board === "질문" ? '<span class="lg-wait">답을 기다려요</span>' : ""),
      r.upvotes ? `<span>추천 ${r.upvotes}</span>` : "",
    ].filter(Boolean).join("") : "";
    return `<li class="lg-r is-${r.kind}">
      <p class="lg-src"><span class="avatar sm" aria-hidden="true">${esc(String(r.who).slice(0, 1).toUpperCase())}${pic}</span><span class="lg-by">${esc(r.who)}</span>${r.kind === "talk" && r.builder ? '<span class="lg-badge">Builder</span>' : ""}<span class="lg-where"><b>${esc(r.board)}</b>${r.sub ? `<span class="lg-sub"> › ${esc(r.sub)}</span>` : ""}</span><span>${esc(ago(r.at))}</span>${r.pin ? '<span class="lg-pin">고정</span>' : ""}</p>
      <a class="lg-h" href="${esc(r.url)}"${r.ext ? ' target="_blank" rel="noopener"' : ""} ${ev}>${esc(r.title)}</a>
      ${r.excerpt ? `<p class="lg-x">${esc(r.excerpt)}</p>` : ""}
      ${meta ? `<p class="lg-meta">${meta}</p>` : ""}
    </li>`;
  }
  const listHTML = (rows, where) => `<ol class="lg-res">${rows.map((r) => rowHTML(r, where)).join("")}</ol>`;

  /* the home page's side column: short rows (title, then where and who), and two ways into the community */
  function sideRowHTML(r) {
    const ev = r.kind === "series"
      ? `data-event="read_post" data-event-params='${esc(JSON.stringify({ post: r.slug, placement: "lounge_home" }))}' data-post`
      : r.kind === "repo" ? `data-event="repo_news_open" data-event-params='${esc(JSON.stringify({ repo: r.repo, kind: r.act, placement: "home" }))}'`
      : `data-event="lounge_open" data-event-params='${esc(JSON.stringify({ category: r.board, placement: "home" }))}'`;
    const reply = r.kind === "talk" ? (r.answered ? "답변 채택" : r.comments ? `답 ${r.comments}` : r.board === "질문" ? "답을 기다려요" : "") : "";
    return `<li class="cm-r is-${r.kind}">
      <a class="cm-t" href="${esc(r.url)}"${r.ext ? ' target="_blank" rel="noopener"' : ""} ${ev}>${esc(r.kind === "repo" ? `${r.who}님이 ${r.title}` : r.title)}</a>
      <p class="cm-m"><b>${esc(r.board)}</b>${r.kind === "repo" ? "" : `<span>${esc(r.who)}</span>`}<span>${esc(ago(r.at))}</span>${reply ? `<span>${esc(reply)}</span>` : ""}${r.pin ? '<span class="lg-pin">고정</span>' : ""}</p>
    </li>`;
  }
  function renderHome(el, data, rows) {
    let repoShown = 0;
    const latest = rows.filter((r) => !r.pin).filter((r) => r.kind !== "repo" || ++repoShown <= HOME_REPO).slice(0, HOME_LATEST);
    const shown = [...rows.filter((r) => r.pin), ...latest];
    el.innerHTML = `${shown.length ? `<ol class="cm-list">${shown.map(sideRowHTML).join("")}</ol>` : '<p class="lg-none">아직 올라온 글이 없습니다.</p>'}
      <p class="cm-acts"><a class="btn" href="${esc(writeUrl(data))}" target="_blank" rel="noopener" data-event="lounge_write" data-event-params='{"category":"any","placement":"home"}'>질문하기</a><a class="cm-all" href="lounge.html" data-event="lounge_more" data-event-params='{"placement":"home"}'>커뮤니티 전체 보기<span aria-hidden="true"> →</span></a></p>`;
  }

  function renderPage(el, data, rows) {
    const boards = [SERIES, ...(rows.some((r) => r.kind === "repo") ? [REPO_NEWS] : []), ...BOARDS.filter((b) => (data.categories || []).some((c) => c.name === b) || rows.some((r) => r.board === b))];
    const params = new URLSearchParams(location.search);
    let pick = boards.includes(params.get("c")) ? params.get("c") : "";
    const draw = () => {
      /* every board together shows only the newest few repo rows, so they do not bury the posts */
      let repoShown = 0;
      const shown = rows.filter((r) => (pick ? r.board === pick : r.kind !== "repo" || ++repoShown <= HOME_LATEST));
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

  /* ---------- 레포 소식: the team's GitHub activity (data/activity.json), one row per person, repo, kind and day ---------- */
  const KIND = {
    pr_open: (n) => (n > 1 ? `PR ${n}개를 올렸습니다` : "PR을 올렸습니다"), pr_merge: (n) => (n > 1 ? `PR ${n}개를 머지했습니다` : "PR을 머지했습니다"), push: (n) => (n > 1 ? `커밋을 ${n}번 올렸습니다` : "커밋을 올렸습니다"),
    issue: (n) => (n > 1 ? `이슈 ${n}개를 열었습니다` : "이슈를 열었습니다"), comment: (n) => (n > 1 ? `댓글 ${n}개를 남겼습니다` : "댓글을 남겼습니다"), review: (n) => (n > 1 ? `리뷰 ${n}개를 남겼습니다` : "리뷰를 남겼습니다"),
    release: () => "새 버전을 냈습니다", star: () => "별을 달았습니다", repo: () => "새 레포를 열었습니다",
  };
  const kstDay = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
  function fromActivity(act, people) {
    const names = new Map(people.filter((p) => p.github).map((p) => [String(p.github).toLowerCase(), p.name]));
    const items = ((act && act.items) || []).filter((x) => x && x.login && x.repo && x.at && KIND[x.kind]).sort((a, b) => (a.at < b.at ? 1 : -1));
    const groups = [];
    items.forEach((x) => {
      const key = `${x.login}|${x.repo}|${x.kind}|${kstDay(x.at)}`;
      const g = groups.find((y) => y.key === key);
      if (g) { g.n += 1; return; }
      groups.push({ key, n: 1, first: x });
    });
    return groups.slice(0, PAGE_REPO).map(({ n, first: x }) => {
      const who = names.get(String(x.login).toLowerCase()) || x.login;
      return {
        kind: "repo", board: REPO_NEWS, sub: x.repo, repo: x.repo, act: x.kind, title: `${x.repo}에 ${KIND[x.kind](n)}`,
        url: x.url && /^https:\/\/github\.com\//.test(x.url) ? x.url : `https://github.com/CausalInferenceLab/${encodeURIComponent(x.repo)}`, ext: true,
        excerpt: x.title ? `${x.title}${n > 1 ? ` 외 ${n - 1}개` : ""}` : "",
        who, avatar: `https://avatars.githubusercontent.com/${encodeURIComponent(x.login)}`, builder: false, at: x.at,
      };
    });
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
    const rules = document.getElementById("rules");
    if (rules && location.hash === "#rules") rules.open = true;
    const boxes = [...document.querySelectorAll("[data-lounge]")];
    if (!boxes.length) return;
    const get = (f, empty) => fetch(`${ROOT}data/${f}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : empty)).catch(() => empty);
    const [data, articles, people, act] = await Promise.all([get("lounge.json", { posts: [], categories: [] }), get("articles.json", []), get("builders.json", []), get("activity.json", null)]);
    const team = Array.isArray(people) ? people : [];
    const github = new Map(team.filter((p) => p.github).map((p) => [p.name, p.github]));
    const today = todayKST();
    const rows = ordered([
      ...(data.posts || []).map(fromTalk),
      ...(Array.isArray(articles) ? articles : []).filter((a) => a && a.title && a.date && String(a.date) <= today).map((a) => fromArticle(a, github)),
      ...fromActivity(act, team),
    ]);
    boxes.forEach((el) => (el.dataset.lounge === "page" ? renderPage(el, data, rows) : renderHome(el, data, rows)));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
