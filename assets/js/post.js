/* Article pages: mark the section being read in the contents, and give the post stamp at the end. */
(() => {
  "use strict";
  const main = document.querySelector("main.post");
  if (!main || !("IntersectionObserver" in window)) return;
  const links = new Map([...main.querySelectorAll(".toc a")].map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
  const heads = [...main.querySelectorAll(".prose h2[id], .prose h3[id]")].filter((h) => links.has(h.id));
  if (heads.length) {
    let on = null, waiting = false;
    const mark = () => {
      waiting = false;
      const past = heads.filter((h) => h.getBoundingClientRect().top < 140);
      const now = past.length ? links.get(past[past.length - 1].id) : null;
      if (now === on) return;
      if (on) on.removeAttribute("aria-current");
      if (now) now.setAttribute("aria-current", "true");
      on = now;
    };
    addEventListener("scroll", () => { if (!waiting) { waiting = true; requestAnimationFrame(mark); } }, { passive: true });
    mark();
  }
  /* a tap on the folded contents goes to the section, so fold it again */
  const small = main.querySelector(".toc-small");
  if (small) small.addEventListener("click", (e) => { if (e.target.closest("a")) small.open = false; });
  /* the stamp is for reading to the end */
  const after = document.getElementById("article-after");
  if (after) {
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); if (window.hubStamp) window.hubStamp("post"); } });
    io.observe(after);
  }
})();
