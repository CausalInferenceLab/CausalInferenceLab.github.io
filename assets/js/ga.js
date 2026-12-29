/* Google Analytics 4 for every page of the hub: the hub's own property. Local previews are not
   counted. Incoming utm_* (from shared links or other team sites) reach GA through page_location
   and are then removed from the address bar so the URL people copy stays clean. */
(() => {
  /* The hub reports to its own stream, G-CS9K0E86LR, in the hub's GA4 property, through its own Google tag.
     (Until November 2026 the hub loaded the web book's tag, G-BEBVKYH8HL, which sent every page to both the
     web book's property and the hub's first stream, G-C5V0X2SGD3. That stream now only keeps the history.) */
  const ID = "G-CS9K0E86LR";
  /* counted on the live hub only: its github.io address and the pseudo-lab.com address it can move to */
  if (["causalinferencelab.github.io", "causalinference.pseudo-lab.com"].includes(location.hostname)) {
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    const cfg = { page_location: location.href, allow_google_signals: false, allow_ad_personalization_signals: false };
    /* a visit that came through an old address (moved.js): report the site it really came from */
    try {
      const from = sessionStorage.getItem("cil-hub-referrer");
      if (from) { cfg.page_referrer = from; sessionStorage.removeItem("cil-hub-referrer"); }
    } catch (e) { /* storage off */ }
    window.gtag("config", ID, cfg);
  }
  try {
    const u = new URL(location.href);
    const drop = [...u.searchParams.keys()].filter((k) => k.startsWith("utm_"));
    /* keep where this visit came from for the rest of the tab's session (the hub's forum mode reads it) */
    if (drop.length) {
      try { sessionStorage.setItem("cil-hub-landing", JSON.stringify(Object.fromEntries(drop.map((k) => [k.slice(4), u.searchParams.get(k)])))); } catch (e) { /* storage off */ }
      window.hubLanding = Object.fromEntries(drop.map((k) => [k.slice(4), u.searchParams.get(k)]));
      drop.forEach((k) => u.searchParams.delete(k));
      history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    }
  } catch (e) { /* old browsers keep the URL as it is */ }
})();
