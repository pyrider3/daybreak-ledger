/* ==========================================================
   晨報 · 影音版块：video / gallery / audio
   ========================================================== */
(window.MORNING_PLUGINS = window.MORNING_PLUGINS || []).push((H) => {
  "use strict";
  const { esc, md, pad2, kicker, bt, halftone, seeded } = H;
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const DATA = {};
  const safeId = (s) => String(s || "").replace(/[^A-Za-z0-9_-]/g, "");
  const httpsUrl = (u) => (/^https:\/\//i.test(u || "") ? u : "");
  const fmtT = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${pad2(s % 60)}`; };
  const parseT = (t) => String(t || "0").split(":").reduce((a, x) => a * 60 + (+x || 0), 0);
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>';

  const platformOf = (b) => (b.bilibili ? "bilibili" : b.youtube ? "YouTube" : b.embed ? "外链" : b.src ? "" : "");

  const blocks = {
    /* ---------------- 视频 ---------------- */
    video: {
      span: 8,
      render: (b, id) => {
        DATA[id] = b;
        const pf = platformOf(b);
        return `${kicker(b.kicker || "视频")}${b.title ? `<h3 class="${(b.span || 8) >= 8 ? "h1" : "h2"} vd-h">${md(b.title)}</h3>` : ""}${b.deck ? `<p class="deck sm">${md(b.deck)}</p>` : ""}<div class="vd" data-vd="${esc(id)}" style="--ar:${esc(b.ratio || "16 / 9")}"><button type="button" class="vd-cover" aria-label="播放视频">${halftone({ seed: b.title || id, ratio: b.ratio || "16 / 9", src: b.poster, color: b.color, label: b.label })}<span class="vd-play">${PLAY}</span>${b.duration ? `<span class="vd-dur">▶ ${esc(b.duration)}</span>` : ""}${pf ? `<span class="vd-src">${esc(pf)}</span>` : ""}</button></div>${b.caption || b.credit ? `<div class="vd-cap"><span>${md(b.caption || "")}</span>${b.credit ? `<em>${esc(b.credit)}</em>` : ""}</div>` : ""}`;
      },
    },

    /* ---------------- 图集 ---------------- */
    gallery: {
      span: 12,
      render: (b, id) => {
        DATA[id] = b;
        const items = b.items || [];
        return `${bt(b.title || "图集", b.en || `GALLERY · ${items.length} PHOTOS`)}<div class="gl ${esc(b.layout || "mosaic")}" data-gl="${esc(id)}" style="--n:${items.length}">${items.map((it, i) => `<button type="button" class="gl-it" data-gi="${i}" aria-label="查看大图${it.caption ? "：" + esc(it.caption) : ""}">${halftone({ seed: (it.caption || "") + i + id, src: it.src, color: it.color ?? b.color })}${it.caption ? `<span class="gl-cap">${md(it.caption)}</span>` : ""}<span class="gl-n">${pad2(i + 1)}</span><span class="gl-zoom" aria-hidden="true">⤢</span></button>`).join("")}</div>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`;
      },
    },

    /* ---------------- 音频 ---------------- */
    audio: {
      span: 4,
      render: (b, id) => {
        DATA[id] = b;
        const r = seeded(b.title || id);
        const bars = Array.from({ length: 56 }, (_, i) => 0.18 + 0.82 * Math.abs(Math.sin(i * 0.33 + r() * 1.8)) * (0.45 + r() * 0.55));
        return `${kicker(b.kicker || "收听")}<div class="au" data-au="${esc(id)}"><div class="au-top"><div class="au-art">${halftone({ seed: b.title || id, ratio: "1 / 1", src: b.cover, color: b.color })}</div><div class="au-meta"><small>${esc(b.show || "晨报播客")}${b.episode ? ` · ${esc(b.episode)}` : ""}</small><h3 class="h3">${md(b.title || "")}</h3>${b.deck ? `<p>${md(b.deck)}</p>` : ""}</div></div><div class="au-ctl"><button type="button" class="au-pp" aria-label="播放">${PLAY}</button><div class="au-wave" title="点击跳转">${bars.map((h) => `<i style="--h:${(h * 100).toFixed(0)}%"></i>`).join("")}</div></div><div class="au-bot"><span class="au-t"><b class="au-cur">0:00</b> / <span class="au-dur">${esc(b.duration || "--:--")}</span></span><button type="button" class="au-sp" title="倍速">1×</button></div>${(b.chapters || []).length ? `<ol class="au-ch">${b.chapters.map((c) => `<li><button type="button" data-at="${parseT(c.t)}"><time>${esc(c.t)}</time><span>${md(c.text)}</span></button></li>`).join("")}</ol>` : ""}${b.src ? `<audio preload="metadata" src="${esc(b.src)}"></audio>` : ""}</div>`;
      },
    },
  };

  /* ---------------- 大图浏览（lightbox） ---------------- */
  let LB = null;
  const lbShow = (i) => {
    const items = LB.items, n = items.length;
    i = ((i % n) + n) % n; LB.idx = i;
    const it = items[i];
    LB.querySelector(".lbx-img").innerHTML = it.src ? `<img src="${esc(it.src)}" alt="${esc(it.alt || it.caption || "")}">` : halftone({ seed: (it.caption || "") + i + LB.gid, ratio: "3 / 2" });
    LB.querySelector(".lbx-c").innerHTML = md(it.caption || "");
    LB.querySelector(".lbx-i").textContent = `${pad2(i + 1)} / ${pad2(n)}${it.credit ? " · " + it.credit : ""}`;
  };
  const lbClose = () => { if (!LB) return; LB.hidden = true; document.body.classList.remove("lbx-open"); if (LB.from) LB.from.focus({ preventScroll: true }); };
  const lbOpen = (gid, i, from) => {
    if (!LB) {
      LB = document.createElement("div");
      LB.className = "lbx"; LB.hidden = true; LB.setAttribute("role", "dialog"); LB.setAttribute("aria-label", "大图浏览");
      LB.innerHTML = `<button type="button" class="lbx-x" data-lb="x" aria-label="关闭">✕</button><button type="button" class="lbx-a l" data-lb="p" aria-label="上一张">‹</button><figure><div class="lbx-img"></div><figcaption><span class="lbx-c"></span><em class="lbx-i"></em></figcaption></figure><button type="button" class="lbx-a r" data-lb="n" aria-label="下一张">›</button>`;
      document.body.appendChild(LB);
      LB.addEventListener("click", (e) => {
        const a = e.target.closest("[data-lb]");
        if (a) a.dataset.lb === "x" ? lbClose() : lbShow(LB.idx + (a.dataset.lb === "n" ? 1 : -1));
        else if (e.target === LB || e.target.classList.contains("lbx-img")) lbClose();
      });
      // 浮层打开时接管键盘，避免触发 J/K/X 等阅读快捷键
      document.addEventListener("keydown", (e) => {
        if (!LB || LB.hidden) return;
        const k = e.key;
        if (k === "Escape") lbClose();
        else if (k === "ArrowRight" || k === "j" || k === " ") lbShow(LB.idx + 1);
        else if (k === "ArrowLeft" || k === "k") lbShow(LB.idx - 1);
        e.preventDefault(); e.stopImmediatePropagation();
      }, true);
    }
    LB.items = DATA[gid].items || []; LB.gid = gid; LB.from = from;
    lbShow(i);
    LB.hidden = false; document.body.classList.add("lbx-open");
    LB.querySelector(".lbx-x").focus({ preventScroll: true });
  };

  /* ---------------- 初始化 ---------------- */
  const init = (root) => {
    // 音频播放器
    $$(".au", root).forEach((box) => {
      const au = box.querySelector("audio"), bars = $$(".au-wave i", box), pp = box.querySelector(".au-pp");
      const paint = () => {
        const p = au && au.duration ? au.currentTime / au.duration : 0;
        const k = Math.round(p * bars.length);
        bars.forEach((x, i) => x.classList.toggle("on", i < k));
        box.querySelector(".au-cur").textContent = fmtT(au ? au.currentTime : 0);
        $$(".au-ch button", box).forEach((c, i, all) => { const t = +c.dataset.at, nx = all[i + 1] ? +all[i + 1].dataset.at : Infinity; c.classList.toggle("now", !!au && au.currentTime >= t && au.currentTime < nx && (au.currentTime > 0 || !au.paused)); });
      };
      if (!au) return;
      au.addEventListener("loadedmetadata", () => { box.querySelector(".au-dur").textContent = fmtT(au.duration); });
      au.addEventListener("timeupdate", paint);
      au.addEventListener("play", () => { box.classList.add("playing"); pp.innerHTML = PAUSE; pp.setAttribute("aria-label", "暂停"); $$("audio").forEach((o) => o !== au && o.pause()); });
      au.addEventListener("pause", () => { box.classList.remove("playing"); pp.innerHTML = PLAY; pp.setAttribute("aria-label", "播放"); });
      au.addEventListener("ended", () => { au.currentTime = 0; paint(); });
    });

    root.addEventListener("click", (e) => {
      const t = e.target;
      // 视频：点击封面才加载播放器
      const cover = t.closest(".vd-cover");
      if (cover) {
        const vd = cover.closest(".vd"), b = DATA[vd.dataset.vd];
        let html = "";
        if (b.src) html = `<video src="${esc(b.src)}" controls autoplay playsinline${b.poster ? ` poster="${esc(b.poster)}"` : ""}></video>`;
        else if (safeId(b.bilibili)) html = `<iframe src="https://player.bilibili.com/player.html?bvid=${safeId(b.bilibili)}&autoplay=1&high_quality=1&danmaku=0" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
        else if (safeId(b.youtube)) html = `<iframe src="https://www.youtube-nocookie.com/embed/${safeId(b.youtube)}?autoplay=1&rel=0" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
        else if (httpsUrl(b.embed)) html = `<iframe src="${esc(b.embed)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
        if (!html) { H.toast("这条视频还没有提供地址"); return; }
        $$("audio").forEach((o) => o.pause());
        vd.classList.add("playing"); vd.innerHTML = html;
        return;
      }
      // 图集
      const gi = t.closest(".gl-it");
      if (gi) { lbOpen(gi.closest(".gl").dataset.gl, +gi.dataset.gi, gi); return; }
      // 音频
      const box = t.closest(".au");
      if (box) {
        const au = box.querySelector("audio");
        if (!au) { if (t.closest("button,.au-wave")) H.toast("这条音频还没有提供地址"); return; }
        if (t.closest(".au-pp")) { au.paused ? au.play() : au.pause(); return; }
        const sp = t.closest(".au-sp");
        if (sp) { const R = [1, 1.25, 1.5, 2, 0.75], n = R[(R.indexOf(au.playbackRate) + 1) % R.length]; au.playbackRate = n; sp.textContent = n + "×"; return; }
        const wave = t.closest(".au-wave");
        if (wave && au.duration) { const r = wave.getBoundingClientRect(); au.currentTime = ((e.clientX - r.left) / r.width) * au.duration; if (au.paused) au.play(); return; }
        const ch = t.closest(".au-ch button");
        if (ch) { au.currentTime = +ch.dataset.at; au.play(); }
      }
    });
  };

  return { blocks, init };
});
