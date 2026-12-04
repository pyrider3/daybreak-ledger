/* ==========================================================
   晨報 · 特效：付印开场 · 翻版转场 · 长按放大镜 · 墨水换版
   系统开了“减弱动态效果”时，只保留放大镜（无动画）
   ========================================================== */
(() => {
  "use strict";
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = (cls, html) => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html || ""; return d; };

  /* ---------- 付印开场：每期第一次打开放一次，点一下跳过 ---------- */
  document.addEventListener("paper:ready", (e) => {
    const { date, restored } = e.detail || {};
    const key = "morning:fx:intro";
    let seen = null;
    try { seen = localStorage.getItem(key); } catch { return; }
    if (calm() || restored || location.hash || location.search || seen === date) return;
    try { localStorage.setItem(key, date); } catch { return; }
    const [, m, d] = String(date).split("-");
    const box = el("fx-intro", `<div class="fx-stage"><div class="fx-roll"></div><div class="fx-slot"><div class="fx-paper"><small>The Daybreak Ledger</small><h1><span>晨</span><span>報</span></h1><hr><p>${+m} 月 ${+d} 日 · 今日付印</p><i></i><i></i><i></i><i></i><i></i></div></div><div class="fx-roll"></div></div><em>点一下跳过</em>`);
    box.setAttribute("aria-hidden", "true");
    document.body.appendChild(box);
    let gone = false;
    const close = () => { if (gone) return; gone = true; box.classList.add("out"); setTimeout(() => box.remove(), 450); };
    box.addEventListener("click", close);
    addEventListener("keydown", close, { once: true });
    setTimeout(close, 2100);
  });

  /* ---------- 翻版转场：点版面名，一页纸翻过去 ---------- */
  let turning = false;
  document.addEventListener("click", (e) => {
    const a = e.target.closest('.nav a[href^="#sec-"]');
    if (!a || calm() || e.metaKey || e.ctrlKey) return;
    const target = document.getElementById(a.getAttribute("href").slice(1));
    if (!target) return;
    e.preventDefault();
    if (turning) return;
    turning = true;
    const down = target.getBoundingClientRect().top > 0;
    const leaf = el("fx-leaf" + (down ? "" : " back"), `<div><b>${target.querySelector(".sec-no")?.textContent || ""}</b><span>${target.querySelector(".sec-name")?.textContent || ""}</span></div>`);
    document.body.appendChild(leaf);
    setTimeout(() => { // 纸盖住屏幕时换到目标版面
      const mini = document.getElementById("mini");
      scrollTo({ top: scrollY + target.getBoundingClientRect().top - (mini ? mini.offsetHeight : 0), behavior: "instant" });
      history.replaceState(null, "", a.getAttribute("href"));
    }, 330);
    setTimeout(() => { leaf.remove(); turning = false; }, 820);
  });

  /* ---------- 长按放大镜：标题、图片、单条新闻 ---------- */
  const PICK = ".blk h2, .blk h3, .blk h4, .blk .fig, .blk img, .blk [data-iid]";
  let timer = 0, start = null, lens = null, swallow = false;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const shut = () => { if (!lens) return; const l = lens; lens = null; l.classList.add("out"); setTimeout(() => l.remove(), calm() ? 0 : 220); };
  const open = (node) => {
    const item = node.closest("[data-iid]") || node;
    const copy = item.cloneNode(true);
    copy.querySelectorAll("button, script").forEach((x) => x.remove());
    copy.removeAttribute("id");
    const box = el("fx-lens", '<div class="fx-card"></div><em>点任意处放下</em>');
    box.setAttribute("role", "dialog");
    const card = box.firstChild;
    card.classList.add(item.matches(".fig, img") ? "pic" : "txt");
    const wrap = item.matches("li") ? document.createElement(item.parentElement.tagName) : null;
    if (wrap) { wrap.className = item.parentElement.className; wrap.appendChild(copy); card.appendChild(wrap); }
    else card.appendChild(copy);
    document.body.appendChild(box);
    lens = box;
    box.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); if (!swallow) shut(); });
    navigator.vibrate?.(12);
  };
  document.addEventListener("pointerdown", (e) => {
    swallow = false;
    if (lens || e.button > 0 || e.target.closest("button, input, textarea, .fx-lens")) return;
    const node = e.target.closest(PICK);
    if (!node) return;
    start = [e.clientX, e.clientY];
    cancel();
    timer = setTimeout(() => { swallow = true; open(node); }, 480);
  });
  document.addEventListener("pointermove", (e) => { if (timer && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 9) cancel(); }, { passive: true });
  ["pointerup", "pointercancel"].forEach((n) => document.addEventListener(n, () => { cancel(); if (swallow) setTimeout(() => (swallow = false), 350); }));
  addEventListener("scroll", cancel, { passive: true });
  // 长按松手时不要顺带触发链接或大图
  document.addEventListener("click", (e) => { if (swallow) { e.preventDefault(); e.stopImmediatePropagation(); swallow = false; } }, true);
  document.addEventListener("contextmenu", (e) => { if (lens || (swallow && e.target.closest(PICK))) e.preventDefault(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") shut(); });

  /* ---------- 墨水换版：从点的位置晕开 ---------- */
  let point = null;
  document.addEventListener("pointerdown", (e) => (point = [e.clientX, e.clientY]), true);
  document.addEventListener("keydown", () => (point = null), true);
  window.MorningFx = {
    ink(apply) {
      if (calm() || !document.startViewTransition) return apply();
      const [x, y] = point || [innerWidth - 30, 30];
      const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      const root = document.documentElement;
      root.classList.add("fx-ink");
      const vt = document.startViewTransition(apply);
      vt.ready.then(() => root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 650, easing: "cubic-bezier(.4, 0, .2, 1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
      vt.finished.finally(() => root.classList.remove("fx-ink"));
    },
  };
})();
