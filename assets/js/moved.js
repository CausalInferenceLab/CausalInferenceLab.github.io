/* For pages that only forward to a new address: the old blog's posts (data-to) and article.html#slug.
   Loaded in <head> so the reader goes on before anything is drawn. Campaign tags stay on the address, and
   the site the reader came from is kept for Google Analytics, which would otherwise see the hub itself. */
(() => {
  "use strict";
  const slug = decodeURIComponent(location.hash.slice(1));
  const to = document.currentScript.dataset.to || (/^[a-z0-9-]+$/.test(slug) ? `/articles/${slug}.html` : "/articles/");
  try {
    if (document.referrer && new URL(document.referrer).host !== location.host) sessionStorage.setItem("cil-hub-referrer", document.referrer);
  } catch (e) { /* storage off */ }
  location.replace(to + location.search);
})();
