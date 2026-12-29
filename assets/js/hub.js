(() => {
  "use strict";

  const ORG = "CausalInferenceLab";
  const RIDE_KEY = "cil-hub-ridden";
  const RECENT_KEY = "cil-hub-recent";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const icons = {
    star: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 .8l2.2 4.6 5 .7-3.6 3.5.9 5L8 12.3l-4.5 2.3.9-5L.8 6.1l5-.7z"/></svg>',
    close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M3.5 3.5l9 9m0-9l-9 9"/></svg>'
  };
  const statusLabel = { running: "진행 중", active: "최근 업데이트" };
  const statusText = {
    running: "진행 중: 이번 기수에 운영 중인 프로젝트",
    active: "최근 업데이트: 올해 코드나 내용이 갱신된 레포",
    stable: "완결: 내용이 마무리되어 오류 수정 위주로 관리",
    depot: "운영·보관: 허브 운영과 보관용 레포"
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n).toLocaleString("ko-KR");
  /* the address printed on share cards: the live hub's host (track.js sets hubSite) */
  const siteHost = () => { try { return new URL(window.hubSite).host; } catch (e) { return "causalinferencelab.github.io"; } };
  const $ = (sel, root = document) => root.querySelector(sel);
  const dot = (d) => esc(String(d ?? "").replace(/-/g, "."));
  /* Data files come from pull requests: links must be http(s) or a site path, ids plain tokens,
     counts whole numbers. scripts/check_data.py enforces the same in CI; this is the second line. */
  const URL_KEYS = new Set(["url", "link", "linkedin", "site", "cover", "href", "builderUrl", "poster", "timetableImage"]);
  const safeUrl = (u) => {
    if (typeof u !== "string" || !u) return u;
    try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? u : "#"; } catch (e) { return "#"; }
  };
  const TOKEN = /^[A-Za-z0-9_.-]+$/;
  const tok = (v, fb = "none") => (typeof v === "string" && TOKEN.test(v) ? v : fb);
  const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
  function cleanUrls(node) {
    if (Array.isArray(node)) node.forEach(cleanUrls);
    else if (node && typeof node === "object") Object.keys(node).forEach((k) => { if (URL_KEYS.has(k)) node[k] = safeUrl(node[k]); else cleanUrls(node[k]); });
    return node;
  }
  function cleanData(d) {
    Object.values(d).forEach(cleanUrls);
    d.levels.forEach((l) => { l.id = tok(l.id); });
    d.lines.forEach((l) => { l.id = tok(l.id); });
    d.repos.forEach((r) => { r.level = r.level ? tok(r.level, "") : r.level; r.lines = (r.lines || []).filter((x) => TOKEN.test(x)); r.cohorts = (r.cohorts || []).map(int); if (r.stars != null) r.stars = int(r.stars); });
    d.projects.forEach((p) => { p.cohort = int(p.cohort); p.runners = p.runners == null ? null : int(p.runners); });
    /* an event with a date is upcoming until its day has passed (Korean time); without a date, the file decides */
    const todayKey = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    d.events.forEach((e) => { e.order = int(e.order); e.year = int(e.year); e.participants = e.participants == null ? null : int(e.participants); e.upcoming = e.date ? String(e.date) >= todayKey : !!e.upcoming; });
    d.routes.forEach((r) => { r.id = tok(r.id); });
    (d.leveltest.questions || []).forEach((q) => { q.id = tok(q.id); q.band = tok(q.band); q.answer = int(q.answer); });
    d.stages.items = (d.stages.items || []).map((x) => ({ ...x, id: tok(x.id), year: int(x.year) }));
    d.builders.forEach((b) => { (b.runnerOf || []).forEach((x) => { x.cohort = int(x.cohort); }); });
    return d;
  }
  const track = (name, params) => { if (window.hubTrack) window.hubTrack(name, params); };
  const stamp = (id) => { if (window.hubStamp) window.hubStamp(id); };
  const shareUrl = (path, medium) => (window.hubShareUrl ? window.hubShareUrl(path, medium) : path);

  const state = {
    repos: new Map(), lines: new Map(), lineList: [], levels: [], map: null, routes: [],
    projects: [], events: [], articles: [], builders: [], growth: null, stats: null,
    ridden: new Set(), recent: [], order: new Map(), route: "all"
  };

  function loadRidden() { try { state.ridden = new Set(JSON.parse(localStorage.getItem(RIDE_KEY) || "[]")); } catch (e) { state.ridden = new Set(); } }
  function loadRecent() { try { state.recent = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((x) => x && x.id); } catch (e) { state.recent = []; } }
  function saveRecent() { try { localStorage.setItem(RECENT_KEY, JSON.stringify(state.recent.slice(0, 6))); } catch (e) { /* storage unavailable */ } }
  function saveRidden() { try { localStorage.setItem(RIDE_KEY, JSON.stringify([...state.ridden])); } catch (e) { /* storage unavailable */ } }

  async function getJSON(path) {
    const res = await fetch(path, { cache: "no-cache" });
    if (!res.ok) throw new Error(path + " " + res.status);
    return res.json();
  }

  /* ---------- data ---------- */
  async function load() {
    const names = ["repos", "lines", "levels", "map", "routes", "projects", "events", "articles", "builders", "growth", "stats", "featured", "starts", "daily", "stages", "leveltest"];
    /* the Hanbit banner is optional too: without it the book and the lecture show as usual */
    const hanbit = getJSON("data/hanbit.json").catch(() => null);
    const data = await Promise.all(names.map((n) => getJSON(`data/${n}.json`)));
    state.hanbit = await hanbit;
    /* the activity snapshot is optional: the feed asks GitHub live and falls back to it */
    state.activitySnap = await getJSON("data/activity.json").catch(() => ({ updated: null, items: [] }));
    const d = cleanData(Object.fromEntries(names.map((n, i) => [n, data[i]])));
    d.repos.forEach((r) => {
      const live = d.stats.repos && d.stats.repos[r.repo];
      if (live) { r.stars = int(live.stars); r.pushed = typeof live.pushed === "string" ? live.pushed : null; }
      state.repos.set(r.repo, r);
    });
    state.repos.set(d.map.external.id, { repo: d.map.external.id, kind: "external", status: "external", builders: [], cohorts: [], ...d.map.external });
    (d.map.paid || []).forEach((p) => state.repos.set(p.id, { repo: p.id, kind: "paid", status: "paid", builders: [], cohorts: [], ...p }));
    state.lineList = d.lines;
    d.lines.forEach((l) => state.lines.set(l.id, l));
    Object.assign(state, { levels: d.levels, map: d.map, routes: d.routes, projects: d.projects, events: d.events, articles: d.articles, builders: d.builders, growth: d.growth, stats: d.stats, featured: d.featured, starts: d.starts, daily: d.daily, stages: d.stages, leveltest: d.leveltest });

    const pos = new Map(d.map.stations.map((s) => [s.id, s]));
    d.lines.forEach((l) => {
      const ids = [...state.repos.values()].filter((r) => r.kind !== "paid" && (r.lines || []).includes(l.id) && pos.has(r.repo)).map((r) => r.repo);
      ids.sort((a, b) => pos.get(a).x - pos.get(b).x || pos.get(a).y - pos.get(b).y);
      state.order.set(l.id, ids);
    });
  }

  /* ---------- helpers ---------- */
  const primaryLine = (r) => (r && r.lines && r.lines[0]) || "none";
  const repoUrl = (r) => `https://github.com/${ORG}/${r.repo}`;
  const builderInfo = (name) => state.builders.find((b) => b.name === name) || { name };
  const currentCohort = () => Math.max(...state.projects.map((p) => p.cohort));
  const totalStars = () => [...state.repos.values()].filter((r) => !r.kind).reduce((s, r) => s + (r.stars || 0), 0);

  function avatarHTML(name, size = "") {
    const b = builderInfo(name);
    const initial = esc((name || "?").slice(0, 1));
    const img = b.github ? `<img src="https://github.com/${esc(b.github)}.png?size=128" alt="" loading="lazy" data-fallback="${initial}">` : "";
    return `<span class="avatar${size ? " " + size : ""}" aria-hidden="true">${initial}${img}</span>`;
  }
  function wireAvatars(root) {
    root.querySelectorAll("img[data-fallback]").forEach((img) => img.addEventListener("error", () => img.remove(), { once: true }));
  }
  function nameLink(name) {
    const b = builderInfo(name);
    return b.linkedin ? `<a href="${esc(b.linkedin)}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name);
  }

  /* ---------- Builder medals ----------
     One medal for how many cohorts someone has led, plus two special ones. The same rules
     live in scripts/build_builders.py so the hub, Builder pages and share images agree. */
  const TIERS = [
    { id: "honor", min: 5, name: "명예 Builder", rule: "5개 기수 이상", c: ["#9C95E8", "#33378C"], ink: "#FFFFFF" },
    { id: "gold", min: 3, name: "베테랑 Builder", rule: "3개 기수 이상", c: ["#F8D978", "#B98318"], ink: "#3A2700" },
    { id: "silver", min: 2, name: "다시 온 Builder", rule: "2개 기수", c: ["#E6EBF1", "#8995A6"], ink: "#1B2230" },
    { id: "bronze", min: 1, name: "Builder", rule: "첫 기수", c: ["#E3A36A", "#8E5226"], ink: "#FFFFFF" }
  ];
  const SPECIALS = [
    { id: "mentor", name: "멘토", rule: "러너 20명 이상과 함께", c: ["#63D2B1", "#1B7A61"], ink: "#FFFFFF", has: (p) => p.runners >= 20 },
    { id: "rise", name: "러너에서 Builder로", rule: "러너로 참여한 뒤 Builder가 됨", c: ["#FFAE8C", "#C04F33"], ink: "#FFFFFF", has: (p) => p.runnerOf.some((x) => x.cohort < p.first) }
  ];
  const tierOf = (p) => TIERS.find((t) => p.cohorts.length >= t.min);
  const specialsOf = (p) => SPECIALS.filter((m) => m.has(p));
  let medalUid = 0;
  function medalSVG(m, size, n) {
    const id = `mg${++medalUid}`, h = Math.round(size * (m.min ? 84 / 64 : 1));
    const grad = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${m.c[0]}"/><stop offset="1" stop-color="${m.c[1]}"/></linearGradient></defs>`;
    if (m.min) {
      return `<svg class="medal" viewBox="0 0 64 84" width="${size}" height="${h}" aria-hidden="true" focusable="false">${grad}
        <path d="M15 0h15l8 32H23z" fill="#2A2E7A"/><path d="M49 0H34l-8 32h15z" fill="#A9A4F5"/>
        <circle cx="32" cy="56" r="26" fill="url(#${id})"/><circle cx="32" cy="56" r="20.5" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/>
        <ellipse cx="23" cy="44" rx="9" ry="5" fill="#fff" fill-opacity=".28" transform="rotate(-30 23 44)"/>
        <text x="32" y="61" text-anchor="middle" font-size="18" font-weight="800" fill="${m.ink}">${n}</text>
        <text x="32" y="71" text-anchor="middle" font-size="7.5" font-weight="700" fill="${m.ink}" fill-opacity=".85">기수</text></svg>`;
    }
    const glyph = m.id === "mentor"
      ? `<text x="26" y="31" text-anchor="middle" font-size="13" font-weight="800" fill="${m.ink}">20+</text>`
      : `<path d="M26 14l9 10h-6v13h-6V24h-6z" fill="${m.ink}"/>`;
    return `<svg class="medal" viewBox="0 0 52 52" width="${size}" height="${size}" aria-hidden="true" focusable="false">${grad}
      <circle cx="26" cy="26" r="24" fill="url(#${id})"/><circle cx="26" cy="26" r="19" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/>${glyph}</svg>`;
  }
  const tierMedal = (p, size) => medalSVG(tierOf(p), size, p.cohorts.length);

  /* ---------- growth ---------- */
  function growthSeries() {
    const runners = (state.growth.uniqueRunners || []).map((x) => ({ x: `${x.cohort}기`, y: x.cumulative, add: x.new }));

    const byCohort = new Map();
    state.projects.forEach((p) => byCohort.set(p.cohort, (byCohort.get(p.cohort) || 0) + 1));
    let acc = 0;
    const projects = [...byCohort.keys()].sort((a, b) => a - b).map((c) => { acc += byCohort.get(c); return { x: `${c}기`, y: acc, add: byCohort.get(c) }; });

    const stars = (state.stats.starsByMonth || []).map((m) => ({ x: dot(m.month), y: m.cumulative }));

    let ppl = 0;
    const events = state.events.filter((e) => e.participants).sort((a, b) => a.order - b.order)
      .map((e) => { ppl += e.participants; return { x: `${e.order}회`, y: ppl, add: e.participants }; });
    const next = state.events.find((e) => e.upcoming);
    const lastEv = [...state.events].filter((e) => !e.upcoming).sort((a, b) => b.order - a.order)[0];
    const evNote = next ? `다음: ${next.date ? `${dot(next.date.slice(5))} ` : ""}${String(next.name).split(" - ")[0]}` : lastEv && !lastEv.participants ? `${lastEv.order}회 집계 중` : "";

    const lastR = runners[runners.length - 1], lastP = projects[projects.length - 1];
    return [
      { key: "runners", label: "함께한 러너", unit: "명", value: lastR ? lastR.y : 0, series: runners, delta: lastR ? `${lastR.x}에 새로 ${lastR.add}명` : "", tip: (p) => `${p.x}까지 ${fmt(p.y)}명` },
      { key: "projects", label: "프로젝트", unit: "개", value: lastP ? lastP.y : 0, series: projects, delta: lastP ? `${lastP.x} +${lastP.add}개` : "", tip: (p) => `${p.x}까지 ${fmt(p.y)}개` },
      { key: "stars", label: "GitHub 스타", unit: "", value: totalStars(), series: stars, delta: `레포 ${[...state.repos.values()].filter((r) => !r.kind).length}개 합계`, plain: true, empty: "월별 추이는 매주 자동으로 쌓입니다.", tip: (p) => `${p.x} ${fmt(p.y)}` },
      { key: "events", label: "행사 참가자", unit: "명", value: ppl, series: events, delta: evNote, plain: true, tip: (p) => `${p.x}까지 ${fmt(p.y)}명` }
    ];
  }

  function sparkSVG(series, w, h) {
    const pad = 6, n = series.length;
    const max = Math.max(...series.map((p) => p.y)) || 1;
    const X = (i) => pad + (n === 1 ? (w - 2 * pad) / 2 : (i * (w - 2 * pad)) / (n - 1));
    const Y = (v) => h - pad - (v / max) * (h - 2 * pad);
    const pts = series.map((p, i) => [X(i), Y(p.y)]);
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const area = `${line} L${pts[n - 1][0].toFixed(1)} ${h - pad} L${pts[0][0].toFixed(1)} ${h - pad} Z`;
    const last = pts[n - 1];
    const dots = pts.slice(0, -1).map((q) => `<circle class="pt" cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="2.5"/>`).join("");
    return { pts, html: `<line class="base" x1="${pad}" x2="${w - pad}" y1="${h - pad}" y2="${h - pad}"/><path class="area" d="${area}"/><path class="ln" d="${line}"/>${dots}<line class="guide" x1="0" x2="0" y1="${pad}" y2="${h - pad}" visibility="hidden"/><circle class="end" cx="${last[0]}" cy="${last[1]}" r="4.5"/><circle class="hov" r="4.5" visibility="hidden"/>` };
  }

  function drawSpark(tile, t) {
    const box = tile.querySelector(".spark");
    if (!box) return;
    const svgEl = box.querySelector("svg");
    svgEl.removeAttribute("viewBox");
    const w = Math.max(120, box.clientWidth), h = Math.max(48, Math.round(svgEl.getBoundingClientRect().height) || 64);
    svgEl.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const { pts, html } = sparkSVG(t.series, w, h);
    svgEl.innerHTML = html;
    /* one label per cohort under its point; when they would collide, keep every k-th counted back from the latest */
    const axis = box.querySelector(".spark-axis");
    if (axis) {
      const n = pts.length;
      axis.innerHTML = t.series.map((p, i) => `<span class="tk${i === n - 1 ? " last" : ""}" style="left:${((pts[i][0] / w) * 100).toFixed(2)}%">${esc(p.x)}</span>`).join("");
      const ticks = [...axis.children];
      const labelW = Math.max(...ticks.map((el) => el.getBoundingClientRect().width)) + 3;
      const gapPx = n > 1 ? ((pts[n - 1][0] - pts[0][0]) / (n - 1)) * (box.clientWidth / w) : w;
      const k = gapPx > 0 ? Math.max(1, Math.ceil(labelW / gapPx)) : 1;
      ticks.forEach((el, i) => { if ((n - 1 - i) % k) el.hidden = true; });
    }
    const tip = box.querySelector(".spark-tip");
    const guide = svgEl.querySelector(".guide"), hov = svgEl.querySelector(".hov");
    const show = (i) => {
      const [x, y] = pts[i];
      guide.setAttribute("x1", x); guide.setAttribute("x2", x); guide.setAttribute("visibility", "visible");
      hov.setAttribute("cx", x); hov.setAttribute("cy", y); hov.setAttribute("visibility", "visible");
      tip.hidden = false; tip.textContent = t.tip(t.series[i]);
      tip.style.left = `${Math.min(Math.max(x, 40), w - 40)}px`;
      tip.style.top = `${y + 4}px`;
    };
    const hide = () => { guide.setAttribute("visibility", "hidden"); hov.setAttribute("visibility", "hidden"); tip.hidden = true; };
    svgEl.onpointermove = (e) => {
      const r = svgEl.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * w;
      let best = 0;
      pts.forEach((p, i) => { if (Math.abs(p[0] - x) < Math.abs(pts[best][0] - x)) best = i; });
      show(best);
    };
    svgEl.onpointerleave = hide;
    box.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      box._i = Math.min(pts.length - 1, Math.max(0, (box._i ?? pts.length - 1) + (e.key === "ArrowRight" ? 1 : -1)));
      show(box._i);
    };
    box.onblur = hide;
  }

  function countUp(el, to, unit) {
    const render = (v) => { el.innerHTML = `${fmt(Math.round(v))}${unit ? `<small>${unit}</small>` : ""}`; };
    if (reduceMotion) { render(to); return; }
    const t0 = performance.now(), dur = 900;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      render(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function topStarsHTML() {
    const top = [...state.repos.values()].filter((r) => !r.kind).sort((a, b) => (b.stars || 0) - (a.stars || 0)).slice(0, 3);
    const max = (top[0] && top[0].stars) || 1;
    return `<ul class="mini-bars" aria-label="스타가 많은 레포">${top.map((r) => `<li><span class="nm">${esc(r.title)}</span><span class="v">${fmt(r.stars || 0)}</span><span class="tr" aria-hidden="true"><i style="width:${Math.round(((r.stars || 0) / max) * 100)}%"></i></span></li>`).join("")}</ul>`;
  }

  let growthTiles = [];
  /* the team's numbers, said once, next to the people who made them */
  function renderContribStats() {
    const el = $("#contrib-stats");
    if (!el || !growthTiles.length) return;
    const v = Object.fromEntries(growthTiles.map((t) => [t.key, t]));
    const part = (t, label) => (t ? `<span><b>${fmt(t.value)}</b>${label}</span>` : "");
    el.innerHTML = [part(v.runners, "명이 러너로 참여"), part(v.projects, "개 프로젝트"), part(v.stars, " GitHub 스타"), part(v.events, "명 행사 참가")].join("");
  }
  function renderGrowth(animate = true) {
    if (!$("#growth")) return;
    growthTiles = growthSeries();
    const box = $("#growth");
    renderContribStats();
    if (!box) return;
    box.innerHTML = growthTiles.map((t) => {
      const has = t.series.length > 1;
      const first = has ? t.series[0] : null, last = has ? t.series[t.series.length - 1] : null;
      const summary = has ? `${t.label}: ${first.x} ${fmt(first.y)}에서 ${last.x} ${fmt(last.y)}로 늘었습니다` : `${t.label}: ${fmt(t.value)}`;
      return `<li class="tile" data-key="${t.key}">
        <span class="tile-label">${t.label}</span>
        <span class="tile-value" data-to="${t.value}" data-unit="${t.unit}">${fmt(t.value)}${t.unit ? `<small>${t.unit}</small>` : ""}</span>
        ${t.delta ? `<span class="tile-delta${t.plain ? " plain" : ""}">${esc(t.delta)}</span>` : ""}
        ${has ? `<div class="spark" tabindex="0" aria-label="${esc(summary)}. 좌우 화살표로 값을 볼 수 있습니다."><svg role="img" aria-label="${esc(summary)}" preserveAspectRatio="none"></svg><span class="spark-tip" hidden></span><div class="spark-axis" aria-hidden="true"><span>${esc(first.x)}</span><span>${esc(last.x)}</span></div></div>`
          : t.key === "stars" ? topStarsHTML() : `<p class="spark-empty">${esc(t.empty || "")}</p>`}
      </li>`;
    }).join("");
    const ev = box.querySelector('.tile[data-key="events"]');
    if (ev) ev.insertAdjacentHTML("beforeend", `<a class="tile-link" href="about.html#events" aria-label="행사 보기"></a>`);
    box.querySelectorAll(".tile").forEach((el, i) => {
      const t = growthTiles[i];
      if (t.series.length > 1) drawSpark(el, t);
      if (animate) { const v = el.querySelector(".tile-value"); countUp(v, t.value, t.unit); }
    });
  }

  /* ---------- curriculum: one ladder, Level 0 to 4, each level in study order ---------- */
  function levelItems(levelId) {
    const repos = [...state.repos.values()].filter((r) => !r.kind && r.level === levelId && (r.lines || []).length)
      .sort((a, b) => (b.stars || 0) - (a.stars || 0));
    if (levelId === "L2") repos.push(...[...state.repos.values()].filter((r) => r.kind === "paid"));
    if (levelId === "L4") { const ext = state.repos.get(state.map.external.id); if (ext) repos.push(ext); }
    return repos;
  }

  const pad2 = (n) => String(n).padStart(2, "0");
  /* levels read as "Level 0".."Level 4"; the ids stay L0..L4 in data and links */
  const LV = (id) => (id ? `Level ${String(id).replace(/^L/, "")}` : "");
  /* GitHub stars of a team repository (data/stats.json, refreshed on every deploy and once a day) */
  const starHTML = (r) => (r && !r.kind && r.stars ? `<span class="gh-n" aria-label="GitHub 별 ${fmt(r.stars)}개">${icons.star}${fmt(r.stars)}</span>` : "");
  const DAY = 864e5;
  const ageDays = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / DAY)) : null);
  function ago(iso) {
    const d = ageDays(iso);
    if (d == null) return "";
    if (d < 1) return "오늘";
    if (d < 7) return `${d}일 전`;
    if (d < 31) return `${Math.floor(d / 7)}주 전`;
    if (d < 365) return `${Math.floor(d / 30)}개월 전`;
    return `${Math.floor(d / 365)}년 전`;
  }
  const learnables = () => [...state.repos.values()].filter((r) => !r.kind && (r.lines || []).length && r.status !== "depot");
  const currentRoute = () => state.routes.find((r) => r.id === state.route);

  /* a level's study order from levels.json, each step resolved to its repo */
  const stepsOf = (lv) => (lv.steps || []).map((s) => ({ ...s, r: state.repos.get(s.repo) })).filter((s) => s.r);
  /* what counts toward a level. Learning levels (0–2): their topics, in order; a topic counts once the reader
     has opened one of its materials. Build levels (3–4): things to do outside the hub, kept as passport stamps. */
  function questsOf(levelId) {
    const lv = levelOf(levelId);
    if (!lv) return [];
    if ((lv.quests || []).length) {
      return lv.quests.map((id) => passport().stamps.find((x) => x.id === id)).filter(Boolean).map((st) => ({ action: true, repo: st.id, title: st.name, stamp: st }));
    }
    return (lv.topics || []).map(topicById).filter(Boolean).map((tp) => ({ topic: true, repo: tp.id, title: tp.name, t: tp }));
  }

  /* the visitor's level from the level test; kept in this browser, and in memory when storage is off */
  const LEVEL_KEY = "cil-hub-level";
  function myLevel() {
    if (state.myLevel) return state.myLevel;
    try { const v = JSON.parse(localStorage.getItem(LEVEL_KEY) || "null"); if (v && levelOf(v.level)) state.myLevel = v; } catch (e) { /* storage unavailable */ }
    return state.myLevel || null;
  }
  function saveLevel(v) {
    state.myLevel = v;
    try { localStorage.setItem(LEVEL_KEY, JSON.stringify(v)); } catch (e) { /* storage unavailable */ }
  }
  /* where to go next: the tested level until it is cleared, otherwise the first level not cleared */
  const hereStage = () => {
    const mine = myLevel();
    if (mine && !levelDone(mine.level)) return mine.level;
    return (state.levels.find((lv) => !levelDone(lv.id)) || state.levels[state.levels.length - 1]).id;
  };
  function renderHud() {
    const box = $("#quest-hud");
    if (!box) return;
    const p = passport(), total = p.stamps.length;
    const stages = state.levels.filter((lv) => levelDone(lv.id)).length;
    box.innerHTML = `<button type="button" class="qh" data-passport="roadmap"><span class="qh-k">내 여권</span>
      <span class="qh-n">스탬프 <b>${p.count()}</b> / ${total}</span><span class="qh-n">클리어 <b>${stages}</b> / ${state.levels.length}</span><span aria-hidden="true">›</span></button>`;
  }

  /* one material in a level: number, what it is, and a way to mark it done */
  function stepRow(r, k, note) {
    const done = state.ridden.has(r.repo), quest = isMaterialQuest(r);
    const sub = note || (r.kind === "paid" ? `${r.type || ""} · 유료` : r.format);
    const live = r.status === "running" ? `<span class="ls-live">진행 중</span>` : "";
    return `<li class="ls${done ? " done" : ""}" data-id="${esc(r.repo)}" data-line="${primaryLine(r)}">
      ${k ? `<span class="ls-n" aria-hidden="true">${done ? "✓" : k}</span>` : `<span class="ls-dot" aria-hidden="true"></span>`}
      <button type="button" class="ls-t" data-open="${esc(r.repo)}"><b>${esc(r.title)}${live}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</button>
      ${starHTML(r)}
      ${quest ? `<button type="button" class="ls-ck" data-clear="${esc(r.repo)}" aria-pressed="${done}" aria-label="${esc(r.title)}: ${done ? "클리어함, 누르면 취소" : "클리어 표시"}">${done ? "클리어" : "했어요"}</button>` : ""}
    </li>`;
  }
  /* a build-level quest: something done outside the hub, ticked here, kept as a passport stamp */
  function questRow(q, k) {
    const st = q.stamp, done = questDone(q);
    return `<li class="ls act${done ? " done" : ""}" data-id="quest-${esc(st.id)}">
      <span class="ls-n" aria-hidden="true">${done ? "✓" : k}</span>
      <span class="ls-t"><b>${esc(st.name)}</b><span>${esc(st.how)}</span></span>
      <span class="ls-acts">${st.go ? `<a class="ls-go" href="${esc(st.go)}" target="_blank" rel="noopener" data-event="passport_go" data-event-params='${esc(JSON.stringify({ stamp: st.id, source: "roadmap" }))}'>${esc(st.goLabel || "하러 가기")}<span aria-hidden="true"> ↗</span></a>` : ""}<button type="button" class="ls-ck" data-quest-claim="${esc(st.id)}" aria-pressed="${done}"${done ? " disabled" : ""}>${done ? "클리어" : "했어요"}</button></span>
    </li>`;
  }
  const lvIndex = (id) => state.levels.findIndex((l) => l.id === id);
  /* the level on screen: the one picked, else the tested level, else Level 0 */
  const shownLevel = () => (levelOf(state.level) ? state.level : (myLevel() || {}).level || "L0");
  /* where a level sits for the visitor: cleared, their tested level, passed by the test, or not yet */
  function levelStatus(lv) {
    const mine = myLevel(), mi = mine ? lvIndex(mine.level) : -1, i = lvIndex(lv.id);
    if (levelDone(lv.id)) return "cleared";
    if (mine && i === mi) return "mine";
    if (mine && i < mi) return "past";
    return "";
  }
  /* one square per topic (per thing to do on build levels), filled once it has been started */
  const squaresHTML = (lv) => `<span class="sy-sq" aria-hidden="true">${questsOf(lv.id).map((q) => `<i data-sq="${esc(q.repo)}"${questDone(q) ? ' class="on"' : ""} title="${esc(q.title)}"></i>`).join("")}</span>`;
  const countOf = (lv) => { const q = questsOf(lv.id); return { done: q.filter(questDone).length, n: q.length }; };
  const countLabel = (lv) => { const c = countOf(lv); return `${(lv.quests || []).length ? "할 일" : "주제"} ${c.n}개 중 ${c.done}개 ${(lv.quests || []).length ? "완료" : "시작"}`; };
  /* the library topics a level covers, in order, each with the one or two materials to start from
     (data/levels.json topics + data/topics.json). A material's level follows the library: web book chapters
     1–16 are Level 1 and the rest Level 2; other materials take their repository's level. */
  const KIND_NAME = { video: "영상", read: "글", code: "코드", slides: "발표", case: "사례", post: "연재" };
  const KIND_RANK = { video: 0, read: 1, code: 2, slides: 3, case: 4, post: 5 };
  function itemLevel(x) {
    if (x.repo === "Causal-Inference-with-Python") { const m = /\/(\d+)-[^/]*\.html$/.exec(x.url || ""); return m && Number(m[1]) < 17 ? "L1" : "L2"; }
    const r = state.repos.get(x.repo);
    return r && r.level ? r.level : null;
  }
  function startWith(t, levelId) {
    const want = lvIndex(levelId);
    const dist = (x) => { const k = lvIndex(itemLevel(x)); return k < 0 ? 9 : Math.abs(k - want); };
    return [...(t.items || [])].filter((x) => x.kind !== "post")
      .sort((a, b) => dist(a) - dist(b) || (KIND_RANK[a.kind] ?? 9) - (KIND_RANK[b.kind] ?? 9)).slice(0, 2);
  }
  /* a material counts as opened when it was clicked from the hub or the library, or, for a web book chapter,
     when the web book (same origin) marked it read */
  const BOOK_SLUG = /\/Causal-Inference-with-Python\/([A-Za-z0-9-]+)\.html$/;
  function openedCheck() {
    const opened = window.hubOpened ? window.hubOpened() : new Set();
    let read = {};
    try { const r = JSON.parse(localStorage.getItem("cil-book-read") || "{}"); read = r && typeof r === "object" ? r : {}; } catch (e) { read = {}; }
    return (x) => opened.has(x.url) || (x.repo === "Causal-Inference-with-Python" && !!read[(BOOK_SLUG.exec(x.url || "") || [])[1]]);
  }
  /* the check is read once per redraw; refreshProgress() drops it when the reader opens something */
  let doneCheck = null;
  const isOpened = (x) => (doneCheck || (doneCheck = openedCheck()))(x);
  const topicById = (id) => ((state.topicData && state.topicData.topics) || []).find((tp) => tp.id === id);
  const topicStarted = (id) => { const tp = topicById(id); return !!tp && (tp.items || []).some(isOpened); };
  /* progress is painted in place (rows, squares, counts, the next-topic button), so returning to the page or
     opening a material never redraws the list under the reader */
  function paintTopicProgress() {
    const all = (state.topicData && state.topicData.topics) || [];
    const done = isOpened;
    document.querySelectorAll("#shelf .sy-lv").forEach((box) => {
      const lv = levelOf(box.dataset.row);
      if (!lv) return;
      let started = 0;
      box.querySelectorAll(".lt[data-topic]").forEach((li) => {
        const t = all.find((x) => x.id === li.dataset.topic);
        const items = (t && t.items) || [];
        const n = items.length, d = items.filter(done).length;
        if (d) started += 1;
        li.classList.toggle("on", d > 0);
        li.classList.toggle("full", n > 0 && d === n);
        li.classList.remove("next");
        const p = li.querySelector(".lt-p");
        if (p) {
          p.hidden = !d;
          p.setAttribute("aria-label", `자료 ${n}개 중 ${d}개 열어봄`);
          p.querySelector("b").textContent = `${d}/${n}`;
          p.querySelector("i").style.width = `${n ? Math.round((d / n) * 100) : 0}%`;
        }
      });
      const s = box.querySelector(".lt-started");
      if (s) { s.hidden = !started; s.textContent = ` · ${started}개 시작함`; }
      questsOf(lv.id).forEach((q) => { const sq = box.querySelector(`[data-sq="${CSS.escape(q.repo)}"]`); if (sq) sq.classList.toggle("on", questDone(q)); });
      const c = countOf(lv), cn = box.querySelector(".sy-n"), cl = box.querySelector(".sy-c");
      if (cn) cn.textContent = `${c.done}/${c.n}`;
      if (cl) cl.textContent = countLabel(lv);
      const nb = box.querySelector(".sy-next-box");
      if (nb) nb.innerHTML = nextHTML(lv);
      const nx = nextTopic(lv);
      const row = nx && box.querySelector(`.lt[data-topic="${CSS.escape(nx.t.id)}"]`);
      if (row) row.classList.add("next");
    });
  }
  /* the first topic of a level not started yet, and the material to open first */
  function nextTopic(lv) {
    if ((lv.quests || []).length) return null;
    const q = questsOf(lv.id).filter((x) => x.topic);
    const t = q.find((x) => !questDone(x));
    const x = t && startWith(t.t, lv.id)[0];
    return x ? { t: t.t, x, k: q.indexOf(t) + 1 } : null;
  }
  const outLink = (url) => /^https?:/.test(url) && !/^https:\/\/causalinferencelab\.github\.io\//.test(url);
  function nextHTML(lv) {
    const n = nextTopic(lv);
    if (!n) {
      const nx = state.levels[lvIndex(lv.id) + 1];
      return nx ? `<p class="sy-next done"><span class="sy-next-k">이 레벨의 주제를 모두 시작했습니다</span><button type="button" class="sy-go" data-goto-level="${nx.id}" data-step-nav="next">${LV(nx.id)} ${esc(nx.tier || nx.name)} 열기</button></p>` : "";
    }
    return `<p class="sy-next"><span class="sy-next-k">다음 주제 · ${n.k}. ${esc(n.t.name)}</span>
      <a class="sy-go" href="${esc(n.x.url)}" data-opened${outLink(n.x.url) ? ' target="_blank" rel="noopener"' : ""} data-event="continue_click" data-event-params='${esc(JSON.stringify({ level: lv.id, topic: n.t.id, target: "next" }))}'><i>${esc(KIND_NAME[n.x.kind] || "자료")}</i>${esc(n.x.title)}</a></p>`;
  }
  /* a level's topics in study order, each with the one or two materials to start from */
  function topicRows(lv) {
    const ts = (lv.topics || []).map(topicById).filter(Boolean);
    if (!ts.length) return "";
    const ev = (topic, target) => `data-event="level_topic" data-event-params='${esc(JSON.stringify({ level: lv.id, topic, target }))}'`;
    const row = (t, k) => `<li class="lt" data-shelf="${esc(t.shelf)}" data-topic="${esc(t.id)}">
        <span class="lt-n" aria-hidden="true">${k}</span>
        <div class="lt-b"><span class="lt-h"><a class="lt-t" href="library.html#${esc(t.id)}" ${ev(t.id, "library")}>${esc(t.name)}</a><span class="lt-up">다음</span>
          <span class="lt-p" hidden><span class="lt-bar" aria-hidden="true"><i></i></span><b></b></span></span>
          <span class="lt-go">${startWith(t, lv.id).map((x) => `<a href="${esc(x.url)}" data-opened${outLink(x.url) ? ' target="_blank" rel="noopener"' : ""} ${ev(t.id, "material")}><i>${esc(KIND_NAME[x.kind] || "자료")}</i>${esc(x.title)}</a>`).join("")}
          <a class="lt-all" href="library.html#${esc(t.id)}" ${ev(t.id, "library_all")}>자료 ${(t.items || []).length}개</a></span></div>
      </li>`;
    const build = (lv.quests || []).length > 0;
    return `<p class="lr-k">${build ? "관련 주제" : "배우는 주제"} <span>${ts.length}개${build ? "" : ", 순서대로"}<span class="lt-started" hidden></span></span></p>
      <ol class="lt-list">${ts.map((t, k) => row(t, k + 1)).join("")}</ol>`;
  }

  /* one level opened: what to open next, the topics in order, then who it is for and what is behind it */
  function levelBody(lv) {
    const steps = stepsOf(lv), quests = questsOf(lv.id), done = quests.filter(questDone).length, cleared = levelDone(lv.id);
    const inSteps = new Set(steps.map((s) => s.repo));
    const items = levelItems(lv.id);
    const extra = items.filter((r) => !inSteps.has(r.repo) && r.kind !== "paid");
    const books = items.filter((r) => r.kind === "paid");
    const build = (lv.quests || []).length > 0;
    const topics = topicRows(lv);
    const crew = [...new Set(items.flatMap((r) => r.builders || []))];
    const repos = [...steps.map((s) => [s.r, s.note]), ...extra.map((r) => [r, r.format || ""])];
    const main = build
      ? `<p class="lp-note build">Level 3·4는 따라 보는 코스가 아니라 직접 만드는 단계입니다. 아래를 하나씩 해 보고, 다음 기수에 러너로 참여하거나 Builder로 프로젝트를 열어 보세요. <a href="#join" data-helper-ask="Builder가 되려면요?" data-event="click_join" data-event-params='{"target":"pseudo","source":"build_level"}'>참여 방법 보기</a></p>
         <p class="lr-k">직접 해 보기 <span aria-label="${quests.length}개 중 ${done}개 완료">${done} / ${quests.length}</span></p><ol class="ls-list">${quests.map((q, k) => questRow(q, k + 1)).join("")}</ol>${topics}`
      : topics ? `<div class="sy-next-box"></div>${topics}`
      : `<p class="lr-k">이 순서로</p><ol class="ls-list">${steps.map((s, k) => stepRow(s.r, k + 1, s.note)).join("")}</ol>`;
    const inTopics = new Set(quests.flatMap((q) => (q.t ? q.t.items || [] : []).map((x) => x.url)));
    const extras = (lv.more || []).filter((m) => !inTopics.has(m.href));
    const foot = [
      lv.for ? `<p class="sy-f"><b>이런 분께</b><span>${esc(lv.for)}</span></p>` : "",
      lv.outcome ? `<p class="sy-f"><b>끝나면</b><span>${esc(lv.outcome)}</span></p>` : "",
      extras.length ? `<p class="sy-f"><b>직접 해 보기</b><span class="sy-links">${extras.map((m) => `<a href="${esc(m.href)}"${/^https?:/.test(m.href) ? ' target="_blank" rel="noopener"' : ""} data-event="click_level_extra" data-event-params='${esc(JSON.stringify({ level: lv.id, target: m.title }))}'>${esc(m.title)}</a>`).join("")}</span></p>` : "",
      books.length ? `<p class="sy-f"><b>함께 보는 교재</b><span class="sy-links">${books.map((b) => `<button type="button" data-open="${esc(b.repo)}" data-id="${esc(b.repo)}">${esc(b.mapLabel || b.title)}</button>`).join("")}</span></p>` : "",
      repos.length ? `<div class="sy-f"><b>${build ? "함께 만드는 레포" : "자료를 만든 레포"}</b><ul class="lr-repos">${repos.map(([r, note]) => `<li data-id="${esc(r.repo)}" data-line="${primaryLine(r)}"><button type="button" data-open="${esc(r.repo)}" title="${esc(note)}"><i aria-hidden="true"></i>${esc(r.title)}${r.status === "running" ? `<span class="ls-live">진행 중</span>` : ""}${starHTML(r)}</button></li>`).join("")}</ul></div>` : "",
      crew.length ? `<p class="sy-f lr-crew"><b>만든 Builder</b>${crew.slice(0, 6).map((n) => `<span class="lr-who">${avatarHTML(n, "sm")}<span>${esc(n)}</span></span>`).join("")}${crew.length > 6 ? `<i>외 ${crew.length - 6}명</i>` : ""}</p>` : ""
    ].join("");
    const goal = cleared ? `<div class="lr-clear"><b>클리어</b><span>여권에 스탬프가 찍혔습니다.</span><button type="button" class="btn sm" data-card="${lv.id}">완주 카드 만들기</button></div>` : "";
    return `<div class="sy-body">${goal}${main}<div class="sy-foot">${foot}</div></div>`;
  }

  /* one level as a row of the syllabus: number, name, question, progress squares; the body opens below it */
  function levelBlock(lv, i, open) {
    const st = levelStatus(lv), build = (lv.quests || []).length > 0, c = countOf(lv);
    const prev = state.levels[i - 1];
    const layer = i === 0 ? `<p class="sy-layer">배우기<span>Level 0–2 · 무료 자료로 끝까지</span></p>`
      : lv.layer === "build" && prev && prev.layer !== "build" ? `<p class="sy-layer">만들기<span>Level 3–4 · 직접 기여하기</span></p>` : "";
    const tag = st === "mine" ? `<span class="lr-mine">내 레벨</span>` : st === "past" ? `<span class="sy-tag">통과</span>` : st === "cleared" ? `<span class="sy-tag on">클리어</span>` : "";
    return `${layer}<details class="sy-lv${st ? ` ${st}` : ""}${build ? " build" : ""}" id="lv-${lv.id}" data-row="${lv.id}"${open ? " open" : ""}>
      <summary>
        <span class="sy-num" aria-hidden="true">${st === "cleared" ? "★" : i}</span>
        <span class="sy-h"><span class="sy-tt"><span class="lr-lv">${LV(lv.id)}</span><b>${esc(lv.tier || lv.name)}</b>${tag}</span><span class="sy-q">${esc(lv.question)}</span></span>
        <span class="sy-p">${squaresHTML(lv)}<span class="sy-n" aria-hidden="true">${c.done}/${c.n}</span><span class="sr sy-c">${esc(countLabel(lv))}</span></span>
        <span class="sy-chev" aria-hidden="true"></span>
      </summary>
      ${levelBody(lv)}
    </details>`;
  }
  function renderShelf() {
    const shelf = $("#shelf");
    if (!shelf) return;
    const id = shownLevel();
    state.level = id;
    if (!state.openLv) state.openLv = new Set([id]);
    shelf.innerHTML = `<div class="sy">${state.levels.map((lv, i) => levelBlock(lv, i, state.openLv.has(lv.id))).join("")}</div>
      <p class="sy-map">레벨 대신 주제별로 이어서 보고 싶다면 <button type="button" class="link-btn" data-tab-go="tab-map">주제별 노선도로 보기</button></p>`;
    wireAvatars(shelf);
    paintTopicProgress();
    renderHud(); renderTestCard();

    const repos = [...state.repos.values()].filter((r) => !r.kind && r.status !== "depot");
    const depot = [...state.repos.values()].filter((r) => r.status === "depot");
    $("#n-course").textContent = repos.length; $("#n-course").title = `레포 ${repos.length}개`;
    $("#shelf-foot").innerHTML = `주제 이름을 누르면 자료실에서 그 주제의 자료를 모두 볼 수 있습니다. 진단 결과와 진도는 이 브라우저에만 남습니다. 운영·보관 레포: ${depot.map((r) => `<a href="${esc(repoUrl(r))}" target="_blank" rel="noopener">${esc(r.title)}</a>`).join(", ")}`;
  }
  /* which levels are open is remembered while the page is open, and a click on a level row is counted */
  function wireSyllabus() {
    const shelf = $("#shelf");
    if (!shelf) return;
    shelf.addEventListener("toggle", (e) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.classList.contains("sy-lv")) return;
      if (!state.openLv) state.openLv = new Set();
      if (d.open) { state.openLv.add(d.dataset.row); state.level = d.dataset.row; } else state.openLv.delete(d.dataset.row);
    }, true);
    shelf.addEventListener("click", (e) => {
      const sm = e.target.closest(".sy-lv > summary");
      if (sm) track("select_level", { level: sm.parentElement.dataset.row, source: sm.parentElement.open ? "syllabus_close" : "syllabus" });
    });
  }
  /* each section arrives once as it comes into view: its station dot, then the heading, then the content */
  function revealSections() {
    if (reduceMotion || !("IntersectionObserver" in window)) return;
    const secs = [...document.querySelectorAll("main > section.band")].filter((s) => s.getBoundingClientRect().top > innerHeight * 0.9);
    secs.forEach((s) => s.classList.add("rv"));
    const io = new IntersectionObserver((ens) => ens.forEach((en) => {
      if (!en.isIntersecting) return;
      en.target.classList.add("rv-in"); io.unobserve(en.target);
    }), { threshold: 0, rootMargin: "0px 0px 35% 0px" });
    secs.forEach((s) => io.observe(s));
    /* a fast fling or the scrollbar can pass a section between two observer ticks: show everything above the fold line too */
    const catchUp = () => { const line = innerHeight * 1.35; secs.forEach((s) => { if (!s.classList.contains("rv-in") && s.getBoundingClientRect().top < line) { s.classList.add("rv-in"); io.unobserve(s); } }); if (secs.every((s) => s.classList.contains("rv-in"))) window.removeEventListener("scroll", catchUp); };
    window.addEventListener("scroll", catchUp, { passive: true });
    /* a jump straight to a section (nav, hash) shows it at once */
    /* only plain #id hashes name a section; #station=<repo> and the like are not selectors */
    const show = () => { const t = /^#[\w-]+$/.test(location.hash) && document.getElementById(location.hash.slice(1)); const sec = t && t.closest("section.band"); if (sec) sec.classList.add("rv-in"); };
    window.addEventListener("hashchange", show); show();
  }
  /* ---------- level test: concept questions place the visitor on a level ---------- */
  const test = { step: 0, picks: [], interest: null, done: false };
  function meterHTML(levelId) {
    const at = levelId ? state.levels.findIndex((l) => l.id === levelId) : -1;
    return `<ol class="lt-meter" aria-hidden="true">${state.levels.map((l, i) => `<li class="${i < at ? "past" : i === at ? "at" : ""}"><b>${i}</b><span>${esc(l.tier || l.name)}</span></li>`).join("")}</ol>`;
  }
  const bandLine = (v) => state.leveltest.bands.map((b) => { const s = (v.bands || {})[b.level] || [0, 0]; return `${b.name} ${s[0]}/${s[1]}`; }).join(" · ");
  function renderTestCard() {
    const box = $("#lt-card");
    if (!box || !state.leveltest) return;
    const mine = myLevel(), lv = mine && levelOf(mine.level);
    const n = state.leveltest.questions.length;
    box.classList.toggle("lt-slim", !lv);
    /* before the test, the hero's one line ("처음이라면 3분 레벨 진단부터") is the way in; this card is for the result */
    box.hidden = !lv;
    box.innerHTML = lv
      ? `<p class="lt-t"><span class="lt-k">내 레벨</span><b>${LV(lv.id)} · ${esc(lv.tier || lv.name)}</b><span class="lt-s">${esc(bandLine(mine))}</span></p>
        <div class="lt-acts"><button type="button" class="pill solid" data-goto-level="${lv.id}">내 레벨 열기</button><button type="button" class="pill" data-test-open="retry">다시 진단</button></div>`
      : `<p class="lt-t"><b>어디서 시작할지 모르겠다면</b><span class="lt-s">실무 문제 ${n}개로 시작할 레벨과 첫 자료를 찾아 드립니다.</span></p>
        <div class="lt-acts"><button type="button" class="pill solid" data-test-open="card">3분 진단</button></div>`;
  }
  function scoreTest() {
    const T = state.leveltest, bands = {};
    T.bands.forEach((b) => { bands[b.level] = [0, 0]; });
    const missed = [];
    T.questions.forEach((q, i) => { const b = bands[q.band]; b[1] += 1; if (test.picks[i] === q.answer) b[0] += 1; else missed.push(q.id); });
    const weak = T.bands.find((b) => bands[b.level][0] < b.pass);
    const level = weak ? weak.level : test.interest === "research" ? "L4" : "L3";
    return { level, bands, missed, interest: test.interest, score: T.questions.length - missed.length, at: Date.now() };
  }
  function testReason(v) {
    const T = state.leveltest, lv = levelOf(v.level);
    const band = T.bands.find((b) => b.level === v.level);
    if (band) {
      const [right, total] = v.bands[band.level];
      const before = T.bands.slice(0, T.bands.indexOf(band)).map((b) => b.name);
      return `${before.length ? `${before.join("·")} 문제는 충분히 맞혔고, ` : ""}${band.name} 문제 ${total}개 중 ${right}개를 맞혔습니다. ${lv.goal}`;
    }
    return `배우기 단계의 문제를 거의 다 맞혔습니다. 이제 직접 만들며 기여할 차례입니다. ${lv.goal}`;
  }
  /* Data Forum on-site: a visit from the forum QR (utm_source=forum5) is marked for this tab's session,
     so the test says where it is and the result offers a card to show at the networking tables */
  const FORUM_KEY = "cil-hub-forum";
  function onSite() {
    if (state.forum !== undefined) return state.forum;
    /* ga.js keeps the landing utm_* (window.hubLanding, and in sessionStorage) before it cleans the address bar */
    let v = null, landing = window.hubLanding || null;
    try {
      if (!landing) landing = JSON.parse(sessionStorage.getItem("cil-hub-landing") || "null");
      const m = /^forum(\d+)$/.exec((landing && landing.source) || "");
      if (m) sessionStorage.setItem(FORUM_KEY, m[1]);
      v = sessionStorage.getItem(FORUM_KEY);
    } catch (e) { const m = /^forum(\d+)$/.exec((landing && landing.source) || ""); v = m ? m[1] : null; }
    const ev = v && state.events.find((e) => e.order === Number(v));
    /* the card is for the day itself: from the QR until the day after the forum */
    const dayAfter = ev && ev.date ? new Date(Date.parse(`${ev.date}T00:00:00Z`) + DAY).toISOString().slice(0, 10) : "";
    state.forum = ev && dayAfter && kstToday() <= dayAfter ? ev : null;
    return state.forum;
  }
  const testContext = () => (onSite() ? `forum${onSite().order}` : "web");
  function forumCard(lv) {
    const ev = onSite(), interest = (state.leveltest.interest.opts.find(([id]) => id === test.interest) || [])[1];
    $("#lt-body").innerHTML = `<div class="sh-head"><p class="sh-k">네트워킹 카드</p><button type="button" class="sh-close" aria-label="진단 닫기" data-sheet-close>${icons.close}</button></div>
      <div class="sh-main lt"><div class="fcard" role="group" aria-label="${esc(`${LV(lv.id)} ${lv.tier || lv.name}${interest ? `, 관심 ${interest}` : ""}`)}">
        <p class="fc-ev">${esc(eventTitle(ev))} · ${dot(ev.date)}</p>
        <p class="fc-lv">${LV(lv.id)}</p>
        <p class="fc-tier">${esc(lv.tier || lv.name)}</p>
        ${interest ? `<p class="fc-in"><span>관심</span>${esc(interest)}</p>` : ""}
        <label class="fc-name"><span>이름이나 닉네임 (선택, 저장하지 않음)</span><input type="text" maxlength="16" autocomplete="nickname" placeholder="예: 진수"></label>
        <p class="fc-foot">인과추론 Hub에서 3분 진단 · ${esc(siteHost())}</p>
      </div>
      <p class="lt-sub">같은 레벨이나 같은 관심 분야인 사람과 이야기를 시작해 보세요. 화면을 켜 둔 채 보여 주면 됩니다.</p></div>
      <div class="sh-foot"><button type="button" class="btn ghost" data-forum-back>결과로 돌아가기</button><button type="button" class="btn" data-goto-level="${lv.id}" data-test-go>${LV(lv.id)} 코스로 이동</button></div>`;
    track("forum_card_open", { level: lv.id, event_order: ev.order });
    const inp = $("#lt-body .fc-name input"); if (inp) inp.focus();
  }
  /* the test opens in a side panel: questions can be answered in any order and revisited */
  const sheet = () => $("#lt-sheet");
  function openLevelTest(source) {
    if (!state.leveltest) return;
    Object.assign(test, { step: 0, picks: [], interest: null, done: false });
    track("level_test_start", { source: source || "card", context: testContext() });
    const d = sheet();
    renderTest();
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
    const first = $("#lt-body .quiz-opts button"); if (first) first.focus();
  }
  function closeSheet() { const d = sheet(); if (d && d.open) d.close(); }
  function showDialog() {
    const d = dialog();
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
  }
  const answered = (i) => (i < state.leveltest.questions.length ? test.picks[i] !== undefined : test.interest !== null);
  const missingSteps = () => Array.from({ length: state.leveltest.questions.length + 1 }, (_, i) => i).filter((i) => !answered(i));
  function renderTest(keepFocus) {
    const T = state.leveltest, qs = T.questions, total = qs.length + 1;
    const body = $("#lt-body");
    const head = `<div class="sh-head"><p class="sh-k">내 레벨 진단${onSite() ? `<span class="sh-tag">${esc(eventTitle(onSite()))} 현장</span>` : ""}</p><button type="button" class="sh-close" aria-label="진단 닫기" data-sheet-close>${icons.close}</button></div>`;
    if (test.done) { renderResult(head); return; }
    const nav = `<nav class="sh-nav" aria-label="문제 이동"><ol>${Array.from({ length: total }, (_, i) => {
      const band = i < qs.length ? T.bands.find((b) => b.level === qs[i].band) : null;
      const sep = i === 0 || (band && qs[i - 1] && qs[i - 1].band !== qs[i].band) || i === qs.length;
      return `${sep ? `<li class="sh-sep" aria-hidden="true">${band ? esc(band.name) : ""}</li>` : ""}<li><button type="button" data-test-jump="${i}" class="${answered(i) ? "done" : ""}" aria-current="${i === test.step ? "step" : "false"}" aria-label="${i < qs.length ? `${i + 1}번 문제` : "관심 분야"}${answered(i) ? ", 답함" : ""}">${i < qs.length ? i + 1 : "✓"}</button></li>`;
    }).join("")}</ol></nav>`;
    const prog = `<div class="sh-prog" aria-hidden="true"><i style="width:${Math.round(((total - missingSteps().length) / total) * 100)}%"></i></div>`;
    let main;
    if (test.step < qs.length) {
      const q = qs[test.step], band = T.bands.find((b) => b.level === q.band);
      main = `<p class="quiz-step"><span>${esc(band.name)} · ${test.step + 1} / ${total}</span></p>
        <h2 id="lt-title">${esc(q.q)}</h2>
        <div class="quiz-opts" role="group" aria-label="보기">${q.opts.map((o, i) => `<button type="button" data-test-pick="${i}" aria-pressed="${test.picks[test.step] === i}">${esc(o)}</button>`).join("")}
          <button type="button" class="lt-idk" data-test-pick="-1" aria-pressed="${test.picks[test.step] === -1}">잘 모르겠어요</button></div>`;
    } else {
      const miss = missingSteps().filter((i) => i < qs.length);
      main = `<p class="quiz-step"><span>마지막 · ${total} / ${total}</span></p>
        <h2 id="lt-title">${esc(T.interest.q)}</h2>
        <p class="lt-sub">점수에는 들어가지 않고, 다음에 볼 자료를 고르는 데 씁니다.</p>
        <div class="quiz-opts" role="group" aria-label="보기">${T.interest.opts.map(([v, label]) => `<button type="button" data-test-interest="${esc(v)}" aria-pressed="${test.interest === v}">${esc(label)}</button>`).join("")}</div>
        ${miss.length ? `<p class="sh-miss" role="status">아직 고르지 않은 문제가 있습니다: ${miss.map((i) => `<button type="button" data-test-jump="${i}">${i + 1}번</button>`).join(" ")}</p>` : ""}`;
    }
    const canResult = missingSteps().length === 0;
    const foot = `<div class="sh-foot"><button type="button" class="btn ghost" data-test-jump="${Math.max(0, test.step - 1)}"${test.step === 0 ? " disabled" : ""}>이전</button>
      ${test.step < qs.length ? `<button type="button" class="btn ghost" data-test-jump="${test.step + 1}">${answered(test.step) ? "다음" : "건너뛰기"}</button>` : `<button type="button" class="btn" data-test-finish${canResult ? "" : " disabled"}>결과 보기</button>`}</div>`;
    body.innerHTML = `${head}${prog}${nav}<div class="sh-main lt">${main}<p class="quiz-note">결과는 이 브라우저에만 저장합니다. 통계에는 결과 Level만 이름 없이 남습니다.</p></div>${foot}`;
    $("#lt-body .sh-main").scrollTop = 0;
    if (!keepFocus) { const f = $("#lt-body .quiz-opts button[aria-pressed='true']") || $("#lt-body .quiz-opts button"); if (f) f.focus({ preventScroll: true }); }
  }
  function renderResult(head) {
    const T = state.leveltest, qs = T.questions;
    const v = myLevel(), lv = levelOf(v.level);
    const start = questsOf(lv.id).filter((q) => !questDone(q)).slice(0, 3);
    const startIds = new Set(start.map((q) => q.repo));
    const at = state.levels.indexOf(lv);
    const route = state.routes.find((r) => r.id === v.interest);
    const next = route ? route.stops.map((id) => state.repos.get(id)).filter((r) => r && !startIds.has(r.repo) && state.levels.findIndex((l) => l.id === r.level) >= at).slice(0, 2) : [];
    const missed = v.missed.map((id) => qs.find((q) => q.id === id)).filter(Boolean);
    /* the book and the lecture sit at L2 in the curriculum, so a result at L2 or above names them */
    const paidAt = state.levels.findIndex((l) => l.id === "L2");
    const paid = at >= paidAt ? (state.map.paid || []).map((p) => ({ p, url: ((p.links || []).find((l) => /hanbit\.co\.kr/.test(l.url)) || {}).url })).filter((x) => x.url) : [];
    $("#lt-body").innerHTML = `${head}<div class="sh-main lt">
      <p class="quiz-step"><span>진단 결과 · ${v.score} / ${qs.length}</span></p>
      <h2 id="lt-title">${LV(lv.id)} ${esc(lv.tier || lv.name)}부터 시작하세요</h2>
      <p>${esc(testReason(v))}</p>
      ${meterHTML(lv.id)}
      <ul class="lt-bands">${T.bands.map((b) => { const [r, t] = v.bands[b.level]; return `<li class="${r >= b.pass ? "pass" : ""}"><b>${esc(b.name)}</b><span class="bar" aria-hidden="true"><i style="width:${t ? (r / t) * 100 : 0}%"></i></span><span>${r} / ${t}${r >= b.pass ? " · 통과" : ""}</span></li>`; }).join("")}</ul>
      ${onSite() ? `<div class="lt-forum"><p><b>네트워킹 시간에 보여 줄 카드</b>내 레벨과 관심 분야를 크게 띄워, 같은 관심사인 사람을 찾기 쉽게 합니다.</p><button type="button" class="btn sm" data-forum-card="${lv.id}">네트워킹 카드 열기</button></div>` : ""}
      <p class="lt-share"><button type="button" class="btn ghost sm" data-share-result="${lv.id}">${navigator.share ? "결과 공유하기" : "진단 링크 복사"}</button><span>동료에게 보내면 같은 3분 진단이 바로 열립니다.</span></p>
      ${start.length ? `<div class="lt-block"><p class="k">여기서 시작</p><ol class="lt-start">${start.map((q, k) => { const s = (lv.steps || []).find((x) => x.repo === q.repo); const first = q.topic ? startWith(q.t, lv.id)[0] : null; return `<li><span class="n">${k + 1}</span><span><b>${esc(q.title)}</b><span>${esc(q.topic ? (first ? `${KIND_NAME[first.kind] || "자료"} · ${first.title}` : "") : q.action ? q.stamp.how : (s && s.note) || q.format || "")}</span></span></li>`; }).join("")}</ol></div>` : ""}
      ${next.length ? `<div class="lt-block"><p class="k">관심 분야에 맞춰 이어서</p><ul class="lt-next">${next.map((r) => `<li><button type="button" data-open="${esc(r.repo)}">${esc(r.title)}</button><span>${LV(r.level)}</span></li>`).join("")}</ul></div>` : ""}
      ${paid.length ? `<div class="lt-block"><p class="k">책과 강의로 이어서</p><ul class="lt-next">${paid.map(({ p, url }) => `<li><a href="${esc(url)}" target="_blank" rel="noopener">${esc(p.title)}<span aria-hidden="true"> ↗</span></a><span>${esc(p.type || "")} · 한빛미디어</span></li>`).join("")}</ul></div>` : ""}
      ${missed.length ? `<div class="lt-block"><p class="k">다시 볼 개념 ${missed.length}개</p><ul class="lt-review">${missed.map((q) => `<li><b>${esc(q.topic)}</b><span>${esc(q.why)}</span><a href="${esc(q.chapter.url)}" target="_blank" rel="noopener" data-event="read_chapter" data-event-params='${esc(JSON.stringify({ source: "level_test", topic: q.id }))}'>${esc(q.chapter.title)} 읽기<span aria-hidden="true"> ↗</span></a></li>`).join("")}</ul></div>` : `<p class="lt-sub">틀린 문제가 없습니다.</p>`}
    </div>
    <div class="sh-foot"><button type="button" class="btn ghost" data-test-open="retry">다시 풀기</button><button type="button" class="btn" data-goto-level="${lv.id}" data-test-go>${LV(lv.id)} 코스로 이동</button></div>`;
    $("#lt-body .sh-main").scrollTop = 0;
    $("#lt-body [data-test-go]").focus({ preventScroll: true });
  }
  /* the result goes out as a link that opens the same test; the level is in the text, not the link */
  async function shareResult(btn) {
    const lv = levelOf(btn.dataset.shareResult);
    const url = shareUrl("/?level", "level_test");
    const text = `인과추론 3분 진단 결과: ${LV(lv.id)} ${lv.tier || lv.name}. 실무 상황 문제 10개로 내 레벨을 찾아 보세요.`;
    if (navigator.share) {
      try { await navigator.share({ title: "인과추론 3분 진단", text, url }); track("share", { content: "level_test", method: "native", level: lv.id }); } catch (e) { /* closed */ }
      return;
    }
    const ok = window.hubCopy ? await window.hubCopy(`${text} ${url}`) : false;
    const label = btn.textContent;
    btn.textContent = ok ? "복사했습니다" : "복사하지 못했습니다";
    setTimeout(() => { btn.textContent = label; }, 1600);
    if (ok) track("share", { content: "level_test", method: "copy", level: lv.id });
  }
  function testJump(i) {
    test.step = Math.max(0, Math.min(state.leveltest.questions.length, i));
    renderTest();
  }
  /* after a pick, go to the next question still open (or stay on the last step) */
  function nextOpen(from) {
    const miss = missingSteps().filter((i) => i > from);
    return miss.length ? miss[0] : state.leveltest.questions.length;
  }
  function testPick(i) {
    test.picks[test.step] = i;
    const from = test.step;
    renderTest(true);
    setTimeout(() => { if (test.step === from && !test.done) testJump(nextOpen(from)); }, reduceMotion ? 0 : 160);
  }
  function testInterest(id) {
    test.interest = id;
    if (missingSteps().length) { renderTest(true); const m = $("#lt-body .sh-miss button"); if (m) m.focus(); return; }
    finishTest();
  }
  function finishTest() {
    if (missingSteps().length) return;
    const v = scoreTest();
    saveLevel(v);
    test.done = true;
    track("level_test_complete", { level: v.level, score: v.score, interest: v.interest || "", context: testContext() });
    stamp("level_test");
    state.level = v.level;
    renderShelf(); renderMap();
    renderTest();
  }

  function commonLine(a, b) {
    const la = state.repos.get(a).lines || [], lb = state.repos.get(b).lines || [];
    return la.find((x) => lb.includes(x)) || lb[0] || la[0];
  }

  function applyRouteMap() {
    const route = currentRoute();
    const root = $("#metro"), marks = $("#route-marks");
    if (!root || !marks) return;
    marks.innerHTML = "";
    root.querySelectorAll(".on").forEach((el) => el.classList.remove("on"));
    document.querySelectorAll(".vline li.dim").forEach((el) => el.classList.remove("dim"));
    if (!route) { root.classList.remove("routing"); return; }
    root.classList.add("routing");
    const used = new Set();
    route.stops.forEach((id, i) => {
      root.querySelector(`[data-st="${CSS.escape(id)}"]`)?.classList.add("on");
      if (i) used.add(commonLine(route.stops[i - 1], id));
    });
    used.forEach((l) => root.querySelectorAll(`[data-track="${l}"]`).forEach((t) => t.classList.add("on")));
    document.querySelectorAll(".vline li").forEach((li) => { if (!route.stops.includes(li.dataset.vst)) li.classList.add("dim"); });
    const pos = new Map(state.map.stations.map((s) => [s.id, s]));
    route.stops.forEach((id, i) => {
      const s = pos.get(id); if (!s) return;
      const g = svg("g", { "aria-hidden": "true" }, marks);
      svg("circle", { cx: s.x + 17, cy: s.y - 17, r: 10, class: "step-b" }, g);
      svg("text", { x: s.x + 17, y: s.y - 16.5, class: "step-n" }, g).textContent = i + 1;
    });
  }

  /* ---------- contribution: Builder stats, top 3, rail, roster ---------- */
  const shortTerm = (t) => (t || "").replace(/^20(\d\d) /, "$1 ").replace("상반기", "상").replace("하반기", "하");
  const span = (list) => (list.length ? (list[0] === list[list.length - 1] ? `${list[0]}기` : `${list[0]}–${list[list.length - 1]}기`) : "");

  /* one way to say how long someone has been a Builder, everywhere */
  const tenure = (p) => (p.cohorts.length === 1 ? `${p.first}기 Builder` : `${p.first}기부터 · ${p.cohorts.length}개 기수 (${p.cohorts.join("·")}기)`);

  function builderStats() {
    const cur = currentCohort();
    const people = new Map();
    const get = (name) => {
      if (!people.has(name)) people.set(name, { name, items: [], runnerOf: [], repos: new Set(), line: null });
      return people.get(name);
    };
    state.projects.forEach((p) => {
      if (!p.builder) return;
      const r = p.repo && state.repos.get(p.repo);
      get(p.builder).items.push({ cohort: p.cohort, term: p.term, name: p.name, runners: p.runners, repo: r ? r.repo : null, title: r ? r.title : null, link: p.link, line: r ? primaryLine(r) : "none", retro: p.retro || null });
    });
    state.repos.forEach((r) => {
      if (r.kind) return;
      (r.builders || []).forEach((b) => get(b).repos.add(r.repo));
      if (r.status !== "running" || state.projects.some((p) => p.repo === r.repo)) return;
      (r.builders || []).forEach((b) => get(b).items.push({ cohort: cur, term: "", name: r.title, runners: null, repo: r.repo, title: r.title, line: primaryLine(r), live: true }));
    });
    state.builders.forEach((b) => { if (people.has(b.name)) people.get(b.name).runnerOf = (b.runnerOf || []).slice(); });
    const list = [...people.values()].map((p) => {
      p.items.sort((x, y) => x.cohort - y.cohort);
      p.cohorts = [...new Set(p.items.map((i) => i.cohort))];
      p.projects = p.items.length;
      p.runners = p.items.reduce((s, i) => s + (i.runners || 0), 0);
      p.first = p.cohorts[0];
      p.line = (p.items.find((i) => i.line !== "none") || {}).line || "main";
      p.byCohort = new Map(p.cohorts.map((c) => [c, p.items.filter((i) => i.cohort === c)]));
      return p;
    });
    list.sort((x, y) => y.projects - x.projects || y.runners - x.runners || x.first - y.first || x.name.localeCompare(y.name, "ko"));
    list.forEach((p, i) => { p.rank = i + 1; });
    return list;
  }

  /* One cell per cohort: filled = Builder that cohort (number = runners), ring = joined as a runner. */
  /* the cohorts someone took part in, oldest first: filled = led as Builder, outlined = joined as a runner */
  function stripHTML(p) {
    const ran = new Set(p.runnerOf.map((x) => x.cohort).filter((c) => !p.byCohort.has(c)));
    const all = [...new Set([...p.cohorts, ...ran])].sort((a, b) => a - b);
    const chips = all.map((c) => {
      const its = p.byCohort.get(c);
      if (!its) return `<li class="cc r" data-line="${p.line}" title="${esc(`${c}기 러너로 참여`)}"><b>${c}기</b>러너</li>`;
      const n = its.reduce((s, i) => s + (i.runners || 0), 0);
      const live = its.some((i) => i.live);
      const label = `${c}기 Builder: ${its.map((i) => i.title || i.name).join(", ")}${n ? `, 러너 ${n}명` : ""}${live ? ", 진행 중" : ""}`;
      return `<li class="cc b${live ? " live" : ""}" data-line="${its[0].line}" title="${esc(label)}"><b>${c}기</b>${live ? "진행 중" : n ? `러너 ${n}` : "Builder"}${its.length > 1 ? `<i>· ${its.length}개</i>` : ""}</li>`;
    }).join("");
    return `<ul class="ro-strip" aria-label="${esc(`참여한 기수: ${all.map((c) => `${c}기`).join(", ")}`)}">${chips}</ul>`;
  }

  function renderContrib() {
    const list = builderStats();
    state.people = list;
    /* the home page only needs the list (for a Builder's history); the cards live on the about page */
    if (!$("#top3")) return;
    const cohorts = [...new Set(state.projects.map((p) => p.cohort))].sort((a, b) => a - b);
    const terms = new Map(state.projects.map((p) => [p.cohort, p.term]));
    const stripLabel = (p) => tenure(p);

    $("#top3").innerHTML = list.slice(0, 3).map((p) => {
      const recent = [...p.items].reverse().slice(0, 2);
      return `<li class="tcard" data-person-row="${esc(p.name)}"><button type="button" data-person="${esc(p.name)}" aria-label="${esc(`Top ${p.rank} ${p.name}, 이력 보기`)}">
        <span class="t-rank" aria-hidden="true">${p.rank}</span>
        <span class="t-head">${avatarHTML(p.name, "lg")}<span><b class="t-name">${esc(p.name)}</b><span class="t-since">${esc(tenure(p))}</span></span></span>
        <span class="t-medals">${tierMedal(p, 30)}<b>${esc(tierOf(p).name)}</b>${specialsOf(p).map((m) => `<span class="t-sp" title="${esc(`${m.name}: ${m.rule}`)}">${medalSVG(m, 22)}${esc(m.name)}</span>`).join("")}</span>
        <span class="t-stats"><span><b>${p.projects}</b>프로젝트</span><span><b>${fmt(p.runners)}</b>함께한 러너</span><span><b>${p.repos.size}</b>레포</span></span>
        <span class="t-recent">${recent.map((i) => `<span>${i.cohort}기 · ${esc(i.name)}</span>`).join("")}</span>
        <span class="t-more">이력 보기</span>
      </button></li>`;
    }).join("");

    const rest = list.slice(3);
    const card = (p, copy) => {
      const latest = p.items[p.items.length - 1];
      return `<li class="pcard" data-line="${p.line}"${copy ? "" : ` data-person-row="${esc(p.name)}"`}><button type="button" data-person="${esc(p.name)}"${copy ? ' tabindex="-1"' : ""}>${avatarHTML(p.name, "lg")}
        <span class="pc-body"><b class="pc-name">${esc(p.name)}<span class="pc-medal" title="${esc(tierOf(p).name)}">${tierMedal(p, 16)}</span></b><span class="pc-since">${esc(tenure(p))}</span>
          <span class="pc-stats">프로젝트 <b>${p.projects}</b> · 러너 <b>${fmt(p.runners)}</b></span>
          ${latest ? `<span class="pc-latest">최근 · ${esc(latest.name)}</span>` : ""}</span></button></li>`;
    };
    /* everyone else: one row of names, each opening that person's history */
    $("#people-rail").innerHTML = rest.length ? `<span class="crew-k">함께한 Builder ${rest.length}명</span><ul class="crew">${rest.map((p) => `<li data-line="${p.line}" data-person-row="${esc(p.name)}"><button type="button" data-person="${esc(p.name)}" title="${esc(`${tenure(p)} · 프로젝트 ${p.projects}개`)}">${avatarHTML(p.name, "sm")}<span>${esc(p.name)}</span></button></li>`).join("")}</ul>` : "";

    const head = `<div class="ro-head" aria-hidden="true"><span>Builder</span><span>참여한 기수</span><span>최근 프로젝트</span><span class="tot">합계</span></div>`;
    $("#roster").innerHTML = head + `<ol class="ro-list">${list.map((p) => `<li class="ro" data-line="${p.line}" data-person-row="${esc(p.name)}">
      <span class="ro-who"><span class="ro-rank">${p.rank}</span>${avatarHTML(p.name, "sm")}<span><button type="button" class="ro-name" data-person="${esc(p.name)}">${esc(p.name)}<span class="ro-medal" title="${esc(tierOf(p).name)}">${tierMedal(p, 16)}</span></button><span class="ro-span">${esc(tierOf(p).name)}${specialsOf(p).map((m) => ` · ${esc(m.name)}`).join("")}</span></span></span>
      ${stripHTML(p)}
      <ul class="ro-projects">${p.items.slice(-3).reverse().map((i) => `<li><span class="c">${i.cohort}기</span>${i.repo ? `<button type="button" data-open="${esc(i.repo)}" title="${esc(`${i.name} · 레포: ${i.title}`)}">${esc(i.name)}</button>${starHTML(state.repos.get(i.repo))}` : i.link ? `<a href="${esc(i.link)}" target="_blank" rel="noopener" title="${esc(i.name)}">${esc(i.name)}</a>` : `<span title="${esc(i.name)}">${esc(i.name)}</span>`}${i.live ? `<span class="live-dot">진행 중</span>` : ""}</li>`).join("")}${p.items.length > 3 ? `<li><button type="button" class="ro-more" data-person="${esc(p.name)}">이전 프로젝트 ${p.items.length - 3}개 더 보기</button></li>` : ""}</ul>
      <span class="ro-total tot"><b>러너 ${fmt(p.runners)}명</b><span>프로젝트 ${p.projects}개</span></span>
    </li>`).join("")}</ol>`;
    wireAvatars($("#top3")); wireAvatars($("#people-rail")); wireAvatars($("#roster"));

    const contributors = state.stats.totals && state.stats.totals.contributors;
    $("#contrib-sub").textContent = `프로젝트를 연 사람(Builder) ${list.length}명 가운데 연 프로젝트 수, 그다음 함께한 러너 수가 많은 순입니다. 지금까지 ${cohorts.length}개 기수 동안 프로젝트 ${state.projects.length}개가 열렸습니다.`;
    $("#roster-legend").innerHTML = `<li><span class="cc b" data-line="main"><b>8기</b>러너 6</span>Builder로 연 기수와 함께한 러너 수</li><li><span class="cc r" data-line="main"><b>7기</b>러너</span>러너로 참여한 기수</li><li><span class="cc b live" data-line="main"><b>13기</b>진행 중</span>지금 진행 중</li>`;
  }

  /* Three lines a Builder writes after a project; nothing shows until they do. */
  function retroHTML(r) {
    if (!r || !(r.why || r.learned || r.next)) return "";
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "");
    return `<details class="tl-retro"><summary>회고</summary><dl>${row("왜 만들었나", r.why)}${row("무엇을 배웠나", r.learned)}${row("다음 사람에게", r.next)}</dl></details>`;
  }

  function awardHTML(p) {
    const t = tierOf(p), sp = specialsOf(p);
    const said = `${p.cohorts.length > 1 ? `${p.cohorts.length}개 기수(${p.cohorts.join("·")}기)` : `${p.first}기`}에서 프로젝트 ${p.projects}개를 열고${p.runners ? ` 러너 ${fmt(p.runners)}명과 함께했습니다.` : " 첫 러너를 기다리고 있습니다."}`;
    return `<section class="p-award" data-tier="${t.id}" aria-label="${esc(`메달: ${t.name}${sp.map((m) => `, ${m.name}`).join("")}`)}">
      <span class="p-award-medal">${tierMedal(p, 84)}</span>
      <div class="p-award-body"><p class="k">Builder 메달</p><b class="t">${esc(t.name)}</b><p class="d">${esc(said)}</p>
        ${sp.length ? `<ul class="p-ribbons">${sp.map((m) => `<li>${medalSVG(m, 26)}<span><b>${esc(m.name)}</b>${esc(m.rule)}</span></li>`).join("")}</ul>` : ""}
        <button type="button" class="btn ghost sm" data-medal-card="${esc(p.name)}">메달 카드 만들기</button></div>
    </section>`;
  }
  /* the person just opened stays marked in the lists behind the dialog */
  function markPerson(name) {
    document.querySelectorAll("[data-person-row].is-picked").forEach((el) => el.classList.remove("is-picked"));
    document.querySelectorAll("[data-person-row]").forEach((el) => { if (el.dataset.personRow === name) el.classList.add("is-picked"); });
  }

  function openPerson(name, source) {
    const p = (state.people || []).find((x) => x.name === name);
    if (!p) return;
    const info = builderInfo(name);
    state.lastPerson = name;
    markPerson(name);
    track("open_builder", { builder: info.slug || name, source: source || "hub" });
    if (window.hubSeen) window.hubSeen("builders", info.slug || name, 3, "builder");
    const runnerItems = p.runnerOf.map((x) => {
      const proj = state.projects.find((q) => q.cohort === x.cohort && q.name === x.project);
      const r = proj && proj.repo && state.repos.get(proj.repo);
      return { cohort: x.cohort, role: "러너", name: x.project, title: r ? r.title : null, repo: r ? r.repo : null, link: proj && proj.link, by: proj && proj.builder, line: r ? primaryLine(r) : "none" };
    });
    const events = [...p.items.map((i) => ({ ...i, role: "Builder" })), ...runnerItems].sort((a, b) => b.cohort - a.cohort || (a.role === "Builder" ? -1 : 1));
    const terms = new Map(state.projects.map((q) => [q.cohort, q.term]));
    const item = (e) => {
      const facts = e.role === "Builder" ? [e.runners ? `러너 ${e.runners}명` : "", e.live ? "진행 중" : ""] : [e.by ? `Builder ${esc(e.by)}` : ""];
      const go = e.repo ? `<button type="button" data-open="${esc(e.repo)}" data-from-person="${esc(p.name)}" title="${esc(e.title)}">자료 열기</button>` : e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener">기록 보기</a>` : "";
      const note = [...facts.filter(Boolean), go].filter(Boolean).join('<span class="sep" aria-hidden="true">·</span>');
      return `<li class="${e.role === "Builder" ? "b" : "r"}" data-line="${e.line}"><span class="tl-c"><b>${e.cohort}기</b><span>${esc(terms.get(e.cohort) || "")}</span></span><span class="tl-body"><span class="tl-role">${e.role}</span><span class="tl-name">${esc(e.name)}</span>${note ? `<span class="tl-note">${note}</span>` : ""}${retroHTML(e.retro)}</span></li>`;
    };
    const repos = [...p.repos].map((id) => state.repos.get(id)).filter(Boolean);
    $("#station-body").innerHTML = `
      <div class="station-band" data-line="${p.line}"></div>
      <button type="button" class="station-close" aria-label="닫기" data-close>${icons.close}</button>
      <div class="station-content person" data-line="${p.line}">
        <div class="tags">${p.rank <= 3 ? `<span class="rank-tag">Top ${p.rank}</span>` : ""}<span class="tag-line" data-line="${p.line}"><span class="num" aria-hidden="true"></span>${esc(tenure(p))}</span></div>
        <div class="p-head">${avatarHTML(p.name, "lg")}<div><h2 id="station-title">${esc(p.name)}</h2>${info.linkedin ? `<a href="${esc(info.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>` : ""}</div></div>
        ${awardHTML(p)}
        ${info.slug ? `<div class="p-share"><a class="btn sm" href="builders/${esc(info.slug)}.html">Builder 페이지</a><button type="button" class="btn ghost sm" data-copy="${esc(shareUrl(`/builders/${info.slug}.html`, "builder_page"))}" data-share="builder">링크 복사</button></div>` : ""}
        ${info.intro ? `<p>${esc(info.intro)}</p>` : ""}
        <ul class="p-stats"><li><b>${p.projects}</b>프로젝트</li><li><b>${p.cohorts.length}</b>기수</li><li><b>${fmt(p.runners)}</b>함께한 러너</li><li><b>${repos.length}</b>레포</li></ul>
        <h3 class="p-h">이력</h3>
        <ol class="p-timeline">${events.map(item).join("")}</ol>
        ${repos.length ? `<h3 class="p-h">관련 레포</h3><div class="p-repos">${repos.map((r) => `<button type="button" data-open="${esc(r.repo)}" data-line="${primaryLine(r)}"><span class="num" aria-hidden="true"></span>${esc(r.title)}${starHTML(r)}</button>`).join("")}</div>` : ""}
      </div>`;
    wireAvatars($("#station-body"));
    const d = dialog();
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
    $("#station-body .station-close").focus();
  }

  /* ---------- this week (curriculum tab) ---------- */
  const weekIndex = () => Math.floor((Date.now() - Date.UTC(2026, 0, 5)) / (7 * DAY));
  /* the material this reader opened last from a curriculum topic or the library, with its topic and level */
  function lastMaterial() {
    let seen = [];
    try { const v = JSON.parse(localStorage.getItem("cil-hub-opened") || "[]"); seen = Array.isArray(v) ? v : []; } catch (e) { seen = []; }
    const all = (state.topicData && state.topicData.topics) || [];
    for (const url of seen) {
      for (const tp of all) {
        const x = (tp.items || []).find((i) => i.url === url);
        const lv = x && state.levels.find((l) => (l.topics || []).includes(tp.id));
        if (lv) return { tp, x, lv };
      }
    }
    return null;
  }
  /* where this visitor is: the material to pick up again, else recent repos, and the finish card once earned */
  function renderWeek() {
    const box = $("#progress");
    if (!box) return;
    const last = lastMaterial();
    if (last) {
      const { tp, x, lv } = last, done = state.levels.filter((l) => levelDone(l.id));
      const out = /^https?:/.test(x.url) && !/^https:\/\/causalinferencelab\.github\.io\//.test(x.url);
      box.innerHTML = `<div class="continue"><span class="cont-label">이어서 보기</span>
        <a class="cont-chip go" href="${esc(x.url)}" data-opened${out ? ' target="_blank" rel="noopener"' : ""} data-event="continue_click" data-event-params='${esc(JSON.stringify({ level: lv.id, topic: tp.id, target: "material" }))}'><i aria-hidden="true"></i>${esc(KIND_NAME[x.kind] || "자료")} · ${esc(x.title)}</a>
        <button type="button" class="cont-chip" data-goto-level="${lv.id}" data-goto-topic="${esc(tp.id)}">${LV(lv.id)} · ${esc(tp.name)}</button>
        ${done.length ? `<button type="button" class="cont-chip card" data-card="${done[done.length - 1].id}">${LV(done[done.length - 1].id)} 완주 카드</button>` : ""}</div>`;
      return;
    }
    const list = learnables();
    const recent = state.recent.map((x) => state.repos.get(x.id)).filter(Boolean).slice(0, 3);
    const finished = state.levels.filter((l) => levelDone(l.id));
    const cardChip = finished.length ? `<button type="button" class="cont-chip card" data-card="${finished[finished.length - 1].id}">${LV(finished[finished.length - 1].id)} 완주 카드</button>` : "";
    box.innerHTML = recent.length ? `<div class="continue"><span class="cont-label">이어서 보기</span>${recent.map((r) => `<button type="button" class="cont-chip" data-line="${primaryLine(r)}" data-open="${esc(r.repo)}"><i aria-hidden="true"></i>${esc(r.title)}</button>`).join("")}
      ${cardChip}</div>` : "";
  }


  /* ---------- map legend ---------- */
  /* the next quest to clear on the map, where the roadmap pin points */
  function pinStationId() {
    const onMap = new Set(state.map.stations.map((s) => s.id));
    return (questsOf(hereStage()).find((r) => !state.ridden.has(r.repo) && onMap.has(r.repo)) || {}).repo;
  }
  function renderVLines() {
    const pin = pinStationId();
    $("#vlines").innerHTML = state.lineList.map((l) => {
      let ids = [...(state.order.get(l.id) || [])];
      if (l.id === "main") {
        const at = ids.indexOf("causal-inference-in-python-code") + 1;
        ids.splice(at, 0, ...(state.map.express.stops || []).map((s) => s.id));
      }
      return `<div class="vline" data-line="${l.id}"><h3><span class="ln-no" aria-hidden="true">${l.number}</span>${esc(l.name)}<span class="vl-tag">${esc(l.tagline || "")}</span></h3><ol>${ids.map((id) => {
        const r = state.repos.get(id);
        const cls = [r.kind === "paid" ? "paid" : "", state.ridden.has(id) ? "on" : ""].filter(Boolean).join(" ");
        const other = (r.lines || []).filter((x) => x !== l.id).map((x) => state.lines.get(x)).filter(Boolean);
        const transfer = other.length ? `<span class="vl-x" title="환승: ${esc(other.map((x) => x.name).join(", "))}">환승${other.map((x) => `<span class="ln-no sm" data-line="${x.id}" aria-hidden="true">${x.number}</span>`).join("")}<span class="sr-only">${esc(other.map((x) => x.name).join(", "))}</span></span>` : "";
        return `<li class="${cls}" data-vst="${esc(id)}"><button type="button" data-open="${esc(id)}">${esc(r.mapLabel || r.title)}</button>${r.level ? `<span class="lv">${LV(r.level)}</span>` : ""}${transfer}${state.ridden.has(id) ? `<span class="vl-done">클리어</span>` : id === pin ? `<span class="vl-pin">지금 여기</span>` : ""}</li>`;
      }).join("")}</ol></div>`;
    }).join("");
  }

  /* the legend doubles as a filter: pick a track to keep only its line */
  function renderLegend() {
    if (!$("#line-legend")) return;
    const count = (id) => [...state.repos.values()].filter((r) => (r.lines || []).includes(id)).length;
    $("#line-legend").innerHTML = `<li class="ll-k">노선 골라 보기</li>` + state.lineList.map((l) => `<li data-line="${l.id}"><button type="button" class="ll" data-focus-line="${l.id}" aria-pressed="false" title="${esc(l.description || "")}"><span class="ln-no" aria-hidden="true">${l.number}</span>${esc(l.name)}<span class="ll-n">역 ${count(l.id)}</span></button></li>`).join("");
    if (!$("#line-desc")) $("#line-legend").insertAdjacentHTML("afterend", `<p class="line-desc" id="line-desc" aria-live="polite"></p>`);
  }
  function focusLine(id) {
    const root = $("#metro"), on = id && state.focusLine !== id ? id : null;
    state.focusLine = on;
    root.classList.toggle("focusing", !!on);
    root.querySelectorAll(".track, .badge").forEach((el) => el.classList.toggle("faded", !!on && el.dataset.line !== on));
    root.querySelectorAll(".st").forEach((el) => el.classList.toggle("faded", !!on && !(el.dataset.lines || "").split(" ").includes(on)));
    document.querySelectorAll("[data-focus-line]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.focusLine === on)));
    document.querySelectorAll(".vline").forEach((v) => v.classList.toggle("faded", !!on && v.dataset.line !== on));
    const l = on && state.lines.get(on);
    $("#line-desc").innerHTML = l ? `<b>${esc(l.name)}</b>: ${esc(l.description || l.tagline || "")} <button type="button" class="link-btn" data-focus-line="${on}">전체 노선 보기</button>` : "";
    if (on) track("select_track", { track: on });
  }

  /* ---------- tabs ---------- */
  function selectTab(id) {
    document.querySelectorAll("#curriculum [role=tab][aria-controls]").forEach((x) => {
      const on = x.id === id;
      x.setAttribute("aria-selected", String(on));
      x.tabIndex = on ? 0 : -1;
      $("#" + x.getAttribute("aria-controls")).hidden = !on;
    });
    if (state.mapScroll) state.mapScroll();
    paintNav();
  }
  function wireTabs() {
    const tabs = [...document.querySelectorAll("#curriculum [role=tab][aria-controls]")];
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => selectTab(t.id));
      t.addEventListener("keydown", (e) => {
        if (!["ArrowRight", "ArrowLeft"].includes(e.key)) return;
        const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        n.focus(); selectTab(n.id);
      });
    });
  }

  /* bring a level's row into view and mark it briefly */
  const flash = (el) => { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); };
  function gotoLevel(levelId, source) {
    if (!levelOf(levelId)) return;
    selectTab("tab-course");
    state.level = levelId;
    (state.openLv || (state.openLv = new Set())).add(levelId);
    let el = $(`#lv-${levelId}`);
    if (!el) { renderShelf(); el = $(`#lv-${levelId}`); }
    if (!el) return;
    el.open = true;
    const top = el.getBoundingClientRect().top;
    if (top < 0 || top > innerHeight * 0.6) el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    if (source === "test") flash(el);
  }

  /* Jump to one material: open its level, then mark it briefly. */
  function gotoItem(id) {
    closeStation();
    const r = state.repos.get(id);
    if (r && r.level) { selectTab("tab-course"); state.level = r.level; (state.openLv || (state.openLv = new Set())).add(r.level); const d = $(`#lv-${r.level}`); if (d) d.open = true; }
    const el = $(`#shelf [data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    const lvBox = el.closest("details.sy-lv"); if (lvBox) lvBox.open = true;
    document.querySelectorAll("#shelf .picked").forEach((x) => x.classList.remove("picked", "flash"));
    el.classList.add("picked");
    el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    setTimeout(() => flash(el), reduceMotion ? 0 : 550);
  }

  /* ---------- book and lecture (under the main materials) ---------- */
  /* the book the team translated and the lecture built on it: one click to Hanbit */
  function renderPartner() {
    const box = $("#partner-list");
    if (!box) return;
    /* while a banner runs, the card it is about comes first and carries its badge */
    const now = hanbitBanner(), pick = (now && now.card) || {};
    const items = (state.map.paid || []).filter((p) => p.cover).sort((a, b) => Number(b.id === pick.id) - Number(a.id === pick.id));
    box.classList.toggle("has-pick", items.some((p) => p.id === pick.id));
    box.innerHTML = items.map((p) => {
      const on = p.id === pick.id;
      const out = (p.links || [])[0];
      const who = p.type === "도서" ? "인과추론팀 옮김" : `강사 ${p.credit || ""}`;
      return `<li class="hb-card${on ? " hb-on" : ""}">
        <a class="hb-main" href="${esc(out ? out.url : "#curriculum")}" target="_blank" rel="noopener" aria-label="${esc(`${p.type} ${p.title}${on ? `, ${pick.badge}, ${pick.note}` : ""}, 한빛미디어에서 보기`)}">
          <img class="hb-img ${p.type === "도서" ? "book" : "wide"}" src="${esc(p.cover)}" alt="" loading="lazy">
          <span class="hb-text">${on ? `<span class="hb-pick"><span class="hb-badge">${esc(pick.badge)}</span><span class="hb-note">${esc(pick.note)}</span></span>` : ""}<b>${esc(p.title)}</b><span class="hb-who"><span class="hb-type">${esc(p.type)}</span>${esc([who, p.meta].filter(Boolean).join(" · "))}</span></span>
          <svg class="hb-out" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4h6v6M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </a>
      </li>`;
    }).join("");
    renderPartnerBanner();
  }
  /* a banner above the two cards, shown only from its first day through its last (Korean time).
     partner_view counts it once per page view, when half of it is on screen; clicks are click_partner in track.js */
  const hanbitBanner = () => { const today = todayKST(); return ((state.hanbit && state.hanbit.banners) || []).find((x) => x.from <= today && today <= x.until); };
  function renderPartnerBanner() {
    const box = $("#partner-banner");
    if (!box) return;
    const b = hanbitBanner();
    box.hidden = !b;
    if (!b) return;
    /* "first": the book and the lecture lead the section while the banner runs. They move in the page itself,
       so reading and tab order follow; index.html keeps the usual order for the days after */
    if (b.first) {
      $("#starts-k").before(box.closest(".hb"));
      $("#starts-k").hidden = false;
      $(".home-top").classList.add("hb-first");
    }
    const { wide, narrow } = b;
    box.innerHTML = `<a class="hb-wide" href="${esc(b.url)}" target="_blank" rel="noopener">
      <picture>
        <source media="(max-width: 720px)" srcset="${esc(narrow.src)} ${narrow.w}w, ${esc(narrow.src2x)} ${narrow.w * 2}w" sizes="calc(100vw - 32px)" width="${narrow.w}" height="${narrow.h}">
        <img src="${esc(wide.src)}" width="${wide.w}" height="${wide.h}" alt="${esc(b.alt)} (한빛미디어, 새 탭)" loading="lazy" decoding="async">
      </picture>
    </a>`;
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((ens) => {
      if (!ens.some((en) => en.isIntersecting)) return;
      io.disconnect();
      track("partner_view", { item: "paid-lecture", placement: "hanbit_banner", banner: b.id });
    }, { threshold: 0.5 });
    io.observe(box);
  }


  /* ---------- featured sites (hero) ---------- */
  /* the hero's study materials (data/starts.json): what each one teaches, where it lives, and the stars of its
     GitHub repository, which open the repository */
  const START_ICON = {
    youtube: '<svg class="fi" viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#FF0033"/><path d="M10 8.8v6.4l5.4-3.2z" fill="#fff"/></svg>',
    team: '<img class="fi" src="assets/img/team-mark.png" alt="" width="22" height="22">'
  };
  function renderStarts() {
    const box = $("#starts");
    if (!box) return;
    /* videos first, in the order written; the rest by GitHub stars (refreshed daily), most first */
    const stars = (f) => { const r = f.repo && state.repos.get(f.repo); return (r && r.stars) || 0; };
    const all = state.starts || [];
    const list = [...all.filter((f) => f.icon === "youtube"), ...all.filter((f) => f.icon !== "youtube").sort((a, b) => stars(b) - stars(a))];
    box.innerHTML = list.map((f) => {
      const r = f.repo && state.repos.get(f.repo);
      const ext = !/^https:\/\/causalinferencelab\.github\.io\//.test(f.url);
      const ev = (target) => `data-event="start_click" data-event-params='${esc(JSON.stringify({ target, placement: "start" }))}'`;
      const star = r && r.stars ? `<a class="gh" href="https://github.com/CausalInferenceLab/${esc(r.repo)}" target="_blank" rel="noopener" aria-label="${esc(f.title)} GitHub 저장소, 별 ${fmt(r.stars)}개" ${ev(`${f.target}_github`)}>${icons.star}${fmt(r.stars)}</a>` : "";
      return `<li class="st-card"><a class="st-main" href="${esc(f.url)}" data-material${ext ? ' target="_blank" rel="noopener"' : ""} ${ev(f.target)}>${START_ICON[f.icon] || ""}<span class="tx"><span class="t">${esc(f.title)}</span><span class="d">${esc(f.desc)}</span></span></a>${star}</li>`;
    }).join("");
  }
  /* the team's open-source projects: what kind of project, name, one line, GitHub stars */
  function renderFeatured() {
    const box = $("#featured");
    if (!box) return;
    box.innerHTML = (state.featured || []).map((f) => {
      const r = f.repo && state.repos.get(f.repo);
      return `<li><a href="${esc(f.url)}" target="_blank" rel="noopener" data-repo="${esc(f.repo || "")}"${r ? ` data-line="${primaryLine(r)}"` : ""}>
        <span class="tag">${esc(f.tag)}</span><span class="t">${esc(f.short || f.title)}</span><span class="d">${esc(f.desc || "")}</span>${starHTML(r)}</a></li>`;
    }).join("");
  }

  /* ---------- events ---------- */
  /* academic events the team works on with 한국경영정보학회 */
  function renderStages() {
    const st = state.stages, box = $("#stage");
    if (!st || !box || !st.items.length) return;
    const evp = (x, placement) => esc(JSON.stringify({ conference: x.id, placement }));
    box.innerHTML = `<div class="stage-head"><p class="stage-k">With ${esc(st.host)}</p><h3 id="stage-title">학회와 함께 여는 무대</h3><p>${esc(st.note)}</p></div>
      <ol class="stage-list">${st.items.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener" data-event="click_conference" data-event-params='${evp(x, "events")}'>
        <span class="sg-year">${x.year}</span><span class="sg-body"><b>${esc(x.name)}</b><span class="sg-en">${esc(x.en)}</span><span class="sg-about">${esc(x.about)}</span><span class="sg-when">${esc(x.when)} · ${esc(x.place)}</span></span><span class="sg-go">행사 사이트</span></a></li>`).join("")}</ol>`;
    const hl = $("#academy");
    if (hl) {
      const years = (re) => st.items.filter((x) => re.test(x.id)).map((x) => x.year).sort().join("·");
      hl.innerHTML = `<a href="about.html#stage" data-event="click_conference" data-event-params='${esc(JSON.stringify({ conference: "all", placement: "banner" }))}'><b>With ${esc(st.host)}</b><span>비즈니스 실험 심포지엄 ${years(/^kbes/)} · 인과추론 여름 워크숍 ${years(/^kswci/)}</span></a>`;
    }
  }

  const RECENT_DAYS = 42;
  const daysTo = (iso) => Math.ceil((Date.parse(`${iso}T00:00:00+09:00`) - Date.now()) / DAY);
  /* dates in Korean time: today's key, the weekday, and where signup stands */
  const kstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const WD = "일월화수목금토";
  const wd = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
  const md = (iso) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}(${wd(iso)})`;
  function signup(e) {
    const t = kstToday();
    if (!e.link) return { state: "none", cta: "", line: "신청 링크는 곧 열립니다" };
    const seats = e.capacity ? ` · 선착순 ${e.capacity}명` : "";
    if (e.signupStart && t < e.signupStart) return { state: "soon", cta: "행사 페이지", action: "event_page", line: `${md(e.signupStart)}부터 신청${seats}` };
    if (e.signupEnd && t > e.signupEnd) return { state: "closed", cta: "행사 페이지", action: "event_page", line: "신청이 마감되었습니다" };
    return { state: "open", cta: "참가 신청", action: "signup", line: `신청 받는 중${e.signupEnd ? ` · ${md(e.signupEnd)} 마감` : ""}${seats}` };
  }
  const eventTitle = (e) => String(e.name).split(" - ")[0];
  /* a speaker who is also a Builder links to their Builder page */
  function speakerHTML(who) {
    let out = esc(who);
    state.builders.filter((b) => b.slug && who.includes(b.name)).forEach((b) => {
      out = out.split(esc(b.name)).join(`<a href="builders/${esc(b.slug)}.html" data-event="open_builder" data-event-params='${esc(JSON.stringify({ builder: b.slug, source: "forum_timetable" }))}'>${esc(b.name)}</a>`);
    });
    return out;
  }
  function renderNextEvent() {
    const el = $("#next-event"), next = state.events.find((e) => e.upcoming && e.date);
    if (!el || !next) return;
    const d = daysTo(next.date);
    if (d < 0) return;
    const su = signup(next);
    el.hidden = false;
    if (next.link) {
      el.href = next.link; el.target = "_blank"; el.rel = "noopener";
      el.dataset.eventParams = JSON.stringify({ event_order: next.order, action: su.action, placement: "next_strip" });
    }
    const where = next.venue ? ` · ${next.venue}` : "";
    el.innerHTML = `<span class="ne-k">다음 행사</span><span class="ne-d">${d === 0 ? "오늘" : `D-${d}`}</span><span class="ne-t"><b>${dot(next.date)}(${wd(next.date)}) · ${esc(eventTitle(next))}${next.tagline ? ` · ${esc(next.tagline)}` : ""}</b><span>${esc(su.line)}${esc(where)}</span></span>${su.cta ? `<span class="ne-cta">${esc(su.cta)}<span class="sr-only"> (새 창)</span></span>` : `<span class="ne-go" aria-hidden="true">›</span>`}`;
  }
  /* the header keeps the next Data Forum in view until the day: sign-up while it is open, the date after */
  function renderHeaderEvent() {
    const el = $("#hdr-event"), next = state.events.find((e) => e.upcoming && e.date);
    if (!el || !next || daysTo(next.date) < 0) return;
    const su = signup(next), d = daysTo(next.date), name = eventTitle(next);
    const open = su.state === "open" && next.link;
    const title = open ? "참가자 모집 중" : su.state === "soon" ? "참가 신청 예정" : d === 0 ? "오늘 행사" : `행사 D-${d}`;
    const sub = open ? `${name} · ${next.signupEnd ? `${md(next.signupEnd)} 마감` : ""}` : su.state === "soon" ? `${name} · ${md(next.signupStart)} 오픈` : `${name} · ${dot(next.date)}`;
    el.className = `hdr-ev ${open ? "open" : su.state}`;
    if (open) { el.href = next.link; el.target = "_blank"; el.rel = "noopener"; } else { el.href = "about.html#events"; el.removeAttribute("target"); el.removeAttribute("rel"); }
    el.setAttribute("aria-label", `${name} ${title}${open ? ", 신청 페이지 열기" : ", 행사 안내로 이동"}`);
    el.dataset.event = "click_event";
    el.dataset.eventParams = JSON.stringify({ event_order: next.order, action: open ? "signup" : "event_info", placement: "header" });
    el.innerHTML = `<svg class="hdr-ev-i" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h11A1.5 1.5 0 0 1 17 6.5V8a2 2 0 0 0 0 4v1.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 13.5V12a2 2 0 0 0 0-4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 5.5v9" stroke="currentColor" stroke-width="1.4" stroke-dasharray="1.6 1.6"/></svg>${open ? `<span class="hdr-ev-dot" aria-hidden="true"></span>` : ""}<span class="hdr-ev-t">${open ? `<span class="hdr-ev-long">참가자 </span>모집 중` : esc(title)}</span><span class="hdr-ev-s">${esc(sub)}</span>${open ? `<span class="hdr-ev-go" aria-hidden="true">↗</span>` : ""}`;
    el.hidden = false;
  }
  /* ---------- activity: who contributed lately (from the daily snapshot), counted in the join loop ---------- */
  const CONTRIB_KINDS = new Set(["push", "pr_open", "pr_merge", "issue", "comment", "review", "release", "repo"]);
  /* newest first; repeated pushes by the same person to the same repo count as one line */
  function tidyActivity(items) {
    const titles = new Map((state.activitySnap.items || []).filter((x) => x.title).map((x) => [String(x.id), x.title]));
    const sorted = items.filter(Boolean).map((x) => ({ ...x, title: x.title || titles.get(String(x.id)) || null })).sort((a, b) => (a.at < b.at ? 1 : -1));
    const out = [];
    sorted.forEach((x) => {
      const last = out[out.length - 1];
      if (last && last.login === x.login && last.repo === x.repo && last.kind === x.kind && (x.kind === "push" || x.kind === "star")) { last.n = (last.n || 1) + 1; return; }
      out.push({ ...x });
    });
    return out;
  }
  /* the team's recent GitHub activity, from the daily snapshot; it feeds the contribution count in the join loop */
  function loadActivity() {
    state.activity = tidyActivity((state.activitySnap && state.activitySnap.items) || []);
    renderLoop();
  }
  const recentContrib = (days) => (state.activity || []).filter((x) => CONTRIB_KINDS.has(x.kind) && ageDays(x.at) != null && ageDays(x.at) <= days);
  /* the loop the hub runs on, with today's numbers: learn, contribute, get named, share */
  function renderLoop() {
    const box = $("#loop");
    if (!box) return;
    const materials = [...state.repos.values()].filter((r) => !r.kind && r.status !== "depot").length;
    const people = new Set(recentContrib(30).map((x) => x.login)).size;
    const runners = (state.growth && state.growth.uniqueRunners || []).slice(-1)[0];
    const steps = [
      ["배우기", `자료 ${materials}개, 무료`, "#curriculum"],
      ["기여하기", people ? `최근 30일 ${people}명` : "이슈 하나, PR 하나부터", "https://github.com/search?q=org%3ACausalInferenceLab+is%3Aissue+is%3Aopen&type=issues"],
      ["이름이 올라가기", `Builder ${state.builders.length}명${runners ? ` · 러너 ${fmt(runners.cumulative)}명` : ""}`, "about.html#contrib"],
      ["공유하기", "Builder 페이지·완주 카드", "about.html#contrib"]
    ];
    box.innerHTML = steps.map(([t, n, href], i) => `<li><a href="${href}"${/^https:/.test(href) ? ' target="_blank" rel="noopener"' : ""} data-event="loop_click" data-event-params='${esc(JSON.stringify({ step: i + 1 }))}'><span class="lp-n">${i + 1}</span><b>${t}</b><span>${esc(n)}</span></a></li>`).join("") +
      `<li class="lp-back" aria-hidden="true">내가 공유한 Builder 페이지나 완주 카드를 본 사람이 다시 1. 배우기부터 시작합니다 ↺</li>`;
  }

  /* how long signup stays open, counted in Korean days */
  function signupLeft(e) {
    if (!e.signupEnd) return "지금 신청을 받고 있습니다.";
    const n = daysTo(e.signupEnd);
    return n <= 0 ? "오늘 신청이 마감됩니다." : `신청 마감 ${md(e.signupEnd)}까지 ${n}일 남았습니다.`;
  }
  /* a Google Calendar link and an .ics file for the event; times like "13:30–17:30" are Korean time */
  function calendarLinks(e) {
    const m = /(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/.exec(e.time || "");
    const ymd = e.date.replace(/-/g, "");
    const utc = (h, mi) => new Date(Date.parse(`${e.date}T${String(h).padStart(2, "0")}:${mi}:00+09:00`)).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const nextDay = new Date(Date.parse(`${e.date}T00:00:00Z`) + DAY).toISOString().slice(0, 10).replace(/-/g, "");
    const [start, end] = m ? [utc(m[1], m[2]), utc(m[3], m[4])] : [ymd, nextDay];
    const title = eventTitle(e), place = [e.venue, e.address].filter(Boolean).join(", ");
    const details = [e.tagline, e.link].filter(Boolean).join("\n");
    const q = new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${start}/${end}`, details, location: place, ctz: "Asia/Seoul" });
    const ics = (v) => String(v).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CausalInferenceLab//Hub//KO", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
      `UID:forum-${e.order}-${ymd}@causalinferencelab.github.io`, `DTSTAMP:${stamp}`,
      m ? `DTSTART:${start}` : `DTSTART;VALUE=DATE:${start}`, m ? `DTEND:${end}` : `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${ics(title)}`, place ? `LOCATION:${ics(place)}` : "", details ? `DESCRIPTION:${ics(details)}` : "", e.link ? `URL:${e.link}` : "",
      "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
    return { google: `https://calendar.google.com/calendar/render?${q}`, ics: `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`, file: `data-forum-${e.order}.ics` };
  }
  /* topics on two shelves, each a link into the library page; the search box submits to the library */
  async function renderTopics() {
    const box = $("#tp-shelves");
    if (!box) return;
    let d;
    try { d = await getJSON("data/topics.json"); } catch (e) { box.innerHTML = `<p class="tp-all"><a href="library.html">자료실로 가기</a></p>`; return; }
    /* a few topics per shelf is enough here; the rest wait on the library page */
    const SHOW = 5;
    box.innerHTML = d.shelves.map((s) => {
      const ts = d.topics.filter((t) => t.shelf === tok(s.id));
      return `<div class="tp-shelf s-${esc(tok(s.id))}"><h3>${esc(s.name)}</h3>
        <ul>${ts.slice(0, SHOW).map((t) => `<li><a href="library.html#${esc(tok(t.id))}" data-event="library_topic" data-event-params='${esc(JSON.stringify({ topic: tok(t.id), source: "hub" }))}'>${esc(t.name)}</a></li>`).join("")}${ts.length > SHOW ? `<li><a class="tp-more" href="library.html?shelf=${esc(tok(s.id))}">${ts.length - SHOW}개 더</a></li>` : ""}</ul></div>`;
    }).join("");
    /* the hero's search line says how much there is to find */
    const note = $("#hs-note");
    if (note) {
      const items = d.topics.reduce((n, t) => n + (t.items || []).length, 0);
      const line = (terms) => `<a href="library.html">자료 ${items}개</a>, <a href="library.html?view=glossary">${terms ? `용어 ${terms}개` : "용어집"}</a>, <a href="lounge.html">라운지 글</a>에서 함께 찾고, 없으면 질문으로 올립니다.`;
      note.innerHTML = line(0);
      getJSON("data/glossary.json").then((g) => { note.innerHTML = line((g.sections || []).reduce((n, x) => n + (x.terms || []).length, 0)); }).catch(() => {});
    }
  }

  /* the next Data Forum gets the space; past ones are one line each */
  function renderEvents() {
    if (!$("#event-list")) return;
    const list = [...state.events].sort((a, b) => b.order - a.order);
    const upcoming = list.find((e) => e.upcoming), past = list.filter((e) => !e.upcoming);
    /* after the day, the forum that just ended keeps the big card for six weeks: date, place, timetable, poster, recap */
    const recent = upcoming ? null : past.find((e) => e.date && (e.poster || e.tagline) && daysTo(e.date) >= -RECENT_DAYS);
    const next = upcoming || recent, ended = !upcoming && !!recent;
    const when = (e) => (e.date ? dot(e.date) : `${e.year}년`);
    const total = past.reduce((s, e) => s + (e.participants || 0), 0);
    const maxP = Math.max(1, ...past.map((e) => e.participants || 0));
    const dd = next && next.date ? daysTo(next.date) : null;
    const su = !next ? null : ended
      ? (next.recap && next.recap.url
        ? { state: "done", cta: next.recap.label || "후기 보기", action: "recap", url: next.recap.url }
        : { state: "done", cta: next.link ? "행사 페이지" : "", action: "event_page" })
      : signup(next);
    const go = (placement) => next && su.cta ? `<a class="btn${placement === "button" ? "" : " ghost"} sm" href="${esc(su.url || next.link)}" target="_blank" rel="noopener" data-event="click_event" data-event-params='${esc(JSON.stringify({ event_order: next.order, action: su.action, placement }))}'>${esc(su.cta)}<span aria-hidden="true"> ↗</span></a>` : "";
    /* before the day: save the date to a calendar and open the venue on a map */
    const evLink = (href, label, action, extra = "") => `<a href="${esc(href)}"${extra} data-event="click_event" data-event-params='${esc(JSON.stringify({ event_order: next.order, action, placement: "card" }))}'>${label}</a>`;
    const cal = next && !ended && next.date ? calendarLinks(next) : null;
    const calHTML = cal ? `<div class="ev-x">${evLink(cal.google, "Google 캘린더에 추가", "calendar_google", ' target="_blank" rel="noopener"')}${evLink(cal.ics, "캘린더 파일(.ics)", "calendar_ics", ` download="${esc(cal.file)}"`)}</div>` : "";
    const where = next && (next.address || next.venue);
    const mapHTML = where && !ended ? `<div class="ev-x">${evLink(`https://map.naver.com/p/search/${encodeURIComponent(where)}`, "네이버 지도", "map_naver", ' target="_blank" rel="noopener"')}${evLink(`https://map.kakao.com/?q=${encodeURIComponent(where)}`, "카카오맵", "map_kakao", ' target="_blank" rel="noopener"')}</div>` : "";
    const facts = next ? [
      ["일시", `${dot(next.date)}(${wd(next.date)})${next.time ? ` ${esc(next.time)}` : ""}${calHTML}`],
      next.signupStart && !ended ? ["신청", `${md(next.signupStart)} – ${next.signupEnd ? md(next.signupEnd) : ""}${next.capacity ? ` · 선착순 ${next.capacity}명` : ""}`] : null,
      next.venue ? ["장소", `${esc(next.venue)}${next.address ? `<span>${esc(next.address)}</span>` : ""}${mapHTML}`] : null,
      next.audience && !ended ? ["대상", esc(next.audience)] : null
    ].filter(Boolean) : [];
    const tt = next && (next.timetable || []).length ? `<details class="ev-tt" data-event-fold><summary>타임테이블<span>${esc(next.timetable[0].time.split("–")[0])}–${esc(next.timetable[next.timetable.length - 1].time.split("–")[1] || "")}</span></summary>
        <ol>${next.timetable.map((r) => `<li class="${r.talk ? "talk" : ""}"><span class="t">${esc(r.time)}</span><span class="k">${esc(r.kind)}</span><span class="w"><b>${esc(r.title)}</b>${r.who ? `<span>${speakerHTML(r.who)}</span>` : ""}</span></li>`).join("")}</ol>
        </details>` : "";
    /* the poster and the timetable image share one viewer: a thumbnail to switch, a full-screen view to read */
    const imgs = next ? [next.poster && { src: next.poster, label: "포스터", action: "poster" }, next.timetableImage && { src: next.timetableImage, label: "타임테이블", action: "timetable_image" }].filter(Boolean).map((m) => ({ ...m, alt: `${eventTitle(next)} ${m.label}: ${dot(next.date)} ${next.venue || ""}` })) : [];
    state.evImgs = { imgs, order: next ? next.order : null };
    const org = next && (next.host || (next.sponsors || []).length) ? `<p class="ev-org">${next.host ? `주관 ${esc(next.host)}` : ""}${(next.sponsors || []).length ? `${next.host ? " · " : ""}후원 ${next.sponsors.map(esc).join(", ")}` : ""}</p>` : "";
    const gallery = imgs.length ? `<div class="ev-gallery">
        ${imgs.length > 1 ? `<div class="ev-gtabs" role="group" aria-label="행사 이미지">${imgs.map((m, i) => `<button type="button" data-ev-pick="${i}" aria-pressed="${i === 0}">${esc(m.label)}</button>`).join("")}</div>` : ""}
        <button type="button" class="ev-poster" data-ev-zoom="0"><img src="${esc(imgs[0].src)}" alt="${esc(imgs[0].alt)}" width="1414" height="2000" loading="lazy"><span>눌러서 크게 보기</span></button>
        ${org}
      </div>` : "";
    const nextHTML = next ? `<li class="event next${ended ? " ended" : ""}${imgs.length ? " has-poster" : ""}">
        <div class="ev-main">
          <div class="ev-head"><span class="soon-tag${ended ? " done" : ""}">${ended ? "지난 행사" : `다음 행사${dd != null && dd >= 0 ? ` · ${dd === 0 ? "오늘" : `D-${dd}`}` : ""}`}</span>
          <h3>${next.link ? `<a href="${esc(next.link)}" target="_blank" rel="noopener" data-event="click_event" data-event-params='${esc(JSON.stringify({ event_order: next.order, action: su.action || "event_page", placement: "title" }))}'>${esc(eventTitle(next))}</a>` : esc(eventTitle(next))}</h3></div>
          ${next.tagline ? `<p class="ev-tag">${esc(next.tagline)}</p>` : ""}
          <dl class="ev-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
          ${next.code && !ended ? `<div class="ev-code"><p><b>${esc(next.code.label)}</b></p><ol>${next.code.steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>` : ""}
          <div class="ev-acts">${go("button")}<p class="ev-state ${su.state}">${esc({ soon: `신청은 ${next.signupStart ? md(next.signupStart) : ""}에 열립니다. 지금은 행사 페이지에서 내용을 볼 수 있습니다.`, open: `${signupLeft(next)}${next.capacity ? ` 선착순 ${next.capacity}명이라 일찍 마감될 수 있습니다.` : ""}`, closed: "신청이 마감되었습니다.", none: "신청 링크는 곧 열립니다.", done: next.participants ? `${fmt(next.participants)}명이 함께했습니다. 고맙습니다.` : "함께해 주셔서 고맙습니다. 참가 인원과 후기를 정리하고 있습니다." }[su.state])}</p></div>
          ${imgs.length ? "" : org}
          ${tt}
        </div>
        ${gallery}
      </li>` : "";
    const pastHTML = past.map((e) => `<li class="event past">
        <span class="ord">${e.order}회</span>
        <span class="ev-name">${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener" data-event="click_event" data-event-params='${esc(JSON.stringify({ event_order: e.order, action: "record", placement: "past" }))}'>${esc(e.name)}</a>` : esc(e.name)}<span class="when">${when(e)}</span></span>
        <span class="ev-n">${e.participants ? `<span class="ev-num"><b>${fmt(e.participants)}</b>명</span><i class="ev-bar" aria-hidden="true"><i style="width:${Math.round((e.participants / maxP) * 100)}%"></i></i>` : `<span class="ev-wait">집계 중</span>`}</span>
      </li>`).join("");
    $("#event-list").classList.toggle("solo", !next);
    $("#event-list").innerHTML = nextHTML + (past.length ? `<li class="event-past"><h3 class="ev-sum">지난 Data Forum<span>${past.length}회 · 누적 참가 ${fmt(total)}명</span></h3><ol>${pastHTML}</ol></li>` : "");
    const fold = $("#event-list [data-event-fold]");
    if (fold) fold.querySelector("summary").addEventListener("click", () => { if (!fold.open) track("click_event", { event_order: next.order, action: "timetable", placement: "card" }); });
  }


  function evPick(i) {
    const m = state.evImgs && state.evImgs.imgs[i];
    if (!m) return;
    document.querySelectorAll("#event-list [data-ev-pick]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.evPick) === i)));
    const t = $("#event-list .ev-poster");
    if (t) { t.dataset.evZoom = String(i); const im = t.querySelector("img"); im.src = m.src; im.alt = m.alt; }
  }
  function evZoom(i, placement) {
    const g = state.evImgs;
    if (!g || !g.imgs[i]) return;
    let d = $("#img-dialog");
    if (!d) {
      d = document.createElement("dialog");
      d.id = "img-dialog"; d.className = "lightbox"; d.setAttribute("aria-labelledby", "img-dialog-title");
      d.innerHTML = `<div class="lb-head"><h2 id="img-dialog-title"></h2><div class="lb-tabs" role="group" aria-label="행사 이미지"></div><a class="lb-raw" target="_blank" rel="noopener">원본 열기<span aria-hidden="true"> ↗</span></a><button type="button" class="sh-close" aria-label="닫기" data-lb-close>${icons.close}</button></div><div class="lb-body" tabindex="0" role="region" aria-label="이미지, 스크롤해서 볼 수 있습니다"><img alt=""></div>`;
      document.body.appendChild(d);
      d.addEventListener("click", (e) => {
        if (e.target === d || e.target.closest("[data-lb-close]")) { d.close(); return; }
        const b = e.target.closest("[data-lb-pick]");
        if (b) evZoom(Number(b.dataset.lbPick), "lightbox");
      });
    }
    const m = g.imgs[i];
    d.querySelector("h2").textContent = m.label;
    d.querySelector(".lb-tabs").innerHTML = g.imgs.length > 1 ? g.imgs.map((x, k) => `<button type="button" data-lb-pick="${k}" aria-pressed="${k === i}">${esc(x.label)}</button>`).join("") : "";
    d.querySelector(".lb-raw").href = m.src;
    const im = d.querySelector(".lb-body img"); im.src = m.src; im.alt = m.alt;
    d.querySelector(".lb-body").scrollTop = 0;
    if (!d.open) d.showModal();
    track("click_event", { event_order: g.order, action: m.action, placement });
  }

  /* ---------- metro map ---------- */
  function svg(tag, attrs = {}, parent) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    if (parent) parent.appendChild(el);
    return el;
  }

  function stationGroup(parent, id, r, cls) {
    const g = svg("g", { class: "st" + cls, "data-line": primaryLine(r), "data-lines": (r.lines || []).join(" "), "data-st": id, tabindex: 0, role: "button", "aria-label": `${r.title} 열기` }, parent);
    g.addEventListener("click", () => openStation(id, "map"));
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openStation(id, "map"); } });
    return g;
  }

  function renderMap() {
    if (!$("#metro")) return;
    const m = state.map;
    const root = $("#metro");
    const title = root.querySelector("title");
    root.innerHTML = "";
    root.appendChild(title);
    root.setAttribute("viewBox", `0 0 ${m.viewBox[0]} ${m.viewBox[1]}`);

    const levelById = new Map(state.levels.map((l) => [l.id, l]));
    const zones = svg("g", { "aria-hidden": "true" }, root);
    m.zones.forEach((z) => {
      const lv = levelById.get(z.level);
      const g = svg("g", { class: "zone" + (lv.layer === "build" ? " build" : "") }, zones);
      svg("rect", { x: z.x, y: 8, width: z.w, height: m.viewBox[1] - 16, rx: 14 }, g);
      svg("text", { x: z.x + 14, y: 37, class: "zone-l" }, g).textContent = LV(z.level);
      svg("text", { x: z.x + 92, y: 36, class: "zone-n" }, g).textContent = lv.tier || lv.name;
      svg("text", { x: z.x + 14, y: 58, class: "zone-q" }, g).textContent = lv.question;
    });

    const tracks = svg("g", {}, root);
    m.lines.forEach((ln) => {
      const d = ln.points.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");
      svg("path", { d, class: "track", "data-line": ln.line, "data-track": ln.line }, tracks);
    });
    const ex = m.express;
    svg("path", { d: `M${ex.from[0]} ${ex.from[1]} L${ex.to[0]} ${ex.to[1]}`, class: "express" }, tracks);
    svg("text", { x: ex.from[0], y: ex.from[1] - 12, class: "express-l" }, tracks).textContent = "교재 (유료)";
    m.lines.forEach((ln) => {
      const g = svg("g", { class: "badge", "data-line": ln.line, "data-track": ln.line, "aria-hidden": "true" }, tracks);
      svg("circle", { cx: ln.badge[0], cy: ln.badge[1], r: 13 }, g);
      svg("text", { x: ln.badge[0], y: ln.badge[1] + 0.5 }, g).textContent = String(state.lines.get(ln.line).number);
    });

    const stations = svg("g", {}, root);
    const pinStation = pinStationId();
    (ex.stops || []).forEach((s) => {
      const r = state.repos.get(s.id);
      const g = stationGroup(stations, s.id, r, " paid");
      svg("rect", { x: s.x - 16, y: ex.from[1] - 16, width: 32, height: 32, class: "hit" }, g);
      svg("rect", { x: s.x - 8, y: ex.from[1] - 8, width: 16, height: 16, rx: 4, class: "sq" }, g);
      svg("text", { x: s.x, y: ex.from[1] - 16, class: "label", "text-anchor": "middle" }, g).textContent = r.mapLabel || r.title;
    });
    m.stations.forEach((s) => {
      const r = state.repos.get(s.id);
      if (!r) return;
      const g = stationGroup(stations, s.id, r, r.kind === "external" ? " ext" : "");
      if (s.y2) {
        svg("rect", { x: s.x - 22, y: s.y - 22, width: 44, height: s.y2 - s.y + 44, class: "hit" }, g);
        svg("rect", { x: s.x - 13, y: s.y - 13, width: 26, height: s.y2 - s.y + 26, rx: 13, class: "pill" }, g);
      } else {
        svg("circle", { cx: s.x, cy: s.y, r: 20, class: "hit" }, g);
        if (r.kind === "external") svg("circle", { cx: s.x, cy: s.y, r: 15, class: "halo" }, g);
        svg("circle", { cx: s.x, cy: s.y, r: r.kind === "external" ? 9.5 : 10, class: "ring" }, g);
      }
      if (state.ridden.has(s.id)) {
        g.classList.add("cleared");
        svg("path", { d: `M${s.x - 4.5} ${(s.y2 ? (s.y + s.y2) / 2 : s.y) + 0.5} l3 3 l6 -6.5`, class: "done" }, g);
      }
      const bottom = s.y2 || s.y;
      let lx = s.x, ly, anchor = "middle";
      if (s.label === "above") ly = s.y - (s.y2 ? 40 : 32);
      else if (s.label === "right") { lx = s.x + 20; ly = s.y + 5; anchor = "start"; }
      else ly = bottom + 34;
      svg("text", { x: lx, y: ly, class: "label", "text-anchor": anchor }, g).textContent = r.title;
      if (s.id === pinStation) {
        const py = s.label === "above" ? ly - 30 : s.y - 34;
        const pin = svg("g", { class: "pin", "aria-hidden": "true" }, g);
        svg("rect", { x: s.x - 34, y: py - 12, width: 68, height: 22, rx: 11 }, pin);
        svg("path", { d: `M${s.x - 5} ${py + 9} L${s.x} ${py + 15} L${s.x + 5} ${py + 9} Z` }, pin);
        svg("text", { x: s.x, y: py - 0.5 }, pin).textContent = "지금 여기";
      }
      if (r.status === "running") {
        const tag = svg("g", { class: "tag" }, g);
        const tx = anchor === "start" ? lx + 34 : lx, ty = ly + 18;
        svg("rect", { x: tx - 30, y: ty - 9, width: 60, height: 18, rx: 9 }, tag);
        svg("text", { x: tx, y: ty + 0.5 }, tag).textContent = "진행 중";
      }
    });
    svg("g", { id: "route-marks" }, root);
    renderVLines();
    applyRouteMap();
  }

  /* ---------- articles ---------- */
  /* ---------- 연재: this week's post and the people who write ---------- */
  const postHref = (a) => a.url || `articles/${a.slug}.html`;
  const postLink = (a, placement, inner, cls = "") => `<a${cls ? ` class="${cls}"` : ""} href="${esc(postHref(a))}"${a.url ? ' target="_blank" rel="noopener"' : ""} data-event="read_post" data-event-params='${esc(JSON.stringify({ post: a.slug, placement }))}' data-post>${inner}</a>`;
  function mondayKey(t) {
    const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  /* a post pinned to this week, else one published in the last week, else the next in turn */
  function weeklyPost(list) {
    const pinned = list.find((a) => a.weekOf === mondayKey(Date.now()));
    if (pinned) return pinned;
    const fresh = list.filter((a) => (ageDays(`${a.date}T00:00:00`) ?? 99) <= 7).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (fresh) return fresh;
    const ordered = [...list].sort((a, b) => (a.date < b.date ? -1 : 1));
    return ordered[((weekIndex() % ordered.length) + ordered.length) % ordered.length];
  }
  /* posts dated in the future wait for their day (Korean time), so a series can be queued in one PR */
  const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const published = (a) => String(a.date || "") <= todayKST();
  function renderArticles() {
    const box = $("#post-box"), list = state.articles.filter(published);
    if (!box || !list.length) return;
    const pick = weeklyPost(list);
    const series = list.filter((a) => a.series && a.series === pick.series).sort((a, b) => (a.episode || 0) - (b.episode || 0));
    const byAuthor = list.filter((a) => a.author === pick.author);
    const info = builderInfo(pick.author), person = (state.people || []).find((p) => p.name === pick.author);
    const tier = person ? tierOf(person) : null;
    const about = info.intro || (person ? `${tenure(person)}. 프로젝트 ${person.projects}개를 열고 러너 ${fmt(person.runners)}명과 함께했습니다.` : "인과추론팀과 함께 글을 씁니다.");
    /* the series is already listed in the writer card, so the list holds everything else */
    const shown = new Set(series.length > 1 ? series : [pick]);
    const others = list.filter((a) => !shown.has(a)).sort((a, b) => (a.date < b.date ? 1 : -1));
    box.innerHTML = `<div class="post-grid">
      <article class="post-feature">
        <p class="post-k"><b>이번 주 포스트</b><span>${pick.series ? `${esc(pick.series)}${pick.episode ? ` · ${pick.episode}편` : ""}` : ""}</span></p>
        <h3>${postLink(pick, "weekly", esc(pick.title))}</h3>
        <p class="post-sum">${esc(pick.summary)}</p>
        <p class="post-meta">${esc(pick.author)} · ${dot(pick.date)}</p>
        ${postLink(pick, "weekly", "글 읽기", "btn")}
      </article>
      <aside class="author-card" aria-label="${esc(`작가 ${pick.author}`)}">
        <p class="post-k"><b>작가</b><span>연재 ${byAuthor.length}편</span></p>
        <div class="au-head">${avatarHTML(pick.author, "lg")}<div><b class="au-name">${esc(pick.author)}</b>${tier ? `<span class="au-tier">${tierMedal(person, 18)}${esc(tier.name)}</span>` : ""}</div></div>
        <p class="au-about">${esc(about)}</p>
        ${series.length > 1 ? `<ol class="au-series">${series.map((a) => `<li${a === pick ? ' aria-current="true"' : ""}>${postLink(a, "series", `<span class="n">${a.episode || ""}편</span><span class="t">${esc(a.title)}</span>`)}</li>`).join("")}</ol>` : ""}
        <p class="au-links">${person ? `<button type="button" class="btn ghost sm" data-person="${esc(person.name)}">${esc(pick.author)}의 Builder 이력</button>` : ""}</p>
      </aside>
    </div>
    ${others.length ? `<ul class="post-list">${others.map((a) => `<li>${postLink(a, "list", `<span class="pl-t">${esc(a.title)}</span><span class="pl-m">${esc(a.author)}${a.series ? ` · ${esc(a.series)}` : ""} · ${dot(a.date)}</span>`)}</li>`).join("")}</ul>` : ""}
    <p class="post-cta"><b>연재를 써 보세요.</b> 글 한 편을 PR로 올리면 다음 주 포스트가 될 수 있습니다. <a href="https://github.com/${ORG}/CausalInferenceLab.github.io/blob/main/CONTRIBUTING.md#연재-쓰기" target="_blank" rel="noopener">쓰는 방법</a></p>`;
    wireAvatars(box);
  }


  /* ---------- today's question (one a day, streak kept in this browser) ---------- */
  const DAILY_KEY = "cil-hub-daily";
  const dayNum = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
  const loadDaily = () => { try { return JSON.parse(localStorage.getItem(DAILY_KEY) || "{}"); } catch (e) { return {}; } };
  const saveDaily = (d) => { try { localStorage.setItem(DAILY_KEY, JSON.stringify(d)); } catch (e) { /* storage unavailable */ } };
  const DAILY_LABEL = { cause: "그렇게 말할 수 있다", corr: "상관까지만 말할 수 있다" };
  function renderDaily() {
    const pool = (state.daily && state.daily.questions) || [];
    const box = $("#daily-card");
    if (!pool.length || !box) return;
    const today = dayNum(), q = pool.at(today % pool.length), rec = loadDaily();
    const ans = rec.answers && rec.answers[today];
    const now = new Date();
    rec.streak = int(rec.streak); rec.best = int(rec.best);
    const streak = rec.last === today || rec.last === today - 1 ? rec.streak : 0;
    const head = `<div class="daily-head"><h2 id="daily-title">오늘의 한 문제</h2><p class="daily-date">${now.getMonth() + 1}월 ${now.getDate()}일 · 매일 바뀝니다</p>
      <p class="daily-warm"><span>2분 몸풀기</span><a href="game.html">상관일까 인과일까 · 10문제</a><a href="lab.html">교란 실험실</a></p>
      ${streak ? `<p class="daily-streak"><b>${streak}일</b> 연속${rec.best > streak ? ` · 최고 ${rec.best}일` : ""}</p>` : ""}</div>`;
    if (!ans) {
      box.innerHTML = `${head}<div class="daily-body">
        <p class="daily-q">${esc(q.text)}</p>
        <p class="daily-claim"><span>이렇게 말해도 될까요?</span>“${esc(q.claim)}”</p>
        <div class="daily-opts"><button type="button" data-daily="cause">${DAILY_LABEL.cause}</button><button type="button" data-daily="corr">${DAILY_LABEL.corr}</button></div></div>`;
      return;
    }
    box.innerHTML = `${head}<div class="daily-body">
      <p class="daily-q">${esc(q.text)}</p>
      <p class="daily-claim"><span>이렇게 말해도 될까요?</span>“${esc(q.claim)}”</p>
      <p class="daily-verdict ${ans.correct ? "ok" : "no"}">${ans.correct ? "맞았습니다" : "아쉽습니다"}<span>내 답: ${DAILY_LABEL[ans.pick] || ""} · 정답: ${DAILY_LABEL[q.answer]}</span></p>
      <p class="daily-why">${esc(q.why)}</p>
      <p class="daily-more"><a href="${esc(q.chapter.url)}" target="_blank" rel="noopener" data-event="read_chapter" data-event-params='${esc(JSON.stringify({ source: "daily", chapter: q.chapter.url.split("/").pop().slice(0, 2) }))}'>${esc(q.chapter.title)} 읽기</a></p>
      <p class="daily-next">자정에 새 문제가 열립니다.</p></div>`;
  }
  function answerDaily(pick) {
    const pool = (state.daily && state.daily.questions) || [];
    const today = dayNum(), q = pool.at(today % pool.length), rec = loadDaily();
    rec.answers = rec.answers || {};
    if (rec.answers[today]) return;
    const correct = pick === q.answer;
    rec.answers[today] = { pick, correct };
    Object.keys(rec.answers).map(Number).filter((k) => k < today - 40).forEach((k) => delete rec.answers[k]);
    rec.streak = rec.last === today - 1 ? (rec.streak || 0) + 1 : 1;
    rec.best = Math.max(rec.best || 0, rec.streak);
    rec.last = today;
    saveDaily(rec);
    track("daily_answer", { q: q.id, correct, streak: rec.streak });
    renderDaily();
  }

  /* ---------- start-point quiz (three questions to one route) ---------- */
  /* ---------- finish card (one level fully marked done) ---------- */
  const rideable = (r) => !r.kind || r.kind === "external";
  const levelOf = (id) => state.levels.find((l) => l.id === id);
  /* a material is a quest only on stages without action quests */
  /* repositories are no longer ticked by hand: a learning level's progress comes from the materials opened in its
     topics, so nothing is a hand-marked quest any more (kept for the stepRow and dialog code paths) */
  const isMaterialQuest = () => false;
  const passport = () => window.hubPassport || { stamps: [], has: () => false, count: () => 0 };
  const questDone = (q) => (q.topic ? topicStarted(q.repo) : q.action ? passport().has(q.repo) : state.ridden.has(q.repo));
  function levelDone(levelId) {
    const qs = questsOf(levelId);
    return qs.length > 0 && qs.every(questDone);
  }
  /* after the reader opened something here or came back from a material: progress, clears and stamps catch
     up; the level panel is redrawn only when its level has just been cleared */
  function refreshProgress() {
    const before = new Set(state.levels.filter((l) => levelDone(l.id)).map((l) => l.id));
    doneCheck = null;
    const after = state.levels.filter((l) => levelDone(l.id)).map((l) => l.id);
    after.filter((id) => !before.has(id)).forEach((id) => track("stage_clear", { level: id }));
    syncStageStamps();
    if (after.includes(state.level) && !before.has(state.level)) renderShelf();
    else { paintTopicProgress(); renderHud(); renderTestCard(); }
    renderWeek();
  }
  /* a cleared stage puts its stamp in the passport (once; stamps stay) */
  function syncStageStamps() {
    if (!window.hubStamp) return;
    state.levels.forEach((lv) => { if (levelDone(lv.id)) window.hubStamp(`stage_${lv.id}`); });
  }
  function drawCard(canvas, lv, items, name) {
    const W = 1200, H = 630, c = canvas.getContext("2d");
    canvas.width = W; canvas.height = H;
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#23276A"); g.addColorStop(0.5, "#333689"); g.addColorStop(1, "#6E68BC");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const glow = c.createRadialGradient(W * 0.86, H * 0.18, 0, W * 0.86, H * 0.18, 520);
    glow.addColorStop(0, "rgba(255,255,255,.18)"); glow.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = glow; c.fillRect(0, 0, W, H);
    const font = (w, px) => `${w} ${px}px "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
    c.fillStyle = "rgba(255,255,255,.82)"; c.font = font(600, 28);
    c.fillText("Causal Inference Hub · 가짜연구소 인과추론팀", 80, 110);
    c.fillStyle = "#fff"; c.font = font(800, 92);
    c.fillText(`${LV(lv.id)} 완주`, 80, 236);
    c.font = font(700, 44); c.fillText(lv.tier ? `${lv.tier} · ${lv.name}` : lv.name, 80, 300);
    c.fillStyle = "rgba(255,255,255,.86)"; c.font = font(500, 30);
    c.fillText(items.length && items[0].topic ? `“${lv.question}”의 주제 ${items.length}개를 모두 공부했습니다.` : items.length === 1 ? `“${lv.question}”에 답하는 자료를 마쳤습니다.` : `“${lv.question}”에 답하는 자료 ${items.length}개를 모두 마쳤습니다.`, 80, 362);
    c.font = font(500, 26); c.fillStyle = "rgba(255,255,255,.78)";
    items.slice(0, 3).forEach((r, i) => c.fillText(`· ${r.title}`, 80, 420 + i * 38));
    if (items.length > 3) c.fillText(`외 ${items.length - 3}개`, 80, 420 + 3 * 38);
    if (name) { c.fillStyle = "#fff"; c.font = font(700, 34); c.fillText(name, 80, H - 104); }
    c.fillStyle = "rgba(255,255,255,.7)"; c.font = font(500, 24);
    const d = new Date(), date = `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;
    c.fillText(`${date} · ${siteHost()}`, 80, H - 60);
    const mark = $(".banner-mark");
    if (mark && mark.complete && mark.naturalWidth) c.drawImage(mark, W - 300, 70, 210, 210);
  }
  function drawMedal(c, cx, cy, r, m, n) {
    const g = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, m.c[0]); g.addColorStop(1, m.c[1]);
    if (m.min) {
      const k = r / 26, top = cy - 56 * k, x = (v) => cx + (v - 32) * k, y = (v) => top + v * k;
      c.fillStyle = "#2A2E7A"; c.beginPath(); c.moveTo(x(15), y(0)); c.lineTo(x(30), y(0)); c.lineTo(x(38), y(32)); c.lineTo(x(23), y(32)); c.fill();
      c.fillStyle = "#A9A4F5"; c.beginPath(); c.moveTo(x(49), y(0)); c.lineTo(x(34), y(0)); c.lineTo(x(26), y(32)); c.lineTo(x(41), y(32)); c.fill();
    }
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "rgba(255,255,255,.6)"; c.lineWidth = r * 0.06; c.beginPath(); c.arc(cx, cy, r * 0.79, 0, Math.PI * 2); c.stroke();
    c.fillStyle = "rgba(255,255,255,.28)"; c.beginPath(); c.ellipse(cx - r * 0.35, cy - r * 0.45, r * 0.35, r * 0.19, -0.5, 0, Math.PI * 2); c.fill();
    if (!m.min) return;
    c.fillStyle = m.ink; c.textAlign = "center";
    c.font = `800 ${Math.round(r * 0.72)}px "Pretendard Variable", Pretendard, sans-serif`; c.fillText(String(n), cx, cy + r * 0.2);
    c.font = `700 ${Math.round(r * 0.28)}px "Pretendard Variable", Pretendard, sans-serif`; c.fillText("기수", cx, cy + r * 0.6);
    c.textAlign = "left";
  }
  function drawMedalCard(canvas, p) {
    const W = 1200, H = 630, c = canvas.getContext("2d"), t = tierOf(p), sp = specialsOf(p), info = builderInfo(p.name);
    canvas.width = W; canvas.height = H;
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#1C1F57"); g.addColorStop(0.55, "#333689"); g.addColorStop(1, "#6E68BC");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const glow = c.createRadialGradient(930, 300, 0, 930, 300, 360);
    glow.addColorStop(0, "rgba(255,255,255,.22)"); glow.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = glow; c.fillRect(0, 0, W, H);
    const font = (w, px) => `${w} ${px}px "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
    c.fillStyle = "rgba(255,255,255,.82)"; c.font = font(600, 26); c.fillText("Causal Inference Hub Builder · 가짜연구소 인과추론팀", 80, 104);
    c.fillStyle = "#FFD54A"; c.font = font(800, 34); c.fillText(t.name, 80, 186);
    c.fillStyle = "#fff"; c.font = font(800, 96); c.fillText(p.name, 80, 292);
    c.fillStyle = "rgba(255,255,255,.88)"; c.font = font(600, 30);
    c.fillText(`${tenure(p)}`, 80, 352);
    c.fillText(`프로젝트 ${p.projects}개 · 함께한 러너 ${fmt(p.runners)}명`, 80, 398);
    sp.forEach((m, i) => {
      const x = 80 + i * 300, y = 470;
      drawMedal(c, x + 22, y, 22, m);
      c.fillStyle = m.ink; c.font = font(800, 15); c.textAlign = "center"; c.fillText(m.id === "mentor" ? "20+" : "↑", x + 22, y + 6); c.textAlign = "left";
      c.fillStyle = "#fff"; c.font = font(700, 24); c.fillText(m.name, x + 56, y + 9);
    });
    c.fillStyle = "rgba(255,255,255,.7)"; c.font = font(500, 22);
    c.fillText(`${siteHost()}/builders/${info.slug || ""}`, 80, H - 56);
    drawMedal(c, 930, 330, 150, t, p.cohorts.length);
  }
  async function openMedalCard(name) {
    const p = (state.people || []).find((x) => x.name === name);
    if (!p) return;
    const info = builderInfo(name);
    track("medal_card_open", { builder: info.slug || name, tier: tierOf(p).id });
    $("#station-body").innerHTML = `<div class="station-band" data-line="${p.line}"></div>
      <button type="button" class="station-close" aria-label="닫기" data-close>${icons.close}</button>
      <div class="station-content" data-line="${p.line}">
        <button type="button" class="back-person" data-back-person="${esc(p.name)}">‹ ${esc(p.name)} 이력으로</button>
        <h2 id="station-title">${esc(p.name)} · ${esc(tierOf(p).name)} 메달 카드</h2>
        <canvas class="card-canvas" width="1200" height="630" role="img" aria-label="${esc(`${p.name} ${tierOf(p).name} 메달 카드`)}"></canvas>
        <p class="card-note">링크드인이나 블로그, 발표 자료에 올려 보세요. Builder 페이지 링크를 함께 붙이면 이력이 바로 열립니다.</p>
        <div class="links"><button type="button" class="btn" data-card-save="medal:${esc(info.slug || "builder")}">${navigator.canShare ? "이미지 저장·공유" : "이미지 저장"}</button>${info.slug ? `<button type="button" class="btn ghost" data-copy="${esc(shareUrl(`/builders/${info.slug}.html`, "medal_card"))}" data-share="builder">Builder 페이지 링크 복사</button>` : ""}</div>
      </div>`;
    showDialog();
    try { if (document.fonts) await document.fonts.load('800 96px "Pretendard Variable"'); } catch (e) { /* draw with fallback fonts */ }
    drawMedalCard($("#station-body .card-canvas"), p);
  }
  async function openCard(levelId) {
    const lv = state.levels.find((l) => l.id === levelId);
    if (!lv || !levelDone(levelId)) return;
    const items = questsOf(levelId);
    const next = state.levels[state.levels.indexOf(lv) + 1];
    track("finish_card_open", { level: levelId });
    $("#station-body").innerHTML = `<div class="station-band" data-line="main"></div>
      <button type="button" class="station-close" aria-label="닫기" data-close>${icons.close}</button>
      <div class="station-content" data-line="main">
        <h2 id="station-title">${LV(lv.id)} ${esc(lv.tier || lv.name)} 완주 카드</h2>
        <canvas class="card-canvas" width="1200" height="630" role="img" aria-label="${esc(`${LV(lv.id)} ${lv.tier || lv.name} 완주 카드`)}"></canvas>
        <label class="card-name">카드에 넣을 이름 (선택)<input type="text" maxlength="20" autocomplete="nickname" placeholder="예: 진수" data-card-name="${lv.id}"></label>
        <p class="card-note">이미지를 저장해 링크드인이나 블로그에 올려 보세요. 이름은 이 브라우저 밖으로 보내지 않고, 학습 진도는 이름 없이 방문 통계로만 집계합니다.</p>
        <div class="links"><button type="button" class="btn" data-card-save="${lv.id}">${navigator.canShare ? "이미지 저장·공유" : "이미지 저장"}</button><button type="button" class="btn ghost" data-copy="${esc(shareUrl("/", "finish_card"))}" data-share="finish_card">허브 링크 복사</button>${next ? `<button type="button" class="btn ghost" data-next-level="${next.id}">${LV(next.id)} 이어서 보기</button>` : ""}</div>
      </div>`;
    showDialog();
    try { if (document.fonts) await document.fonts.load('800 92px "Pretendard Variable"'); } catch (e) { /* draw with fallback fonts */ }
    const canvas = $("#station-body .card-canvas"), input = $("#station-body [data-card-name]");
    drawCard(canvas, lv, items, "");
    input.addEventListener("input", () => drawCard(canvas, lv, items, input.value.trim()));
  }
  function saveCard(levelId) {
    const canvas = $("#station-body .card-canvas");
    if (!canvas) return;
    const medal = levelId.startsWith("medal:"), content = medal ? "medal_card" : "finish_card";
    const name = medal ? `causal-inference-hub-builder-${levelId.slice(6)}.png` : `causal-inference-hub-${levelId}.png`;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = typeof File === "function" ? new File([blob], name, { type: "image/png" }) : null;
      /* phones: hand the image to the share sheet; elsewhere download it */
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: medal ? "Causal Inference Hub Builder 메달" : "Causal Inference Hub 완주 카드" }); track("share", { content, method: "share_sheet" }); return; } catch (e) { if (e && e.name === "AbortError") return; }
      }
      const a = document.createElement("a");
      a.download = name; a.href = URL.createObjectURL(blob);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      track("share", { content, method: "download" });
    }, "image/png");
  }

  /* ---------- station dialog ---------- */
  const dialog = () => $("#station-dialog");

  /* Reading progress from the web book (same origin): finished chapters and the last one opened. */
  function webbookProgress() {
    try {
      const read = JSON.parse(localStorage.getItem("cil-book-read") || "{}");
      const last = JSON.parse(localStorage.getItem("cil-book-last") || "null");
      const done = read && typeof read === "object" ? Object.keys(read).length : 0;
      const ok = last && /^[A-Za-z0-9-]+$/.test(last.slug || "");
      const total = ok && Number(last.total) > 0 ? Number(last.total) : 30;
      return done || ok ? { done: Math.min(done, total), total, last: ok ? { slug: last.slug, label: String(last.label || "") } : null } : null;
    } catch (e) { return null; }
  }

  function openStation(id, source, silent) {
    const r = state.repos.get(id);
    if (!r) return;
    const book = r.repo === "Causal-Inference-with-Python" && r.site ? webbookProgress() : null;
    state.openRepo = r;
    if (!silent) { track("open_repo", { repo: r.repo, level: r.level || "", source: source || "hub" }); if (source !== "deeplink") stamp("first_open"); }
    if (!silent && r.kind !== "paid") {
      state.recent = [{ id, t: Date.now() }, ...state.recent.filter((x) => x.id !== id)].slice(0, 6);
      saveRecent(); renderWeek();
    }
    const line = primaryLine(r);
    const lv = state.levels.find((l) => l.id === r.level);
    const lineTags = (r.lines || []).map((lid) => { const l = state.lines.get(lid); return `<span class="tag-line" data-line="${lid}"><span class="num" aria-hidden="true"></span>${esc(l.name)}</span>`; }).join("");
    const extraTag = r.kind === "paid" ? `<span class="status active">유료</span>` : statusLabel[r.status] ? `<span class="status ${r.status}">${statusLabel[r.status]}</span>` : "";
    const builders = (r.builders || []).map(nameLink).join(", ");
    const rows = [
      lv ? `<dt>단계</dt><dd>${LV(lv.id)} ${esc(lv.tier || lv.name)}: ${esc(lv.question)}</dd>` : "",
      r.kind === "paid" && r.type ? `<dt>형태</dt><dd>${esc(r.type)} · ${esc(r.meta || "")} · 한빛미디어</dd>` : "",
      r.kind === "paid" && r.credit ? `<dt>${r.type === "강의" ? "강사" : "만든 사람"}</dt><dd>${esc(r.credit)}</dd>` : "",
      builders ? `<dt>Builder</dt><dd>${builders}</dd>` : "",
      r.cohorts && r.cohorts.length ? `<dt>기수</dt><dd>${r.cohorts.join("·")}기</dd>` : "",
      statusText[r.status] ? `<dt>상태</dt><dd title="${esc(statusText[r.status].split(": ")[1] || "")}">${esc(statusText[r.status].split(": ")[0])}</dd>` : "",
      book ? `<dt>내 진도</dt><dd>${book.total}편 중 ${book.done}편 읽음</dd>` : "",
      r.kind ? "" : `<dt>스타</dt><dd>${fmt(r.stars || 0)}</dd>`,
      r.pushed ? `<dt>마지막 커밋</dt><dd>${dot(r.pushed.slice(0, 10))}</dd>` : ""
    ].join("");
    const links = r.kind
      ? r.links.map((l, i) => `<a class="btn${i ? " ghost" : ""}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join("")
      : book && book.last
        ? `<a class="btn" href="${esc(r.site.replace(/\/?$/, "/") + book.last.slug + ".html")}">이어 읽기${book.last.label ? ` · ${esc(book.last.label)}` : ""}</a><a class="btn ghost" href="${esc(repoUrl(r))}" target="_blank" rel="noopener">GitHub에서 보기</a>`
      : r.site && r.siteLabel
        ? `<a class="btn" href="${esc(r.site)}" target="_blank" rel="noopener">${esc(r.siteLabel)}</a><a class="btn ghost" href="${esc(repoUrl(r))}" target="_blank" rel="noopener">GitHub에서 보기</a>`
        : `<a class="btn" href="${esc(repoUrl(r))}" target="_blank" rel="noopener">GitHub에서 보기</a>${r.site ? `<a class="btn ghost" href="${esc(r.site)}" target="_blank" rel="noopener">사이트 열기</a>` : ""}`;
    const adjacent = r.kind === "paid" ? "" : (r.lines || []).map((lid) => {
      const ids = state.order.get(lid) || [];
      const i = ids.indexOf(r.repo);
      if (i < 0) return "";
      const prev = ids[i - 1] && state.repos.get(ids[i - 1]);
      const next = ids[i + 1] && state.repos.get(ids[i + 1]);
      const l = state.lines.get(lid);
      return `<div class="adjacent" data-line="${lid}">${prev ? `<button type="button" data-open="${esc(prev.repo)}">${esc(l.name)} 트랙 이전<b>${esc(prev.title)}</b></button>` : `<span></span>`}${next ? `<button type="button" class="next" data-open="${esc(next.repo)}">${esc(l.name)} 트랙 다음<b>${esc(next.title)}</b></button>` : `<span></span>`}</div>`;
    }).join("");
    const canRide = isMaterialQuest(r);
    const ridden = state.ridden.has(r.repo);
    $("#station-body").innerHTML = `
      <div class="station-band" data-line="${line}"></div>
      <button type="button" class="station-close" aria-label="닫기" data-close>${icons.close}</button>
      <div class="station-content" data-line="${line}">
        ${state.backTo ? `<button type="button" class="back-person" data-back-person="${esc(state.backTo)}">‹ ${esc(state.backTo)} 이력으로</button>` : ""}
        <div class="tags">${lineTags}${extraTag}</div>
        ${r.cover ? `<img class="station-art ${r.type === "도서" ? "book" : "wide"}" src="${esc(r.cover)}" alt="">` : ""}
        <h2 id="station-title">${esc(r.title)}</h2>
        ${r.kind ? "" : `<span class="repo">${ORG}/${esc(r.repo)}</span>`}
        <p>${esc(r.summary)}</p>
        ${rows ? `<dl>${rows}</dl>` : ""}
        <div class="links">${links}${r.kind === "paid" ? `<button type="button" class="btn ghost" data-goto="${esc(r.repo)}">커리큘럼에서 위치 보기</button>` : ""}</div>
        ${adjacent}
        ${canRide ? `<button type="button" class="ride" aria-pressed="${ridden}" data-ride="${esc(r.repo)}">${ridden ? "✓ 클리어" : "클리어 표시"}</button>` : ""}
        ${ridden && lv && levelDone(lv.id) ? `<div class="done-banner"><span><b>클리어 · ${LV(lv.id)} ${esc(lv.tier || lv.name)}</b> 퀘스트를 모두 마쳤습니다.</span><button type="button" class="btn sm" data-card="${lv.id}">완주 카드 만들기</button></div>` : ""}
      </div>`;
    const d = dialog();
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
    $("#station-body .station-close").focus();
  }

  /* tell people the map continues to the right when it is wider than the screen */
  function watchMapScroll() {
    const box = $("#map-scroll"), hint = $("#map-hint");
    if (!box) return;
    const update = () => {
      const more = box.scrollWidth - box.clientWidth > 4;
      hint.hidden = !more;
      box.classList.toggle("more", more && box.scrollLeft + box.clientWidth < box.scrollWidth - 4);
    };
    box.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    state.mapScroll = update;
    update();
  }
  function closeStation() { const d = dialog(); if (d.open) d.close(); }

  /* Deep links: #station=<repo> opens that entry, so other team sites (the web book, for one) can link straight to it. */
  const stationFromHash = () => {
    const m = location.hash.match(/^#station=(.+)$/);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return null; }
  };
  function openFromHash() {
    const id = stationFromHash();
    if (!id || !state.repos.has(id)) return;
    const r = state.repos.get(id);
    const lv = r.level && r.kind !== "paid" ? r.level : null;
    $("#curriculum").scrollIntoView({ behavior: "auto" });
    openStation(id, "deeplink");
    if (lv) dialog().addEventListener("close", () => gotoItem(id), { once: true });
  }

  function claimQuest(id) {
    const lv = state.levels.find((l) => (l.quests || []).includes(id));
    const before = lv ? levelDone(lv.id) : false;
    if (!window.hubStamp || !window.hubStamp(id)) return;
    track("mark_done", { quest: id, level: lv ? lv.id : "", done: true, source: "card" });
    if (lv && !before && levelDone(lv.id)) { track("stage_clear", { level: lv.id }); syncStageStamps(); }
  }
  /* a stamp from anywhere (passport dialog, a quest card) redraws the roadmap and keeps focus where it was */
  function onStamp() {
    const a = document.activeElement, key = a && (a.dataset.clear || a.dataset.questClaim);
    renderShelf(); renderMap(); renderWeek();
    if (key) { const b = $(`#shelf [data-clear="${CSS.escape(key)}"], #shelf [data-quest-claim="${CSS.escape(key)}"]`); if (b) b.focus(); }
    const goal = $("#shelf .lr-clear");
    if (goal && key) goal.classList.add("pop");
  }
  function toggleClear(id) {
    const was = state.level, stageWas = state.repos.get(id) && state.repos.get(id).level;
    const before = stageWas ? levelDone(stageWas) : false;
    if (state.ridden.has(id)) state.ridden.delete(id); else state.ridden.add(id);
    track("mark_done", { repo: id, level: stageWas || "", done: state.ridden.has(id), source: "card" });
    saveRidden();
    renderMap(); renderShelf(true); renderWeek();
    state.level = was;
    const btn = $(`#shelf [data-clear="${CSS.escape(id)}"]`);
    if (btn) btn.focus();
    if (stageWas && !before && levelDone(stageWas)) {
      track("stage_clear", { level: stageWas });
      syncStageStamps();
      const goal = $("#shelf .lr-clear");
      if (goal) { goal.classList.add("pop"); goal.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" }); }
    }
  }
  function toggleRide(id) {
    if (state.ridden.has(id)) state.ridden.delete(id); else state.ridden.add(id);
    const rr = state.repos.get(id);
    track("mark_done", { repo: id, level: (rr && rr.level) || "", done: state.ridden.has(id) });
    saveRidden();
    renderMap(); renderShelf(true); renderWeek();
    openStation(id, "dialog", true);
  }

  const sourceOf = (el) => (el.closest("#shelf") ? "shelf" : el.closest(".continue") ? "continue" : el.closest(".spot") ? "spotlight" : el.closest(".fresh") ? "fresh" : el.closest("#vlines") ? "map_list" : el.closest(".p-timeline, .p-repos") ? "builder_dialog" : el.closest("#station-body") ? "dialog" : el.closest("#roster, #top3") ? "contrib" : "hub");
  const joinTarget = (href) => (/discord/.test(href) ? "discord" : /Project-template/.test(href) ? "template" : /is%3Aissue|is:issue/.test(href) ? "issue" : /pseudo-lab\.com/.test(href) ? "runner" : "other");

  function wire() {
    /* a search from the hero or the topics section goes to the library page, which records the words it searched */
    document.addEventListener("submit", (e) => {
      const f = e.target.closest(".hero-search, .tp-search");
      /* the hub's question box is answered by Pseudo in place (helper.js sends helper_ask) */
      if (f && !f.matches("[data-pseudo-form]")) track("start_click", { target: "library_search", placement: f.classList.contains("hero-search") ? "hero" : "topics" });
    });
    document.addEventListener("click", (e) => {
      const fa = e.target.closest("#featured a");
      if (fa) track("click_featured", { repo: fa.dataset.repo || "" });
      const ja = e.target.closest(".footer-links a[href*='discord']");
      if (ja) track("click_join", { target: joinTarget(ja.getAttribute("href") || ""), source: "footer" });
      const sa = e.target.closest("#station-body .links a");
      if (sa && state.openRepo) track("click_outbound", { repo: state.openRepo.repo, kind: state.openRepo.kind === "paid" ? "paid" : /github\.com/.test(sa.href) ? "github" : "site" });
      const ep = e.target.closest("[data-ev-pick]");
      if (ep) { evPick(Number(ep.dataset.evPick)); return; }
      const ez = e.target.closest("[data-ev-zoom]");
      if (ez) { evZoom(Number(ez.dataset.evZoom), "thumb"); return; }
      const dpick = e.target.closest("[data-daily]");
      if (dpick) { answerDaily(dpick.dataset.daily); return; }
      const to = e.target.closest("[data-test-open]");
      if (to) { e.preventDefault(); openLevelTest(to.dataset.testOpen); return; }
      const tp = e.target.closest("[data-test-pick]");
      if (tp) { testPick(Number(tp.dataset.testPick)); return; }
      const ti = e.target.closest("[data-test-interest]");
      if (ti) { testInterest(ti.dataset.testInterest); return; }
      const fcd = e.target.closest("[data-forum-card]");
      if (fcd) { forumCard(levelOf(fcd.dataset.forumCard)); return; }
      if (e.target.closest("[data-forum-back]")) { renderTest(); return; }
      const sr = e.target.closest("[data-share-result]");
      if (sr) { shareResult(sr); return; }
      const tj = e.target.closest("[data-test-jump]");
      if (tj) { testJump(Number(tj.dataset.testJump)); return; }
      if (e.target.closest("[data-test-finish]")) { finishTest(); return; }
      if (e.target.closest("[data-sheet-close]")) { closeSheet(); return; }
      const gl = e.target.closest("[data-goto-level]");
      if (gl) {
        const fromTest = gl.hasAttribute("data-test-go");
        if (fromTest) { track("level_test_go", { level: gl.dataset.gotoLevel }); closeSheet(); }
        else track("select_level", { level: gl.dataset.gotoLevel, source: gl.hasAttribute("data-rail") ? "rail" : gl.dataset.gotoTopic ? "continue" : gl.dataset.stepNav ? `panel_${gl.dataset.stepNav}` : "level_card" });
        gotoLevel(gl.dataset.gotoLevel, fromTest ? "test" : "");
        if (gl.dataset.gotoTopic) {
          track("continue_click", { level: gl.dataset.gotoLevel, topic: gl.dataset.gotoTopic, target: "topic" });
          const row = $(`#shelf .lt[data-topic="${CSS.escape(gl.dataset.gotoTopic)}"]`);
          if (row) {
            const d = row.closest("details"); if (d) d.open = true;
            row.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
            const a = row.querySelector(".lt-t"); if (a) a.focus({ preventScroll: true });
          }
        }
        return;
      }
      const card = e.target.closest("[data-card]");
      if (card) { openCard(card.dataset.card); return; }
      const nl = e.target.closest("[data-next-level]");
      if (nl) { closeStation(); gotoLevel(nl.dataset.nextLevel); return; }
      const ext = e.target.closest("a[data-post][target=_blank]");
      if (ext) stamp("post");
      const fl = e.target.closest("[data-focus-line]");
      if (fl) { focusLine(fl.dataset.focusLine); return; }
      const tg = e.target.closest("[data-tab-go]");
      if (tg) { selectTab(tg.dataset.tabGo); $("#tab-map").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" }); track("open_map", { source: "tab_note" }); return; }
      const mc = e.target.closest("[data-medal-card]");
      if (mc) { openMedalCard(mc.dataset.medalCard); return; }
      const dl = e.target.closest("[data-card-save]");
      if (dl) { saveCard(dl.dataset.cardSave); return; }
      const clr = e.target.closest("[data-clear]");
      if (clr) { toggleClear(clr.dataset.clear); return; }
      const qc = e.target.closest("[data-quest-claim]");
      if (qc) { claimQuest(qc.dataset.questClaim); return; }
      const ride = e.target.closest("[data-ride]");
      if (ride) { toggleRide(ride.dataset.ride); return; }
      if (e.target.closest("[data-close]")) { closeStation(); return; }
      const person = e.target.closest("[data-person]");
      if (person) { openPerson(person.dataset.person, person.closest("#top3") ? "top3" : person.closest("#people-rail") ? "rail" : person.closest("#roster") ? "roster" : "hub"); return; }
      const go = e.target.closest("[data-goto]");
      if (go) { if (go.closest("#partner-list")) track("click_partner", { item: go.dataset.goto, action: "goto", placement: "hero" }); gotoItem(go.dataset.goto); return; }
      const open = e.target.closest("[data-open]");
      if (open) { e.preventDefault(); state.backTo = open.dataset.fromPerson || (open.closest(".p-repos") ? (state.lastPerson || null) : null); openStation(open.dataset.open, sourceOf(open)); }
      const back = e.target.closest("[data-back-person]");
      if (back) { openPerson(back.dataset.backPerson, "back"); return; }
    });
    dialog().addEventListener("click", (e) => { if (e.target === dialog()) closeStation(); });
    const sh = sheet();
    if (sh) {
      sh.addEventListener("click", (e) => { if (e.target === sh) closeSheet(); });
      /* answer with number keys inside the panel: 1–4 pick, 0 is "잘 모르겠어요" */
      sh.addEventListener("keydown", (e) => {
        if (test.done || e.altKey || e.ctrlKey || e.metaKey || !/^[0-9]$/.test(e.key)) return;
        const opts = [...sh.querySelectorAll(".quiz-opts button")];
        const b = e.key === "0" ? sh.querySelector(".lt-idk") : opts[Number(e.key) - 1];
        if (!b) return;
        e.preventDefault(); b.click();
      });
    }
    dialog().addEventListener("close", () => {
      state.backTo = null;
      if (stationFromHash()) history.replaceState(null, "", location.pathname + location.search);
    });
    window.addEventListener("hashchange", openFromHash);
    let t;
    const redrawSparks = () => document.querySelectorAll("#growth .tile").forEach((el, i) => { if (growthTiles[i] && growthTiles[i].series.length > 1) drawSpark(el, growthTiles[i]); });
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(redrawSparks, 120); });
    /* cohort labels are measured to decide which to show, so measure again once the web font is in */
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redrawSparks);
  }

  /* Highlight the nav item for the section in view. */
  let navCur = null;
  function paintNav() {
    document.querySelectorAll(".site-nav a[href^='#']").forEach((a) => {
      const href = a.getAttribute("href");
      const on = href === "#" + navCur;
      if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    });
  }
  function navSpy() {
    if (!("IntersectionObserver" in window)) return;
    /* the other stops are pages of their own: the line stops at the curriculum */
    const ids = ["curriculum"];
    const seen = new Map();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target.id, e.isIntersecting));
      navCur = ids.find((id) => seen.get(id)) || null;
      paintNav();
    }, { rootMargin: "-45% 0px -50% 0px" });
    ids.forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    /* the nav is a line through its stops: --p is how far down that line the reader is (0 to 1) */
    const nav = $(".site-nav");
    if (!nav) return;
    let queued = false;
    const update = () => {
      queued = false;
      const tops = ids.map((id) => document.getElementById(id)).filter((el) => el && !el.hidden).map((el) => el.getBoundingClientRect().top + scrollY);
      const y = scrollY + innerHeight * 0.45;
      let p = 0;
      tops.forEach((t, i) => { if (y >= t) p = i + (i + 1 < tops.length ? Math.min(1, (y - t) / (tops[i + 1] - t)) : 0); });
      nav.style.setProperty("--p", (p / Math.max(1, nav.querySelectorAll("a.stn").length - 1)).toFixed(3));
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    update();
  }

  function fail(err) {
    console.error(err);
    $("#curriculum .wrap").insertAdjacentHTML("afterbegin", `<p class="notice">데이터를 불러오지 못했습니다. 로컬에서 볼 때는 <code>python3 -m http.server</code>로 띄운 뒤 접속해 주세요.</p>`);
  }

  /* section_view: each section once per page view, when half of it (or most of the screen) is shown */
  function watchSections() {
    if (!("IntersectionObserver" in window)) return;
    const seen = new Set();
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      const id = en.target.id;
      if (!en.isIntersecting || seen.has(id)) return;
      seen.add(id); io.unobserve(en.target);
      track("section_view", { section: id });
    }), { threshold: [0.35] });
    ["curriculum", "topics", "contrib", "events", "posts", "join"].forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
  }
  async function init() {
    loadRidden(); loadRecent();
    wire();
    try { await load(); } catch (err) { fail(err); return; }
    renderGrowth();
    renderContrib();
    wireSyllabus(); renderShelf(); renderWeek(); revealSections();
    getJSON("data/topics.json").then((d) => { state.topicData = d; doneCheck = null; syncStageStamps(); renderShelf(); renderWeek(); }).catch(() => { /* the course shows without its topic order */ });
    /* a material opened here, or a chapter read in the web book in another tab, shows when the reader is back */
    document.addEventListener("hub:opened", refreshProgress);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshProgress(); });
    addEventListener("pageshow", (e) => { if (e.persisted) refreshProgress(); });
    document.addEventListener("hub:stamp", onStamp);
    syncStageStamps();
    const header = $(".site-header");
    const setHeader = () => { if (header) document.documentElement.style.setProperty("--header-h", `${header.offsetHeight}px`); };
    setHeader(); window.addEventListener("resize", setHeader);
    renderLegend(); renderMap(); wireTabs();
    renderFeatured(); renderStarts(); renderPartner(); renderEvents(); renderNextEvent(); renderHeaderEvent(); renderStages(); renderArticles(); renderDaily(); watchMapScroll();
    renderLoop(); loadActivity(); watchSections(); renderTopics();
    /* sections fill in after the data loads, so jump again once they have their height */
    if (/^#(contrib|events|reading|join)$/.test(location.hash)) requestAnimationFrame(() => { const el = $(location.hash); if (el) el.scrollIntoView(); });
    openFromHash();
    const qs = new URLSearchParams(location.search);
    if (location.hash === "#start" || qs.has("level") || qs.has("quiz")) openLevelTest("link");
    navSpy();
  }

  init();
})();
