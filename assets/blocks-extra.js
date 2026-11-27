/* ==========================================================
   晨報 · 扩展版块（26 种）
   以插件形式注册到 app.js：window.MORNING_PLUGINS.push(fn)
   fn(H) 返回 { blocks: { type: { span, cls?, render(b, id) } }, init(root) }
   ========================================================== */
(window.MORNING_PLUGINS = window.MORNING_PLUGINS || []).push((H) => {
  "use strict";
  const { esc, md, paras, pad2, store, KEY, fmtChg, seeded, spark, kicker, bt, byline, halftone, E, day } = H;
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const DATA = {}; // 交互版块的数据：id → block
  let uidN = 0;
  const uid = () => "x" + ++uidN;
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const num = (v, d = 2) => Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const sum = (a) => a.reduce((x, y) => x + (+y || 0), 0);
  const signed = (v, d = 2) => (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v), d);
  const cls3 = (v) => (v > 0 ? "up" : v < 0 ? "down" : "flat");

  /* ---------- 漫画人物 ---------- */
  const HAIR = [
    '<path class="f" d="M11 22 Q11 3 30 4 Q49 3 49 22 Q45 11 30 12 Q17 11 11 22Z"/>',
    '<circle class="f" cx="30" cy="2.5" r="6"/><path class="f" d="M11 22 Q13 5 30 5 Q47 5 49 22 Q41 13 30 13 Q19 13 11 22Z"/>',
    '<path class="f" d="M12 18 L15 5 L21 11 L25 1 L31 10 L36 1 L39 11 L45 5 L48 18 Q30 9 12 18Z"/>',
    '<path class="f" d="M10 26 Q8 4 30 4 Q52 4 50 26 L46 26 Q46 12 30 12 Q14 12 14 26Z"/>',
  ];
  const EYES = {
    def: '<circle class="f" cx="23.5" cy="22" r="2.1"/><circle class="f" cx="36.5" cy="22" r="2.1"/>',
    surprised: '<circle cx="23.5" cy="21" r="3.2"/><circle cx="36.5" cy="21" r="3.2"/><circle class="f" cx="23.5" cy="21" r="1.2"/><circle class="f" cx="36.5" cy="21" r="1.2"/>',
    sleepy: '<path d="M20 22 h7 M33 22 h7"/>',
    happy: '<path d="M20.5 23 Q23.5 19 26.5 23 M33.5 23 Q36.5 19 39.5 23"/>',
  };
  const MOUTH = {
    happy: '<path d="M22 30 Q30 38 38 30"/>',
    sad: '<path d="M23 35 Q30 29 37 35"/>',
    surprised: '<ellipse cx="30" cy="33" rx="3.4" ry="4.4"/>',
    neutral: '<path d="M24 32 H36"/>',
    angry: '<path d="M23 34 Q30 30 37 34"/><path d="M19 15.5 L27 18.5 M41 15.5 L33 18.5"/>',
    smug: '<path d="M24 32 Q32 35 38 29"/>',
    sleepy: '<path d="M26 32 Q30 34 34 32"/><text x="44" y="10" class="zz">z</text>',
  };
  const person = (mood = "neutral", look = 0) => {
    const eyes = EYES[mood] || EYES.def;
    return `<svg class="ch ch${look % 4}" viewBox="0 0 60 92" aria-hidden="true"><path class="bd" d="M7 92 Q7 52 30 50 Q53 52 53 92Z"/><circle class="hd" cx="30" cy="25" r="19"/>${HAIR[look % HAIR.length]}<g class="ft">${eyes}${MOUTH[mood] || MOUTH.neutral}</g>${mood === "happy" ? '<circle class="blush" cx="18" cy="30" r="3"/><circle class="blush" cx="42" cy="30" r="3"/>' : ""}</svg>`;
  };
  const panelBg = (seed) => {
    const r = seeded(seed);
    return `radial-gradient(${(40 + r() * 40) | 0}% ${(40 + r() * 40) | 0}% at ${(r() * 100) | 0}% ${(r() * 60) | 0}%, rgba(0,0,0,.9), transparent 70%)`;
  };

  /* ---------- 地图（world-atlas 陆地轮廓，无国界线） ---------- */
  const REGIONS = {
    china: [73, 16, 136, 54], world: [-168, -56, 190, 80], asia: [60, -10, 150, 56], eastasia: [98, 18, 146, 46],
    europe: [-12, 34, 42, 66], usa: [-126, 23, -66, 50], japan: [128, 30, 146, 46], beijing: [115.4, 39.4, 117.5, 41.1],
  };
  const topoCache = {};
  const loadLand = (res) => (topoCache[res] ||= fetch(`https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-${res}.json`).then((r) => r.json()));
  const landPath = (topo, P, bbox) => {
    const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
    const arcs = topo.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
    const polys = (g) => (g.type === "GeometryCollection" ? g.geometries.flatMap(polys) : g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : []);
    const [x0, y0, x1, y1] = bbox, m = 4;
    let d = "";
    polys(topo.objects.land).forEach((poly) => poly.forEach((ringIdx) => {
      const pts = [];
      ringIdx.forEach((i) => { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; pts.push(...(pts.length ? a.slice(1) : a)); });
      let inView = false;
      for (const [lo, la] of pts) if (lo > x0 - m && lo < x1 + m && la > y0 - m && la < y1 + m) { inView = true; break; }
      if (!inView) return;
      d += pts.map(([lo, la], j) => { const [x, y] = P(lo, la); return (j ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1); }).join("") + "Z";
    }));
    return d;
  };
  const drawMap = (el, b) => {
    const bbox = Array.isArray(b.region) ? b.region : REGIONS[b.region] || REGIONS.china;
    const [x0, y0, x1, y1] = bbox;
    const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180) || 1;
    const W = 1000, s = W / ((x1 - x0) * k), Hh = Math.round((y1 - y0) * s);
    const P = (lon, lat) => [(lon - x0) * k * s, (y1 - lat) * s];
    const id = uid();
    const pts = b.points || [];
    const vals = pts.map((p) => +p.value).filter((v) => !isNaN(v));
    const mx = Math.max(...vals.map(Math.abs), 1);
    let grat = "";
    const step = x1 - x0 > 120 ? 30 : x1 - x0 > 30 ? 10 : 1;
    for (let lo = Math.ceil(x0 / step) * step; lo <= x1; lo += step) { const [x] = P(lo, 0); grat += `M${x.toFixed(1)} 0V${Hh}`; }
    for (let la = Math.ceil(y0 / step) * step; la <= y1; la += step) { const [, y] = P(0, la); grat += `M0 ${y.toFixed(1)}H${W}`; }
    const ptsSvg = pts.map((p, i) => {
      const [x, y] = P(+p.lon, +p.lat);
      const v = +p.value, r = isNaN(v) ? 7 : 6 + 16 * Math.sqrt(Math.abs(v) / mx);
      const anchor = p.align === "left" ? "end" : "start", dx = p.align === "left" ? -(r + 6) : r + 6;
      return `<g class="mp-pt ${p.hot ? "hot" : ""} ${v < 0 ? "neg" : ""}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" style="--d:${(i * 0.12).toFixed(2)}s">${p.hot ? `<circle class="pulse" r="${r}"/>` : ""}<circle class="dot" r="${r.toFixed(1)}"/><text x="${dx}" y="-2" text-anchor="${anchor}">${esc(p.name)}</text>${p.label ? `<text class="v" x="${dx}" y="20" text-anchor="${anchor}">${esc(p.label)}</text>` : ""}</g>`;
    }).join("");
    el.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(b.title || "地图")}"><defs><pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.5" class="pd"/></pattern></defs><path class="grat" d="${grat}"/><g class="land" data-fill="url(#${id})"></g>${(b.routes || []).map((r) => { const [ax, ay] = P(r.from[0], r.from[1]), [bx, by] = P(r.to[0], r.to[1]); const cx = (ax + bx) / 2, cy = Math.min(ay, by) - Math.hypot(bx - ax, by - ay) * 0.25; return `<path class="route" d="M${ax} ${ay} Q${cx} ${cy} ${bx} ${by}"/>`; }).join("")}${ptsSvg}</svg>`;
    const res = x1 - x0 > 150 ? "110m" : "50m";
    loadLand(res).then((topo) => {
      const g = el.querySelector(".land");
      g.innerHTML = `<path d="${landPath(topo, P, bbox)}" fill="${g.dataset.fill}"/>`;
      el.classList.add("ready");
    }).catch(() => el.classList.add("offline"));
  };

  /* ---------- 月相 ---------- */
  const SYN = 29.530588853;
  const moonOf = (date) => {
    const age = ((((date - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % SYN) + SYN) % SYN;
    const p = age / SYN, illum = (1 - Math.cos(2 * Math.PI * p)) / 2;
    const names = ["新月", "蛾眉月", "上弦月", "盈凸月", "满月", "亏凸月", "下弦月", "残月"];
    return { age, p, illum, name: names[Math.floor(((p + 1 / 16) % 1) * 8)] };
  };
  const moonSvg = ({ p }, r = 34) => {
    const k = Math.cos(2 * Math.PI * p), rx = Math.abs(k) * r, wax = p < 0.5;
    const outer = `M0 ${-r} A${r} ${r} 0 0 ${wax ? 1 : 0} 0 ${r}`;
    const sweep = wax ? (k > 0 ? 0 : 1) : (k > 0 ? 1 : 0);
    const lit = `${outer} A${rx.toFixed(2)} ${r} 0 0 ${sweep} 0 ${-r}Z`;
    return `<svg class="moon" viewBox="${-r - 2} ${-r - 2} ${2 * r + 4} ${2 * r + 4}" aria-hidden="true"><circle class="m-dark" r="${r}"/><path class="m-lit" d="${lit}"/><circle class="m-rim" r="${r}"/></svg>`;
  };
  const toMin = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };

  /* ---------- 填字游戏 ---------- */
  const parseCw = (b) => {
    const g = (b.grid || []).map((row) => [...row]);
    const Hn = g.length, Wn = Math.max(...g.map((r) => r.length));
    const blk = (r, c) => r < 0 || c < 0 || r >= Hn || c >= Wn || !g[r][c] || g[r][c] === "#";
    const nums = {}, across = [], down = [];
    let n = 0;
    for (let r = 0; r < Hn; r++) for (let c = 0; c < Wn; c++) {
      if (blk(r, c)) continue;
      const a = blk(r, c - 1) && !blk(r, c + 1), d = blk(r - 1, c) && !blk(r + 1, c);
      if (a || d) nums[r + "," + c] = ++n;
      if (a) { let l = 0; while (!blk(r, c + l)) l++; across.push({ n, r, c, len: l }); }
      if (d) { let l = 0; while (!blk(r + l, c)) l++; down.push({ n, r, c, len: l }); }
    }
    return { g, Hn, Wn, blk, nums, across, down };
  };

  /* ---------- 版块渲染 ---------- */
  const blocks = {
    /* ===== 报纸经典 ===== */
    comic: {
      span: 12,
      render: (b) => `${bt(b.title || "每日漫画", b.en || "COMIC STRIP")}<div class="cm">${(b.panels || []).map((p, i) => `
        <div class="cm-p" style="--m:${panelBg((b.title || "") + i)}">
          ${p.caption ? `<div class="cm-cap">${md(p.caption)}</div>` : ""}
          ${p.sfx ? `<div class="cm-sfx">${esc(p.sfx)}</div>` : ""}
          <div class="cm-stage">${(p.chars || []).map((c, j) => `<div class="cm-ch">${c.say ? `<div class="cm-bub${c.shout ? " shout" : ""}${c.think ? " think" : ""}">${md(c.say)}</div>` : ""}${person(c.mood, c.look ?? j)}</div>`).join("")}</div>
          <span class="cm-n">${i + 1}</span>
        </div>`).join("")}</div>${b.byline ? `<div class="byline"><span>画 / ${esc(b.byline)}</span></div>` : ""}`,
    },

    versus: {
      span: 12,
      render: (b) => {
        const L = b.left || {}, Rr = b.right || {};
        const lv = +L.votes || 0, rv = +Rr.votes || 0, pct = lv + rv ? (lv / (lv + rv)) * 100 : 50;
        const side = (x, c) => `<div class="vs-s ${c}"><div class="vs-lab">${esc(x.label || "")}</div><h4>${md(x.title || "")}</h4><ul>${(x.points || []).map((p) => `<li>${md(p)}</li>`).join("")}</ul></div>`;
        return `${kicker(b.kicker || "正反方")}${b.title ? `<h3 class="h1 vs-q">${md(b.title)}</h3>` : ""}<div class="vs">${side(L, "l")}<div class="vs-mid"><span>VS</span></div>${side(Rr, "r")}</div>${lv + rv ? `<div class="vs-bar"><i style="--w:${pct.toFixed(1)}%"></i><span>${esc(L.label)} ${pct.toFixed(0)}%</span><span>${(100 - pct).toFixed(0)}% ${esc(Rr.label)}</span></div>` : ""}${b.verdict ? `<p class="tip">${md(b.verdict)}</p>` : ""}`;
      },
    },

    memoriam: {
      span: 4,
      render: (b) => `<div class="mem"><div class="mem-lab">${esc(b.label || "纪 念")}</div><div class="mem-pic">${halftone({ seed: b.name, ratio: "3 / 4", ...(b.image || {}) })}</div><h3>${esc(b.name)}</h3><div class="mem-yr">${esc(b.years || "")}</div>${b.role ? `<div class="mem-role">${esc(b.role)}</div>` : ""}<p class="mem-tx">${md(b.text || "")}</p>${b.quote ? `<blockquote>“${md(b.quote)}”</blockquote>` : ""}</div>`,
    },

    correction: {
      span: 4,
      render: (b) => `${bt(b.title || "更正与说明", b.en || "CORRECTIONS")}<ul class="crr">${(b.items || []).map((it) => { const o = typeof it === "string" ? { text: it } : it; return `<li>${o.ref ? `<b>${esc(o.ref)}</b>` : ""}${md(o.text)}</li>`; }).join("")}</ul><p class="note">${md(b.note || "本报对差错深表歉意。")}</p>`,
    },

    letters: {
      span: 5,
      render: (b) => `${bt(b.title || "读者来信", b.en || "LETTERS")}<div class="lt">${(b.items || []).map((it) => `<div class="lt-it"><p class="lt-b">${md(it.text)}</p><div class="lt-from">—— ${esc(it.from || "一位读者")}${it.city ? ` · ${esc(it.city)}` : ""}</div>${it.reply ? `<div class="lt-re"><b>编辑回复</b>${md(it.reply)}</div>` : ""}</div>`).join("")}</div>`,
    },

    /* ===== 数据可视化 ===== */
    map: {
      span: 8,
      render: (b, id) => { DATA[id] = b; return `${bt(b.title || "地图", b.en || "MAP")}<div class="mp" data-map="${esc(id)}"></div>${b.legend || b.note ? `<p class="note">${md(b.legend || b.note)}</p>` : ""}`; },
    },

    heatmap: {
      span: 12,
      render: (b) => {
        const vals = (b.values || []).map((v) => +v || 0), n = vals.length;
        if (!n) return bt(b.title || "热力日历", "HEATMAP");
        const end = new Date(E.date + "T00:00:00"), start = new Date(end - (n - 1) * 864e5);
        const off = (start.getDay() + 6) % 7, cols = Math.ceil((off + n) / 7);
        const mx = Math.max(...vals, 1), C = 13, G = 3, top = 18, left = 22;
        let cells = "", months = "", lastM = -1;
        vals.forEach((v, i) => {
          const idx = off + i, c = Math.floor(idx / 7), r = idx % 7, d = new Date(start.getTime() + i * 864e5);
          const lv = v <= 0 ? 0 : Math.min(4, Math.ceil((v / mx) * 4));
          cells += `<rect class="l${lv}" x="${left + c * (C + G)}" y="${top + r * (C + G)}" width="${C}" height="${C}" rx="2"><title>${d.getMonth() + 1}月${d.getDate()}日：${v}${esc(b.unit || "")}</title></rect>`;
          if (d.getMonth() !== lastM && r <= 1) { lastM = d.getMonth(); months += `<text x="${left + c * (C + G)}" y="11">${d.getMonth() + 1}月</text>`; }
        });
        const wk = ["一", "", "三", "", "五", "", ""].map((t, r) => (t ? `<text x="0" y="${top + r * (C + G) + 10}">${t}</text>` : "")).join("");
        let streak = 0; for (let i = n - 1; i >= 0 && vals[i] > 0; i--) streak++;
        const active = vals.filter((v) => v > 0).length;
        const W = left + cols * (C + G), Hh = top + 7 * (C + G);
        return `${bt(b.title || "热力日历", b.en || "HEATMAP")}<div class="hm-stats"><div><b>${num(sum(vals), 0)}</b>${esc(b.unit || "")} 累计</div><div><b>${active}</b>天 活跃</div><div><b>${streak}</b>天 连续</div><div><b>${num(mx, 0)}</b>${esc(b.unit || "")} 单日最高</div></div><div class="hm-wrap"><svg class="hm" viewBox="0 0 ${W} ${Hh}" style="min-width:${Math.min(W, 720)}px">${months}${wk}${cells}</svg></div><div class="hm-leg"><span>少</span>${[0, 1, 2, 3, 4].map((l) => `<svg viewBox="0 0 12 12"><rect class="l${l}" width="12" height="12" rx="2"/></svg>`).join("")}<span>多</span>${b.note ? `<em>${md(b.note)}</em>` : ""}</div>`;
      },
    },

    donut: {
      span: 4,
      render: (b) => {
        const items = b.items || [], tot = sum(items.map((i) => i.value)) || 1, R = 42, C = 2 * Math.PI * R;
        let acc = 0;
        const segs = items.map((it, i) => { const len = ((+it.value || 0) / tot) * C; const s = `<circle class="sg c${i % 6}" r="${R}" cx="60" cy="60" style="--d:${Math.max(0, len - 1.2).toFixed(2)};--o:${(-acc).toFixed(2)};--dl:${(i * 0.12).toFixed(2)}s"/>`; acc += len; return s; }).join("");
        return `${bt(b.title || "构成", b.en || "BREAKDOWN")}<div class="dn"><div class="dn-c"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="dn-bg" r="${R}" cx="60" cy="60"/><g transform="rotate(-90 60 60)">${segs}</g></svg><div class="dn-t"><b>${esc(b.center ?? num(tot, 0))}</b><small>${esc(b.centerLabel || b.unit || "合计")}</small></div></div><ul class="dn-l">${items.map((it, i) => `<li><i class="c${i % 6}"></i><span>${esc(it.label)}</span><b>${((it.value / tot) * 100).toFixed(0)}%</b></li>`).join("")}</ul></div>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`;
      },
    },

    linechart: {
      span: 8,
      render: (b) => {
        const S = b.series || [], labels = b.labels || [];
        const all = S.flatMap((s) => s.values || []).map(Number);
        if (!all.length) return bt(b.title || "走势", "CHART");
        const n = Math.max(...S.map((s) => (s.values || []).length));
        let mn = Math.min(...all), mx = Math.max(...all);
        const padv = (mx - mn) * 0.12 || 1; mn -= padv; mx += padv;
        const W = 640, Hh = 250, l = 46, r = 18, t = 18, bo = 30;
        const X = (i) => l + (i / Math.max(1, n - 1)) * (W - l - r), Y = (v) => t + (1 - (v - mn) / (mx - mn)) * (Hh - t - bo);
        const ticks = 4, tk = [];
        for (let i = 0; i <= ticks; i++) tk.push(mn + ((mx - mn) * i) / ticks);
        const dp = Math.abs(mx - mn) < 10 ? 1 : 0;
        const grid = tk.map((v) => `<line x1="${l}" x2="${W - r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${l - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${num(v, dp)}</text>`).join("");
        const every = Math.ceil(labels.length / 8) || 1;
        const xl = labels.map((lb, i) => (i % every === 0 || i === labels.length - 1 ? `<text x="${X(i).toFixed(1)}" y="${Hh - 8}" text-anchor="middle">${esc(lb)}</text>` : "")).join("");
        const lines = S.map((s, si) => {
          const v = (s.values || []).map(Number);
          const d = v.map((y, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(y).toFixed(1)).join("");
          const last = v.length - 1;
          return `${si === 0 ? `<path class="lc-area" d="${d}L${X(last).toFixed(1)} ${Hh - bo}L${X(0).toFixed(1)} ${Hh - bo}Z"/>` : ""}<path class="lc-l s${si}" pathLength="1" d="${d}"/><circle class="lc-dot s${si}" cx="${X(last).toFixed(1)}" cy="${Y(v[last]).toFixed(1)}" r="4"/><text class="lc-end s${si}" x="${(X(last) - 8).toFixed(1)}" y="${(Y(v[last]) - 10).toFixed(1)}" text-anchor="end">${num(v[last], dp)}</text>`;
        }).join("");
        const ann = (b.annotations || []).map((a) => {
          const s = S[a.series || 0] || S[0], v = +(s.values || [])[a.i];
          if (isNaN(v)) return "";
          const x = X(a.i), y = Y(v), up = y > Hh / 2;
          return `<g class="lc-ann"><line x1="${x}" x2="${x}" y1="${t}" y2="${Hh - bo}"/><circle cx="${x}" cy="${y}" r="5"/><text x="${x + 8}" y="${up ? y - 14 : y + 22}">${esc(a.text)}</text></g>`;
        }).join("");
        return `${bt(b.title || "走势", b.unit ? `单位：${b.unit}` : b.en || "CHART")}${S.length > 1 ? `<div class="lc-leg">${S.map((s, i) => `<span class="s${i}"><i></i>${esc(s.name)}</span>`).join("")}</div>` : ""}<svg class="lc" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(b.title || "")}"><g class="lc-g">${grid}</g><g class="lc-x">${xl}</g>${lines}${ann}</svg>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`;
      },
    },

    ranking: {
      span: 4,
      render: (b) => `${bt(b.title || "排行榜", b.en || "RANKING")}<ol class="rkl">${(b.items || []).map((it, i) => {
        const r = i + 1, mv = it.prev == null ? null : it.prev - r;
        const tag = mv == null ? '<span class="mv new">NEW</span>' : mv > 0 ? `<span class="mv up">▲${mv}</span>` : mv < 0 ? `<span class="mv down">▼${-mv}</span>` : '<span class="mv flat">—</span>';
        return `<li><span class="rk-n">${r}</span>${tag}<span class="rk-t">${md(it.name)}${it.note ? `<small>${esc(it.note)}</small>` : ""}</span><span class="rk-v">${esc(it.value ?? "")}</span></li>`;
      }).join("")}</ol>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`,
    },

    meter: {
      span: 4,
      render: (b) => {
        const items = b.items || [];
        const pc = (it) => Math.max(0, Math.min(100, ((+it.value || 0) / (+it.max || 100)) * 100));
        let gauge = "";
        if (b.gauge && items[0]) {
          const g = items[0], p = pc(g);
          gauge = `<div class="gg"><svg viewBox="0 0 140 82" aria-hidden="true"><path class="gg-bg" d="M12 74 A58 58 0 0 1 128 74" pathLength="100"/><path class="gg-fg" d="M12 74 A58 58 0 0 1 128 74" pathLength="100" style="--p:${p.toFixed(1)}"/>${[0, 25, 50, 75, 100].map((t) => { const a = Math.PI * (1 - t / 100); return `<line x1="${70 + 50 * Math.cos(a)}" y1="${74 - 50 * Math.sin(a)}" x2="${70 + 44 * Math.cos(a)}" y2="${74 - 44 * Math.sin(a)}"/>`; }).join("")}</svg><div class="gg-t"><b data-count="${esc(String(g.value))}">${esc(String(g.value))}</b><small>/ ${esc(g.max)} ${esc(g.unit || "")}</small><span>${esc(g.label)}</span></div></div>`;
        }
        const rest = b.gauge ? items.slice(1) : items;
        return `${bt(b.title || "进度", b.en || "PROGRESS")}${gauge}${rest.map((it) => { const p = pc(it); return `<div class="mt ${p >= 100 ? "full" : ""}"><div class="mt-top"><span>${esc(it.label)}</span><b>${esc(it.value)}<small> / ${esc(it.max)} ${esc(it.unit || "")}</small></b></div><div class="mt-bar"><i style="--w:${p.toFixed(1)}%"></i></div><div class="mt-ft"><span>${md(it.note || "")}</span><em>${p.toFixed(0)}%</em></div></div>`; }).join("")}`;
      },
    },

    /* ===== 互动 ===== */
    quiz: {
      span: 4,
      render: (b, id) => { DATA[id] = b; return `${kicker(b.kicker || "每日一题")}<h3 class="h2 qz-q">${md(b.question)}</h3><ol class="qz" data-qz="${esc(id)}">${(b.options || []).map((o, i) => `<li><button type="button" data-qi="${i}"><span class="qz-l">${"ABCDEF"[i]}</span><span>${md(o)}</span><em></em></button></li>`).join("")}</ol><div class="qz-ex" hidden><b>解析</b>${md(b.explain || "")}</div>`; },
    },

    poll: {
      span: 4,
      render: (b, id) => { DATA[id] = b; return `${bt(b.title || "今日投票", b.en || "POLL")}<h3 class="h3 pl-q">${md(b.question)}</h3><div class="pl" data-pl="${esc(id)}">${(b.options || []).map((o, i) => `<button type="button" class="pl-o" data-pi="${i}"><i class="pl-bar"></i><span class="pl-t">${md(o.text ?? o)}</span><span class="pl-p"></span></button>`).join("")}</div><p class="note pl-n">点选一项查看结果 · 你的选择仅保存在本机</p>`; },
    },

    flashcard: {
      span: 4,
      render: (b, id) => {
        DATA[id] = b;
        const c = (b.cards || [])[0] || {};
        return `${bt(b.title || "记忆卡片", b.en || "FLASHCARDS")}<div class="fc" data-fc="${esc(id)}" data-i="0"><button type="button" class="fc-card" aria-label="翻面"><span class="fc-f fc-front"><em>正面</em><b>${md(c.front || "")}</b>${c.hint ? `<small>${md(c.hint)}</small>` : ""}</span><span class="fc-f fc-back"><em>背面</em><b>${md(c.back || "")}</b></span></button><div class="fc-nav"><button type="button" data-fc="prev" aria-label="上一张">←</button><span class="fc-i">1 / ${(b.cards || []).length}</span><button type="button" data-fc="next" aria-label="下一张">→</button></div></div>`;
      },
    },

    crossword: {
      span: 6,
      render: (b, id) => {
        DATA[id] = b;
        const P = parseCw(b);
        const cells = [];
        for (let r = 0; r < P.Hn; r++) for (let c = 0; c < P.Wn; c++) {
          if (P.blk(r, c)) cells.push('<span class="cw-b"></span>');
          else { const n = P.nums[r + "," + c]; cells.push(`<label class="cw-c">${n ? `<sup>${n}</sup>` : ""}<input data-r="${r}" data-c="${c}" autocomplete="off" aria-label="第${r + 1}行第${c + 1}列"></label>`); }
        }
        const clues = (list, txt) => list.map((w, i) => `<li><b>${w.n}</b>${md((txt || [])[i] || "")}<small>（${w.len}字）</small></li>`).join("");
        return `${bt(b.title || "填字游戏", b.en || "CROSSWORD")}<div class="cw" data-cw="${esc(id)}"><div class="cw-g" style="--cols:${P.Wn}">${cells.join("")}</div><div class="cw-cl"><h5>横向 →</h5><ol>${clues(P.across, b.across)}</ol><h5>纵向 ↓</h5><ol>${clues(P.down, b.down)}</ol><div class="cw-act"><button type="button" data-cw="check">检查</button><button type="button" data-cw="reveal">揭晓</button><button type="button" data-cw="clear">清空</button></div><p class="cw-msg" aria-live="polite"></p></div></div>`;
      },
    },

    /* ===== 生活 ===== */
    sky: {
      span: 4,
      render: (b) => {
        const m = moonOf(new Date(E.date + "T12:00:00"));
        const sr = toMin(b.sunrise || "06:30"), ss = toMin(b.sunset || "17:30"), now = toMin(b.now || E.updated || "07:00");
        const f = Math.max(0, Math.min(1, (now - sr) / (ss - sr)));
        const a = Math.PI * (1 - f), cx = 110 - 90 * Math.cos(Math.PI * f), cy = 100 - 90 * Math.sin(Math.PI * f);
        const len = ss - sr;
        return `${bt(b.title || "今日天象", b.en || "SKY")}<div class="sk-sun"><svg viewBox="0 0 220 122" aria-hidden="true"><path class="sk-arc" d="M20 100 A90 90 0 0 1 200 100"/><path class="sk-done" d="M20 100 A90 90 0 0 1 200 100" pathLength="1" style="--f:${f.toFixed(3)}"/><line class="sk-hz" x1="4" x2="216" y1="100" y2="100"/><circle class="sk-s" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="8"/><text x="20" y="116" text-anchor="middle">${esc(b.sunrise || "")}</text><text x="200" y="116" text-anchor="middle">${esc(b.sunset || "")}</text><text class="sk-len" x="110" y="80" text-anchor="middle">昼长 ${Math.floor(len / 60)}时${pad2(len % 60)}分</text></svg><div class="sk-lab"><span>日出</span><span>日落</span></div></div><div class="sk-moon">${moonSvg(m)}<div><b>${m.name}</b><small>照亮 ${(m.illum * 100).toFixed(0)}% · 月龄 ${m.age.toFixed(1)} 天</small>${b.moonrise ? `<small>月出 ${esc(b.moonrise)}${b.moonset ? ` · 月落 ${esc(b.moonset)}` : ""}</small>` : ""}</div></div>${(b.events || []).length ? `<ul class="sk-ev">${b.events.map((e) => `<li><time>${esc(e.time || "")}</time>${md(e.text)}</li>`).join("")}</ul>` : ""}${b.tip ? `<p class="tip">${md(b.tip)}</p>` : ""}`;
      },
    },

    recipe: {
      span: 7,
      render: (b, id) => {
        const got = store.get(KEY + ":rc:" + id, []);
        return `${kicker(b.kicker || "今日食谱")}<h3 class="h1">${md(b.title)}</h3>${b.deck ? `<p class="deck sm">${md(b.deck)}</p>` : ""}<div class="rc-meta">${[["用时", b.time], ["份量", b.servings], ["难度", b.difficulty], ["热量", b.calories]].filter((x) => x[1]).map(([k, v]) => `<div><b>${esc(v)}</b>${k}</div>`).join("")}</div><div class="rc"><div><h5>食材</h5><ul class="rc-ing" data-rc="${esc(id)}">${(b.ingredients || []).map((x, i) => `<li data-i="${i}" class="${got.includes(i) ? "done" : ""}"><span class="box"></span><span>${esc(x.name ?? x)}</span><em>${esc(x.amount || "")}</em></li>`).join("")}</ul></div><div><h5>步骤</h5><ol class="rc-st">${(b.steps || []).map((s) => `<li>${md(s)}</li>`).join("")}</ol></div></div>${b.tip ? `<p class="tip">${md(b.tip)}</p>` : ""}`;
      },
    },

    review: {
      span: 4,
      render: (b) => {
        const stars = (v) => Array.from({ length: 5 }, (_, i) => `<i class="${v >= i + 1 ? "on" : v >= i + 0.5 ? "half" : ""}">★</i>`).join("");
        return `${bt(b.title || "看点什么", b.en || "REVIEWS")}<div class="rv">${(b.items || []).map((it) => `<div class="rv-it"><div class="rv-po">${halftone({ seed: it.title, ratio: "2 / 3", label: it.kind, ...(it.image || {}) })}<b>${esc(it.title)}</b></div><div class="rv-m"><h4>${esc(it.title)}${it.year ? `<small>${esc(it.year)}</small>` : ""}</h4><div class="rv-st">${stars(+it.rating || 0)}<span>${esc(it.rating ?? "")}</span></div><p>${md(it.verdict || "")}</p>${(it.tags || []).length ? `<div class="rv-tg">${it.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}</div></div>`).join("")}</div>`;
      },
    },

    watchlist: {
      span: 8,
      render: (b) => {
        const cur = b.currency || "¥";
        const rows = (b.items || []).map((it) => {
          const price = +it.price, cost = +it.cost, qty = +it.qty || 0, chg = +it.change || 0;
          const mv = price * qty, pnl = (price - cost) * qty, pnlPct = cost ? (price / cost - 1) * 100 : 0, dayAmt = mv - mv / (1 + chg / 100);
          return { it, price, cost, qty, chg, mv, pnl, pnlPct, dayAmt };
        });
        const T = { mv: sum(rows.map((r) => r.mv)), pnl: sum(rows.map((r) => r.pnl)), day: sum(rows.map((r) => r.dayAmt)) };
        const c = (v) => fmtChg(v);
        return `${bt(b.title || "我的自选", b.en || "WATCHLIST")}<div class="wl-sum"><div><small>总市值</small><b>${cur}${num(T.mv, 0)}</b></div><div><small>今日盈亏</small><b class="${cls3(T.day)}">${signed(T.day, 0)}</b></div><div><small>持仓盈亏</small><b class="${cls3(T.pnl)}">${signed(T.pnl, 0)}</b></div></div><div class="tbl-wrap"><table class="tbl wl"><thead><tr><th>名称</th><th class="num">现价</th><th class="num">持仓</th><th class="num">成本</th><th class="num">市值</th><th class="num">盈亏</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${esc(r.it.name)}</b><small>${esc(r.it.code || "")}</small></td><td class="num">${num(r.price)}<em class="${c(r.chg).cls}">${c(r.chg).txt}</em></td><td class="num">${num(r.qty, 0)}</td><td class="num">${num(r.cost)}</td><td class="num">${num(r.mv, 0)}</td><td class="num ${cls3(r.pnl)}">${signed(r.pnl, 0)}<em>${signed(r.pnlPct)}%</em></td><td class="${c(r.chg).cls}">${spark(r.it.spark, c(r.chg).cls)}</td></tr>`).join("")}</tbody></table></div>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`;
      },
    },

    transit: {
      span: 8,
      render: (b) => {
        const flap = (t) => `<span class="fl">${[...String(t ?? "")].map((ch) => `<i data-c="${esc(ch)}">${ch === " " ? "&nbsp;" : esc(ch)}</i>`).join("")}</span>`;
        return `${bt(b.title || "出行看板", b.en || "DEPARTURES")}<div class="tb"><div class="tb-h"><span>时间</span><span>班次</span><span>目的地</span><span>站台</span><span>状态</span></div>${(b.items || []).map((r) => `<div class="tb-r ${esc(r.state || "ok")}">${flap(r.time)}${flap(r.code)}${flap(r.dest)}${flap(r.gate)}<span class="tb-st">${esc(r.status || "准点")}</span></div>`).join("")}<div class="tb-clock">${esc(E.updated || "")} 更新</div></div>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`;
      },
    },

    /* ===== 文艺 ===== */
    onthisday: {
      span: 6,
      render: (b) => {
        const Y = day.getFullYear();
        return `${bt(b.title || "历史上的今天", `${day.getMonth() + 1}月${day.getDate()}日`)}<ol class="otd">${(b.items || []).map((it, i) => `<li class="${i === 0 ? "ft" : ""}"><div class="otd-y"><b>${esc(it.year)}</b><small>${Y - +it.year} 年前</small></div><div class="otd-c">${i === 0 && it.image !== false ? halftone({ seed: String(it.year), ratio: "21 / 9", label: String(it.year), ...(it.image || {}) }) : ""}<p>${md(it.text)}</p>${it.tag ? `<span class="chip">${esc(it.tag)}</span>` : ""}</div></li>`).join("")}</ol>`;
      },
    },

    poem: {
      span: 3,
      render: (b) => {
        const a = [...(b.author || "佚名")];
        const seal = (a.length >= 4 ? a.slice(0, 4) : a.length === 3 ? [...a, "印"] : a.length === 2 ? [...a, "之", "印"] : [...a, "之", "印", "章"]).slice(0, 4);
        const sealOrder = [seal[2], seal[0], seal[3], seal[1]]; // 印章按竖排右起阅读
        return `${kicker(b.kicker || "每日一诗")}<div class="pm" style="--vh:${+b.height || 380}px"><div class="pm-v"><h3>${esc(b.title)}</h3><div class="pm-a">${b.dynasty ? `〔${esc(b.dynasty)}〕` : ""}${esc(b.author || "")}</div>${(b.lines || []).map((l) => `<p>${esc(l)}</p>`).join("")}</div><span class="seal">${sealOrder.map((c) => `<i>${esc(c || "")}</i>`).join("")}</span></div>${b.note ? `<p class="note pm-n">${md(b.note)}</p>` : ""}`;
      },
    },

    vertical: {
      span: 5,
      render: (b) => `${kicker(b.kicker || "竖排专栏")}<div class="vt" style="--vh:${+b.height || 440}px"><h3>${md(b.title)}</h3>${b.author ? `<div class="vt-a">${esc(b.author)}</div>` : ""}<div class="vt-b">${paras(b.body)}</div></div>`,
    },

    poster: {
      span: 12,
      render: (b) => `<div class="pst ${esc(b.style || "ink")}">${b.kicker ? `<div class="pst-k">${esc(b.kicker)}</div>` : ""}<div class="pst-t">${md(b.text)}</div>${b.sub ? `<div class="pst-s">${md(b.sub)}</div>` : ""}</div>`,
    },

    clipping: {
      span: 8,
      render: (b) => {
        const r = seeded(b.title || "clip");
        return `${bt(b.title || "剪报", b.en || "CLIPPINGS")}<div class="clp">${(b.items || []).map((it) => `<div class="clp-it" style="--rot:${(r() * 5 - 2.5).toFixed(2)}deg;--tx:${(r() * 30 - 15) | 0}deg"><span class="tape"></span>${it.image ? halftone({ seed: it.title, ratio: "4 / 3", ...it.image }) : ""}<h4>${md(it.title)}</h4><p>${md(it.text || "")}</p>${it.source || it.date ? `<small>${esc([it.source, it.date].filter(Boolean).join(" · "))}</small>` : ""}</div>`).join("")}</div>`;
      },
    },

    telegram: {
      span: 4,
      render: (b) => `<div class="tg"><div class="tg-h"><span>TELEGRAM · 电报</span><span class="tg-pr">${esc(b.priority || "加急")}</span></div><div class="tg-m"><span>FROM ${esc(b.from || "晨报编辑部")}</span><span>TO ${esc(b.to || "读者")}</span><span>${esc(b.time || E.updated || "")}</span></div><div class="tg-x"><span class="tg-ghost">${esc(b.text)}</span><span class="tg-typed" data-full="${esc(b.text)}"></span></div><div class="tg-f">STOP · 完</div></div>`,
    },
  };

  /* ---------- 交互初始化 ---------- */
  const init = (root) => {
    // 地图
    $$(".mp[data-map]", root).forEach((el) => drawMap(el, DATA[el.dataset.map]));

    // 每日一题：恢复状态
    const answerQuiz = (ol, i, save) => {
      const b = DATA[ol.dataset.qz];
      if (!b || ol.classList.contains("done")) return;
      ol.classList.add("done");
      $$("button", ol).forEach((btn, j) => { btn.disabled = true; if (j === +b.answer) btn.classList.add("right"); if (j === i && j !== +b.answer) btn.classList.add("wrong"); });
      const ex = ol.nextElementSibling; if (ex) ex.hidden = false;
      if (save) { store.set(KEY + ":qz:" + ol.dataset.qz, i); H.toast(i === +b.answer ? "✔ 答对了！" : "✘ 差一点，看看解析"); }
    };
    $$(".qz", root).forEach((ol) => { const v = store.get(KEY + ":qz:" + ol.dataset.qz, null); if (v != null) answerQuiz(ol, v, false); });

    // 投票
    const showPoll = (box, i, save) => {
      const b = DATA[box.dataset.pl], opts = b.options || [];
      const votes = opts.map((o, j) => (+o.votes || 0) + (j === i ? 1 : 0)), tot = sum(votes) || 1;
      box.classList.add("voted");
      $$(".pl-o", box).forEach((btn, j) => { const p = (votes[j] / tot) * 100; btn.style.setProperty("--w", p.toFixed(1) + "%"); btn.querySelector(".pl-p").textContent = p.toFixed(0) + "%"; btn.classList.toggle("mine", j === i); });
      const n = box.parentElement.querySelector(".pl-n"); if (n) n.textContent = `共 ${tot.toLocaleString()} 票 · 你选了「${(opts[i].text ?? opts[i])}」`;
      if (save) store.set(KEY + ":pl:" + box.dataset.pl, i);
    };
    $$(".pl", root).forEach((box) => { const v = store.get(KEY + ":pl:" + box.dataset.pl, null); if (v != null) showPoll(box, v, false); });

    // 记忆卡片
    const showCard = (fc, i) => {
      const cards = DATA[fc.dataset.fc].cards || [], n = cards.length;
      i = ((i % n) + n) % n; fc.dataset.i = i;
      const c = cards[i], card = fc.querySelector(".fc-card");
      card.classList.remove("flip");
      setTimeout(() => {
        card.querySelector(".fc-front b").innerHTML = md(c.front || "");
        const sm = card.querySelector(".fc-front small"); if (sm) sm.innerHTML = md(c.hint || ""); else if (c.hint) card.querySelector(".fc-front").insertAdjacentHTML("beforeend", `<small>${md(c.hint)}</small>`);
        card.querySelector(".fc-back b").innerHTML = md(c.back || "");
        fc.querySelector(".fc-i").textContent = `${i + 1} / ${n}`;
      }, 160);
    };

    // 填字游戏
    const cwSave = (cw) => store.set(KEY + ":cw:" + cw.dataset.cw, $$("input", cw).map((x) => x.value));
    $$(".cw", root).forEach((cw) => { const v = store.get(KEY + ":cw:" + cw.dataset.cw, null); if (v) $$("input", cw).forEach((x, i) => (x.value = v[i] || "")); });
    const cwCell = (cw, r, c) => cw.querySelector(`input[data-r="${r}"][data-c="${c}"]`);
    root.addEventListener("input", (e) => {
      const x = e.target; if (!x.matches(".cw input") || e.isComposing) return;
      const ch = [...x.value].filter((c) => c.trim()).pop() || ""; x.value = ch;
      x.parentElement.classList.remove("ok", "bad");
      const cw = x.closest(".cw"); cwSave(cw);
      if (ch) { const dir = cw.dataset.dir === "down"; const nx = cwCell(cw, +x.dataset.r + (dir ? 1 : 0), +x.dataset.c + (dir ? 0 : 1)); if (nx) nx.focus(); }
    });
    root.addEventListener("compositionend", (e) => { if (e.target.matches(".cw input")) e.target.dispatchEvent(new Event("input", { bubbles: true })); });
    root.addEventListener("keydown", (e) => {
      const x = e.target; if (!x.matches(".cw input")) return;
      const cw = x.closest(".cw"), r = +x.dataset.r, c = +x.dataset.c;
      const mv = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
      if (mv) { e.preventDefault(); cw.dataset.dir = mv[0] ? "down" : "across"; const nx = cwCell(cw, r + mv[0], c + mv[1]); if (nx) nx.focus(); }
      else if (e.key === "Backspace" && !x.value) { const dir = cw.dataset.dir === "down"; const pv = cwCell(cw, r - (dir ? 1 : 0), c - (dir ? 0 : 1)); if (pv) { e.preventDefault(); pv.focus(); pv.value = ""; cwSave(cw); } }
    });

    // 统一点击
    root.addEventListener("click", (e) => {
      const t = e.target;
      const qb = t.closest(".qz button"); if (qb) return answerQuiz(qb.closest(".qz"), +qb.dataset.qi, true);
      const pb = t.closest(".pl-o"); if (pb) return showPoll(pb.closest(".pl"), +pb.dataset.pi, true);
      const card = t.closest(".fc-card"); if (card) return card.classList.toggle("flip");
      const nav = t.closest("[data-fc]"); if (nav && nav.tagName === "BUTTON") { const fc = nav.closest(".fc"); return showCard(fc, +fc.dataset.i + (nav.dataset.fc === "next" ? 1 : -1)); }
      const ing = t.closest(".rc-ing li"); if (ing) { ing.classList.toggle("done"); const ul = ing.parentElement; return store.set(KEY + ":rc:" + ul.dataset.rc, $$("li", ul).map((x, i) => (x.classList.contains("done") ? i : -1)).filter((i) => i >= 0)); }
      const cb = t.closest("[data-cw]"); if (cb && cb.tagName === "BUTTON") {
        const cw = cb.closest(".cw"), P = parseCw(DATA[cw.dataset.cw]), msg = cw.querySelector(".cw-msg"), act = cb.dataset.cw;
        let ok = 0, tot = 0, filled = 0;
        $$("input", cw).forEach((x) => {
          const ans = P.g[x.dataset.r][x.dataset.c]; tot++;
          if (act === "reveal") x.value = ans;
          if (act === "clear") x.value = "";
          const cell = x.parentElement; cell.classList.remove("ok", "bad");
          if (x.value) filled++;
          if (act === "check" && x.value) cell.classList.add(x.value === ans ? "ok" : "bad");
          if (x.value === ans) ok++;
        });
        cwSave(cw);
        msg.textContent = act === "check" ? (ok === tot ? "🎉 全部正确！" : `已填 ${filled}/${tot} 格，正确 ${ok} 格`) : act === "reveal" ? "答案已揭晓" : "";
        if (act === "check" && ok === tot) H.toast("🎉 填字完成！");
      }
      const cin = t.closest(".cw input"); if (cin) { const cw = cin.closest(".cw"); if (cw._last === cin) cw.dataset.dir = cw.dataset.dir === "down" ? "across" : "down"; cw._last = cin; }
    });

    // 进入视口时的动画
    root.addEventListener("blk:in", (e) => {
      const el = e.target;
      if (el.classList.contains("t-telegram")) {
        const ty = el.querySelector(".tg-typed"), full = [...ty.dataset.full];
        if (reduced()) { ty.textContent = full.join(""); return; }
        let i = 0; el.classList.add("typing");
        const tick = () => { ty.textContent = full.slice(0, ++i).join(""); if (i < full.length) setTimeout(tick, /[，。！？、；：]/.test(full[i - 1]) ? 160 : 34); else el.classList.remove("typing"); };
        setTimeout(tick, 400);
      }
      if (el.classList.contains("t-transit") && !reduced()) {
        const cells = $$(".fl i", el), pool = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789" + cells.map((c) => c.dataset.c).join("");
        cells.forEach((c, k) => {
          const fin = c.dataset.c; if (fin === " ") return;
          let n = 6 + ((k * 7) % 11);
          const flip = () => { c.textContent = n-- > 0 ? pool[(Math.random() * pool.length) | 0] : fin; c.classList.remove("fx"); void c.offsetWidth; c.classList.add("fx"); if (n >= 0) setTimeout(flip, 55); };
          setTimeout(flip, k * 12);
        });
      }
    });
  };

  return { blocks, init };
});

