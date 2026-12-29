/* Event layer for every page. Events go to GA4 when it is installed (gtag or dataLayer) and are
   dropped otherwise, so the code can ship before the measurement ID. Names follow the event
   dictionary in the PM doc; keep them in snake_case and the params flat. */
(() => {
  "use strict";
  /* the hub's own address for links people copy and share: wherever the live hub is served (github.io, or
     the pseudo-lab.com address it can move to); a local preview shares links to the live hub */
  const LIVE = ["causalinferencelab.github.io", "causalinference.pseudo-lab.com"];
  const SITE = LIVE.includes(location.hostname) ? location.origin : "https://causalinferencelab.github.io";
  window.hubSite = SITE;
  window.hubTrack = (name, params = {}) => {
    try {
      if (typeof window.gtag === "function") window.gtag("event", name, params);
      else if (Array.isArray(window.dataLayer)) window.dataLayer.push({ event: name, ...params });
      if (window.HUB_DEBUG) console.debug("[hub]", name, params);
    } catch (e) { /* never let measurement break the page */ }
  };
  /* Links people share carry utm tags so shared visits can be counted. */
  window.hubShareUrl = (path, medium) => `${SITE}${path}${path.includes("?") ? "&" : "?"}utm_source=share&utm_medium=${encodeURIComponent(medium)}`;
  window.hubCopy = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const t = document.createElement("textarea"); t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      t.remove(); return ok;
    }
  };
  /* Materials opened from the curriculum or the library (links marked data-opened), kept in this browser
     only, so a topic can show how many of its materials the reader has opened. Nothing is sent anywhere. */
  const OPENED_KEY = "cil-hub-opened";
  window.hubOpened = () => {
    try { const v = JSON.parse(localStorage.getItem(OPENED_KEY) || "[]"); return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []); } catch (e) { return new Set(); }
  };
  const markOpened = (e) => {
    if (e.type === "auxclick" && e.button !== 1) return;
    const a = e.target.closest("a[data-opened]");
    if (!a) return;
    const url = a.getAttribute("href");
    try {
      const seen = window.hubOpened();
      if (!seen.has(url)) localStorage.setItem(OPENED_KEY, JSON.stringify([url, ...seen].slice(0, 500)));
    } catch (err) { return; }
    /* after the click has done its navigation, so a page redraw never swallows it */
    setTimeout(() => document.dispatchEvent(new CustomEvent("hub:opened", { detail: { url } })), 0);
  };
  document.addEventListener("click", markOpened);
  document.addEventListener("auxclick", markOpened);
  /* Any element with data-event sends that event on click; data-event-params holds flat JSON. */
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-event]");
    if (!el) return;
    let params = {};
    try { params = JSON.parse(el.dataset.eventParams || "{}"); } catch (err) { params = {}; }
    window.hubTrack(el.dataset.event, params);
  });
  /* Profile photos that fail to load leave the initial underneath (no inline onerror, so a CSP can forbid inline handlers). */
  document.addEventListener("error", (e) => { const t = e.target; if (t && t.tagName === "IMG" && t.hasAttribute("data-fallback")) t.remove(); }, true);
  /* Buttons with data-copy copy their value and confirm in place. */
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    const ok = await window.hubCopy(b.dataset.copy);
    const label = b.dataset.label || b.textContent;
    b.dataset.label = label;
    b.textContent = ok ? "복사했습니다" : "복사하지 못했습니다";
    setTimeout(() => { b.textContent = label; }, 1600);
    if (ok && b.dataset.share) window.hubTrack("share", { content: b.dataset.share, method: "copy" });
  });
})();

/* Links to the team's other sites on this domain (the web book, causal-studio, ccwr, ...): add utm_*
   so that site's GA sees the visit came from the hub and from which spot, open them in the same tab
   unless the reader asked for a new one, and send webbook_click or team_site_click. */
(() => {
  "use strict";
  /* every page at the root and every folder the hub publishes; anything else on this domain is another team site */
  const HUB_PATHS = /^\/(?:$|[\w-]+\.(?:html|xml|txt)$|(?:assets|data|articles|topics|posts|builders|badges)\/)/;
  const WEBBOOK = "Causal-Inference-with-Python";
  const LIVE_HOSTS = ["causalinferencelab.github.io", "causalinference.pseudo-lab.com"];
  const SPOTS = [
    ["#featured", "featured"], [".hb-wide", "hanbit_banner"], [".hb", "partner"], ["#station-dialog", "station"], ["#daily", "daily"], ["#news", "news"], ["#passport-dialog", "passport"],
    ["#shelf, #week, .spot", "curriculum"], [".gm", "game"], [".lab", "lab"], [".lib", "library"], ["#topics", "topics"], [".bp", "builder_page"],
    [".post-related, .reader, .prose", "article"], ["#lt-sheet", "level_test"], [".site-footer", "footer"], [".hp", "helper"], [".banner", "banner"]
  ];
  function teamSite(a) {
    let u;
    try { u = new URL(a.href, location.href); } catch (e) { return null; }
    if (u.origin !== location.origin || HUB_PATHS.test(u.pathname)) return null;
    const site = u.pathname.split("/")[1];
    return site ? { url: u, site } : null;
  }
  const placement = (a) => (SPOTS.find(([sel]) => a.closest(sel)) || [null, "other"])[1];
  function decorate(e) {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    const t = teamSite(a);
    if (!t) return;
    const where = placement(a), u = t.url;
    if (!u.searchParams.has("utm_source")) {
      u.searchParams.set("utm_source", "hub");
      u.searchParams.set("utm_medium", "referral");
      u.searchParams.set("utm_campaign", "crosslink");
      u.searchParams.set("utm_content", where);
      a.href = u.toString();
    }
    if (e.type === "click" && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) a.removeAttribute("target");
    window.hubTrack(t.site === WEBBOOK ? "webbook_click" : "team_site_click", { site: t.site, placement: where, link_url: u.origin + u.pathname });
  }
  document.addEventListener("click", decorate, true);
  document.addEventListener("auxclick", decorate, true);

  /* open_material: one event whenever a reader opens something to learn from, wherever it sits on the page.
     The hub's north star (weekly readers who opened at least one material) counts this event alone; the
     older events above stay for the reports built on them. A material is a link that goes to the team's
     other sites (web book, Causal Studio, ...), a hub post, a video, a notebook, or a file or folder in a
     team repository. A repository's front page, its star badge and the hub's own forms are not materials. */
  const KIND = [
    [(u) => u.origin === location.origin && /^\/articles\/[\w-]+\.html$/.test(u.pathname), "post"],
    /* the team's sites, on this host or written with either live address (data still uses github.io) */
    [(u) => (u.origin === location.origin || LIVE_HOSTS.includes(u.hostname)) && !HUB_PATHS.test(u.pathname) && !!u.pathname.split("/")[1], "team_site"],
    [(u) => u.hostname === "youtu.be" || (/(^|\.)youtube\.com$/.test(u.hostname) && /^\/(watch|playlist|shorts|live)\b/.test(u.pathname)), "video"],
    [(u) => /(^|\.)youtube\.com$/.test(u.hostname), "channel"],
    [(u) => u.hostname === "colab.research.google.com", "notebook"],
    [(u) => u.hostname === "github.com" && /^\/CausalInferenceLab\/[^/]+\/(blob|tree)\//.test(u.pathname) && !/\/CausalInferenceLab\.github\.io\//.test(u.pathname), "repo_file"]
  ];
  function material(e) {
    if (e.type === "auxclick" && e.button !== 1) return;
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.closest(".site-header, header.hdr") || a.matches(".gh")) return;
    let u;
    try { u = new URL(a.href, location.href); } catch (err) { return; }
    /* a link marked data-material is a material even when it is a repository's front page (the hero's list) */
    const k = KIND.find(([test]) => test(u)) || (a.hasAttribute("data-material") ? [null, "repo"] : null);
    if (!k) return;
    const v = k[1] === "video" && u.searchParams.get("v");
    window.hubTrack("open_material", { source: placement(a), kind: k[1], link_url: u.origin + u.pathname + (v ? `?v=${v}` : "") });
  }
  document.addEventListener("click", material, true);
  document.addEventListener("auxclick", material, true);

  /* Links to Hanbit Media (the team's book and lecture): tag them so Hanbit's own analytics can see
     the visit came from the hub, and send one click_partner per click, the same way everywhere.
     The partner report counts click_partner by item and placement. */
  const PARTNER = /(^|\.)hanbit\.co\.kr$/;
  const PARTNER_ITEMS = [["B6208936856", "paid-book"], ["C0781073345", "paid-lecture"], ["/channel/", "channel-h"]];
  const PARTNER_SPOT = { partner: "hero", station: "curriculum" };
  function partner(e) {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || (e.type === "auxclick" && e.button !== 1)) return;
    let u;
    try { u = new URL(a.href, location.href); } catch (err) { return; }
    if (!PARTNER.test(u.hostname)) return;
    const spot = placement(a), where = PARTNER_SPOT[spot] || spot;
    if (!u.searchParams.has("utm_source")) {
      u.searchParams.set("utm_source", "causalinference_hub");
      u.searchParams.set("utm_medium", "referral");
      u.searchParams.set("utm_campaign", "hub");
      u.searchParams.set("utm_content", where);
      a.href = u.toString();
    }
    const item = (PARTNER_ITEMS.find(([id]) => u.href.includes(id)) || [null, "other"])[1];
    window.hubTrack("click_partner", { item, action: "out", placement: where });
  }
  document.addEventListener("click", partner, true);
  document.addEventListener("auxclick", partner, true);
})();
