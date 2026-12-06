/* ==========================================================
   晨報 · 渲染引擎
   读取 window.EDITION（见 edition.js），按 type 渲染各种版块。
   内容格式说明见 CONTENT_GUIDE.md
   ========================================================== */
(async () => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const app = $("#app");

  /* ---------- PWA：离线缓存 + 安装到主屏 ---------- */
  let installEvt = null;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; $$('[data-act="install"]').forEach((b) => (b.hidden = false)); });
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* 不支持就算了 */ });
  }

  /* ---------- 读取今日报纸 ----------
     优先 window.EDITION（本地调试用），否则读 editions/latest.json；
     ?date=YYYY-MM-DD 读往期。 */
  const arr = (v) => (Array.isArray(v) ? v : []);
  const todayStr = new Date().toLocaleDateString("sv-SE");
  const qs = new URLSearchParams(location.search);
  const wantDate = /^\d{4}-\d{2}-\d{2}$/.test(qs.get("date") || "") ? qs.get("date") : null;
  const getJSON = async (u) => { try { const r = await fetch(u, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; } };
  const [loaded, idxRaw] = await Promise.all([
    window.EDITION || getJSON(wantDate ? `editions/${wantDate}.json` : "editions/latest.json"),
    getJSON("editions/index.json"),
  ]);
  const ARCHIVE = arr(idxRaw).filter((a) => a && /^\d{4}-\d{2}-\d{2}$/.test(a.date));
  const ok = loaded && typeof loaded === "object" && arr(loaded.sections).length;
  if (!ok) { renderEmpty(app, ARCHIVE, wantDate, todayStr); return; }
  const E = loaded;
  E.sections = arr(E.sections).filter((x) => x && typeof x === "object").map((x, i) => ({ ...x, id: String(x.id || "s" + (i + 1)).replace(/[^A-Za-z0-9_-]/g, "") || "s" + (i + 1), blocks: arr(x.blocks).filter((b) => b && typeof b === "object") }));
  E.tldr = arr(E.tldr); E.ticker = arr(E.ticker);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(E.date || "")) E.date = todayStr;
  // 新的一期送达时自动提示
  // 有 bot 送来新版面或新一期时自动刷新（保留阅读位置）
  const watchLatest = () => setInterval(async () => {
    const l = await getJSON("editions/latest.json");
    if (!l || !l.date) return;
    const newDay = l.date !== E.date && l.date >= todayStr;
    const newRev = l.date === E.date && l._published_at && l._published_at !== E._published_at;
    if (!newDay && !newRev) return;
    const fresh = arr(l.sections).filter((x) => !E.sections.some((y) => y.id === x.id)).map((x) => x.name).filter(Boolean);
    toast(newDay ? "📰 今天的晨报到了，正在刷新…" : fresh.length ? `📰 新版面送达：${fresh.join("、")}` : "📰 内容有更新，正在刷新…");
    try { sessionStorage.setItem("morning:sy", newDay ? "0" : String(scrollY)); } catch { /* */ }
    setTimeout(() => location.reload(), 1600);
  }, 60000);

  /* ---------- 工具 ---------- */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 轻量行内标记：**加粗**  ==高亮==  [链接](https://…)
  const md = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/==(.+?)==/g, "<mark>$1</mark>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|#[^)\s]*)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const paras = (b) => (Array.isArray(b) ? b : String(b || "").split(/\n{2,}/)).filter(Boolean).map((p) => `<p>${md(p)}</p>`).join("");
  const pad2 = (n) => String(n).padStart(2, "0");
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 隐私模式等 */ } },
  };
  const KEY = "morning:" + (E.date || "today");
  const fmtChg = (c) => {
    const n = Number(c) || 0;
    const cls = n > 0 ? "up" : n < 0 ? "down" : "flat";
    return { cls, txt: `${n > 0 ? "▲" : n < 0 ? "▼" : "■"} ${Math.abs(n).toFixed(2)}%` };
  };
  const seeded = (str) => {
    let h = 2166136261;
    for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
  };

  if (E.marketColors === "us") document.documentElement.classList.add("mk-us");

  /* ---------- 日期 ---------- */
  const day = new Date((E.date || new Date().toISOString().slice(0, 10)) + "T07:00:00");
  const dateLong = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(day);
  const dateShort = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short" }).format(day);
  let lunar = "";
  try { lunar = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { month: "long", day: "numeric" }).format(day); } catch { /* 不支持农历 */ }

  /* ---------- 图标 ---------- */
  const CLOUD = '<path d="M7 17h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.3 8.1 4.5 4.5 0 0 0 7 17z"/>';
  const ICON = {
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
    moon: '<path d="M19.5 14.6A7.8 7.8 0 1 1 9.4 4.5a6.3 6.3 0 0 0 10.1 10.1z"/>',
    cloud: CLOUD,
    partly: '<path d="M9.5 5.2a3.6 3.6 0 0 1 5.6 2.2"/><path d="M9 2v1.2M4.6 4.6l.9.9M3 9h1.2"/><path d="M8 20h9a3.6 3.6 0 0 0 .5-7.15A5.2 5.2 0 0 0 7.6 12 4 4 0 0 0 8 20z"/>',
    rain: CLOUD + '<path d="M8.5 19.5l-1 2.5M12.5 19.5l-1 2.5M16.5 19.5l-1 2.5"/>',
    snow: CLOUD + '<path d="M8 20.5h.01M12 22h.01M16 20.5h.01"/>',
    storm: CLOUD + '<path d="M12.5 17.5l-2 3h3l-2 3"/>',
    fog: '<path d="M4 8h16M2.5 12h19M5 16h14M8 20h8"/>',
    wind: '<path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h8"/>',
  };
  const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ICON.cloud}</svg>`;

  /* ---------- 小组件 ---------- */
  const spark = (arr, cls) => {
    if (!Array.isArray(arr) || arr.length < 2) return "<span></span>";
    const w = 76, h = 26, mn = Math.min(...arr), mx = Math.max(...arr), r = mx - mn || 1;
    const pts = arr.map((v, i) => [i * (w / (arr.length - 1)), h - 3 - ((v - mn) / r) * (h - 6)]);
    const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
    const last = pts[pts.length - 1];
    return `<svg class="spark ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="${d}L${w} ${h}L0 ${h}Z"/><path class="l" d="${d}"/><circle cx="${last[0]}" cy="${last[1]}" r="2.2"/></svg>`;
  };
  const kicker = (k) => (k ? `<div class="kicker">${esc(k)}</div>` : "");
  const bt = (t, en) => `<div class="bt"><h3>${esc(t)}</h3>${en ? `<span>${esc(en)}</span>` : ""}</div>`;
  const textLen = (b) => (Array.isArray(b) ? b.join("") : String(b || "")).length;
  const byline = (b) => {
    const mins = b.readMin || Math.max(1, Math.round(textLen(b.body) / 450));
    const bits = [];
    if (b.byline) bits.push(`<span>文 / ${esc(b.byline)}</span>`);
    if (b.source) bits.push(`<span>来源：${b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.source)}</a>` : esc(b.source)}</span>`);
    if (b.body) bits.push(`<span>约 ${mins} 分钟</span>`);
    (b.tags || []).forEach((t) => bits.push(`<span class="tag">#${esc(t)}</span>`));
    return bits.length ? `<div class="byline">${bits.join("")}</div>` : "";
  };
  // 半色调“网点图”：有 src 就做网点滤镜，没有就按标题生成抽象构图
  const halftone = (img = {}, seed = "") => {
    const r = seeded(img.seed || seed || "dawn");
    const g = (n, a) => Array.from({ length: n }, () =>
      `radial-gradient(${(28 + r() * 46) | 0}% ${(36 + r() * 56) | 0}% at ${(r() * 100) | 0}% ${(r() * 100) | 0}%, rgba(0,0,0,${a}) 0%, rgba(0,0,0,${(a * .45).toFixed(2)}) 45%, transparent 72%)`).join(",");
    const m1 = `${g(4, .95)}, linear-gradient(${(150 + r() * 60) | 0}deg, rgba(0,0,0,.55), transparent 70%)`;
    const m2 = `${g(2, .9)}, linear-gradient(0deg, rgba(0,0,0,.95) ${(8 + r() * 16) | 0}%, transparent ${(30 + r() * 14) | 0}%)`;
    const sz = (14 + r() * 14) | 0;
    const sun = img.src ? "" : `<span class="sun" style="width:${sz}%;aspect-ratio:1;left:${(10 + r() * 66) | 0}%;top:${(10 + r() * 34) | 0}%"></span>`;
    return `<figure class="fig"><div class="ht${img.src ? " has-img" : ""}${img.color ? " color" : ""}" style="--m1:${m1};--m2:${m2};${img.ratio ? `--ar:${esc(img.ratio)}` : ""}">${img.src ? `<img src="${esc(img.src)}" alt="${esc(img.alt || img.caption || "")}" loading="lazy">` : ""}${sun}${img.label ? `<span class="ht-label">${esc(img.label)}</span>` : ""}</div>${img.caption || img.credit ? `<figcaption><span>${md(img.caption || "")}</span>${img.credit ? `<em>${esc(img.credit)}</em>` : ""}</figcaption>` : ""}</figure>`;
  };
  const daysTo = (iso) => Math.ceil((new Date(iso + "T00:00:00") - new Date(E.date + "T00:00:00")) / 864e5);

  /* ---------- 版块渲染器 ---------- */
  const DEF = {
    notice: 12, lead: 8, story: 4, brief: 4, markets: 4, weather: 4, quote: 4, stat: 3, timeline: 4, agenda: 4,
    table: 8, chart: 4, opinion: 6, list: 4, word: 4, countdown: 4, photo: 4, trends: 4, fact: 4, classifieds: 12,
  };

  const R = {
    notice: (b) => `<div class="notice"><span class="dot"></span><span class="lab">${esc(b.label || "快讯")}</span><span>${md(b.text)}</span>${b.time ? `<time>${esc(b.time)}</time>` : ""}</div>`,

    lead: (b) => `${kicker(b.kicker)}<h2 class="h-lead">${md(b.title)}</h2>${b.deck ? `<p class="deck">${md(b.deck)}</p>` : ""}${b.image === false ? "" : halftone(b.image, b.title)}<div class="body dropcap ${b.cols === 1 ? "" : "cols-2"}">${paras(b.body)}</div>${byline(b)}`,

    story: (b) => {
      const span = b.span || DEF.story;
      const cls = span >= 8 ? "cols-3" : span >= 6 ? "cols-2" : "";
      return `${kicker(b.kicker)}${b.image ? halftone(b.image, b.title) : ""}<h3 class="${span >= 6 ? "h1" : "h2"}">${md(b.title)}</h3>${b.deck ? `<p class="deck sm">${md(b.deck)}</p>` : '<div style="height:12px"></div>'}<div class="body ${cls} ${b.dropcap ? "dropcap" : ""}">${paras(b.body)}</div>${byline(b)}`;
    },

    brief: (b) => `${bt(b.title || "一分钟速览", b.en || "BRIEFING")}<ol class="brief">${(b.items || []).map((it, i) => `<li ${IT(it)}><span class="n">${pad2(i + 1)}</span><div><h4>${md(it.title)}${it.tag ? `<span class="chip">${esc(it.tag)}</span>` : ""}${STT(it)}</h4>${it.text ? `<p>${md(it.text)}</p>` : ""}</div>${BM}</li>`).join("")}</ol>`,

    markets: (b) => `${bt(b.title || "市场行情", b.en || "MARKETS")}${(b.items || []).map((it) => {
      const c = fmtChg(it.change);
      return `<div class="mkt-row"><div class="mkt-name">${esc(it.name)}${it.code ? `<small>${esc(it.code)}</small>` : ""}</div><div class="mkt-v">${esc(it.value)}<em class="${c.cls}">${c.txt}</em></div><span class="${c.cls}">${spark(it.spark, c.cls)}</span></div>`;
    }).join("")}${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`,

    weather: (b) => {
      const hrs = b.hours || [];
      let curve = "";
      if (hrs.length > 1) {
        const t = hrs.map((h) => +h.temp), mn = Math.min(...t), mx = Math.max(...t), rg = mx - mn || 1, W = 300, H = 48;
        const pts = t.map((v, i) => [((i + .5) / t.length) * W, H - 8 - ((v - mn) / rg) * (H - 16)]);
        let d = `M${pts[0][0]} ${pts[0][1]}`;
        for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], cx = (x0 + x1) / 2; d += ` C${cx} ${y0} ${cx} ${y1} ${x1} ${y1}`; }
        curve = `<svg class="wx-curve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${d} L${pts.at(-1)[0]} ${H} L${pts[0][0]} ${H}Z"/><path d="${d}"/></svg>`;
      }
      const meta = (b.meta || []).slice(0, 3);
      return `${bt(b.title || "今日天气", b.city || "WEATHER")}<div class="wx-now"><div class="wx-ico">${icon(b.icon)}</div><div><div class="wx-temp">${esc(b.now)}<sup>°C</sup></div></div><div class="wx-cond">${esc(b.cond)}<span>${esc(b.high)}° / ${esc(b.low)}°</span></div></div>${curve}${hrs.length ? `<div class="wx-hours">${hrs.map((h) => `<div>${esc(h.t)}${icon(h.icon)}<b>${esc(h.temp)}°</b></div>`).join("")}</div>` : ""}${meta.length ? `<div class="wx-meta">${meta.map((m) => `<div><b>${esc(m.value)}</b>${esc(m.label)}</div>`).join("")}</div>` : ""}${b.tip ? `<p class="tip">${md(b.tip)}</p>` : ""}`;
    },

    quote: (b) => `<span class="q-mark">“</span><blockquote class="q-text">${md(b.text)}</blockquote><div class="q-by"><span>${esc(b.author || "佚名")}</span>${b.source ? `<em>${esc(b.source)}</em>` : ""}</div>`,

    stat: (b) => {
      const d = b.delta != null ? fmtChg(b.delta) : null;
      return `${kicker(b.kicker || "数字")}<div class="stat-v"><span data-count="${esc(b.value)}">${esc(b.value)}</span>${b.unit && [...b.unit].length <= 2 ? `<small>${esc(b.unit)}</small>` : ""}</div>${b.unit && [...b.unit].length > 2 ? `<div class="stat-u">${esc(b.unit)}</div>` : ""}<div class="stat-l">${md(b.label)}</div>${d ? `<div class="stat-d ${d.cls}">${d.txt}${b.deltaLabel ? `<span class="flat">&nbsp;${esc(b.deltaLabel)}</span>` : ""}</div>` : ""}${b.note ? `<p class="stat-n">${md(b.note)}</p>` : ""}`;
    },

    timeline: (b) => `${bt(b.title || "时间线", b.en || "TIMELINE")}<ol class="tl">${(b.items || []).map((it) => `<li class="${it.hot ? "hot" : ""}" ${IT(it)}><time>${esc(it.time)}</time>${STT(it)}<p>${md(it.text)}</p>${BM}</li>`).join("")}</ol>`,

    agenda: (b, id) => {
      const done = store.get(KEY + ":ag:" + id, null);
      return `${bt(b.title || "今日议程", b.en || "AGENDA")}<ul class="ag" data-ag="${id}">${(b.items || []).map((it, i) => {
        const isDone = done ? done.includes(i) : !!it.done;
        return `<li class="${isDone ? "done" : ""}" data-i="${i}"><span class="box"></span><time>${esc(it.time || "")}</time><span class="txt">${md(it.text)}${it.priority ? `<span class="pri">● 重要</span>` : ""}${it.note ? `<small>${md(it.note)}</small>` : ""}</span></li>`;
      }).join("")}</ul>`;
    },

    table: (b) => {
      const isNum = (v) => /^[-+−]?[\d,.]+\s*(%|万|亿|元|°)?$/.test(String(v).trim());
      const cell = (v) => {
        const s = String(v ?? "");
        if (/^★+☆*$/.test(s)) return `<td class="star">${s}</td>`;
        return `<td class="${isNum(s) ? "num" : ""}">${md(s)}</td>`;
      };
      const numCol = (b.columns || []).map((_, ci) => (b.rows || []).every((r) => isNum(r[ci]) || r[ci] === "" || r[ci] == null));
      return `${bt(b.title || "数据表", b.en || "TABLE")}<div class="tbl-wrap"><table class="tbl"><thead><tr>${(b.columns || []).map((c, ci) => `<th class="${numCol[ci] ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>${(b.rows || []).map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("")}</tbody></table></div>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`;
    },

    chart: (b) => {
      const items = b.items || [], mx = Math.max(...items.map((i) => Math.abs(+i.value)), 1);
      return `${bt(b.title || "图表", b.unit ? `单位：${b.unit}` : b.en || "CHART")}<div class="bars">${items.map((it) => {
        const v = +it.value;
        return `<div class="bar ${it.highlight ? "hi" : ""} ${v < 0 ? "neg" : ""}"><span class="lb" title="${esc(it.label)}">${esc(it.label)}</span><span class="tr"><i style="--w:${((Math.abs(v) / mx) * 100).toFixed(1)}%"></i></span><span class="v">${esc(it.display ?? it.value)}</span></div>`;
      }).join("")}</div>${b.note ? `<p class="note">${md(b.note)}</p>` : ""}`;
    },

    opinion: (b) => `<div class="op"><div class="op-head"><span class="op-av">${esc((b.author || "评")[0])}</span><span class="op-who">${esc(b.author || "本报评论员")}<small>${esc(b.role || "")}</small></span><span class="op-lab">${esc(b.label || "OPINION")}</span></div><h3 class="h1">${md(b.title)}</h3><div class="body dropcap">${paras(b.body)}</div></div>`,

    list: (b) => `${bt(b.title || "值得一读", b.en || "READING LIST")}<ol class="rl">${(b.items || []).map((it) => `<li ${IT(it)}><a href="${esc(it.url || "#")}" target="_blank" rel="noopener"><span><h4>${md(it.title)}${STT(it)}</h4><small>${esc([it.source, it.note].filter(Boolean).join(" · "))}</small></span><span class="go">${it.min ? esc(it.min) + "′ " : ""}→</span></a>${BM}</li>`).join("")}</ol>`,

    word: (b) => `${bt(b.title || "每日一词", b.en || "WORD OF THE DAY")}<div class="wd-term">${esc(b.term)}</div>${b.foreign ? `<div class="wd-en">${esc(b.foreign)}</div>` : ""}<div class="wd-ph">${esc(b.phonetic || "")}${b.pos ? `<span>${esc(b.pos)}</span>` : ""}</div><p class="wd-def">${md(b.definition)}</p>${b.example ? `<p class="wd-ex">${md(b.example)}</p>` : ""}`,

    countdown: (b) => `${bt(b.title || "倒计时", b.en || "COUNTDOWN")}<div class="cd">${(b.items || []).map((it) => {
      const d = daysTo(it.date), span = it.span || 365, pct = Math.max(2, Math.min(100, 100 - (d / span) * 100));
      return `<div class="cd-row ${d <= 7 ? "soon" : ""}"><div class="cd-l">${esc(it.label)}<small>${esc(it.date)}</small></div><div class="cd-n">${d < 0 ? "已过" : d === 0 ? "今天" : `${d}<small>天</small>`}</div><div class="cd-bar"><i style="--w:${pct.toFixed(1)}%"></i></div></div>`;
    }).join("")}</div>`,

    photo: (b) => `${b.title ? bt(b.title, b.en || "PHOTO") : ""}${halftone({ ...b, ratio: b.ratio || "4 / 3" }, b.caption)}`,

    trends: (b) => {
      const mx = Math.max(...(b.items || []).map((i) => +i.heat || 0), 1);
      return `${bt(b.title || "热议", b.en || "TRENDING")}<ol class="tr-list">${(b.items || []).map((it, i) => `<li><span class="rk">${i + 1}</span><span class="tx">${md(it.text)}${it.badge ? `<span class="badge ${it.badge === "新" ? "new" : ""}">${esc(it.badge)}</span>` : ""}</span><span class="ht-v">${esc(it.heatLabel ?? it.heat ?? "")}</span><i class="heat" style="--w:calc((100% - 30px) * ${((+it.heat || 0) / mx).toFixed(3)})"></i></li>`).join("")}</ol>`;
    },

    fact: (b) => `<span class="fact-q">?</span>${kicker(b.kicker || "你知道吗")}<h3 class="fact-t">${md(b.title)}</h3><p class="fact-b">${md(b.text)}</p>${b.source ? `<p class="fact-src">— ${esc(b.source)}</p>` : ""}`,

    classifieds: (b) => `${bt(b.title || "分类广告", b.en || "CLASSIFIEDS")}<div class="cls">${(b.items || []).map((it) => `<div class="cls-it ${it.hot ? "hot" : ""}"><h4>${esc(it.title)}</h4><p>${md(it.text)}</p>${it.contact ? `<small>${esc(it.contact)}</small>` : ""}</div>`).join("")}</div>`,
  };

  /* ---------- 插件：额外版块（assets/blocks-extra.js 等） ---------- */
  const CLS = { fact: "inv" };
  const inits = [];
  const H = { esc, md, paras, pad2, store, KEY, fmtChg, seeded, icon, spark, kicker, bt, byline, halftone, daysTo, E, day, toast: (m) => toast(m) };
  (window.MORNING_PLUGINS || []).forEach((plug) => {
    try {
      const r = plug(H) || {};
      Object.entries(r.blocks || {}).forEach(([t, v]) => { R[t] = v.render; DEF[t] = v.span || 4; if (v.cls) CLS[t] = v.cls; });
      if (r.init) inits.push(r.init);
    } catch (err) { console.error("插件加载失败", err); }
  });

  /* ---------- 页面结构 ---------- */
  const P = E.paper || {};
  const sections = E.sections || [];
  const wx = sections.flatMap((s) => s.blocks || []).find((b) => b.type === "weather");
  const allMarkets = sections.flatMap((s) => s.blocks || []).filter((b) => b.type === "markets").flatMap((b) => b.items || []);

  const navHtml = sections.map((s, i) => `<a href="#sec-${esc(s.id)}" data-sec="${esc(s.id)}"><i>${i + 1}</i>${esc(s.name)}</a>`).join("");
  const ringHtml = '<svg class="ring" viewBox="0 0 20 20"><circle class="bg" cx="10" cy="10" r="8"/><circle class="fg" cx="10" cy="10" r="8" stroke-dasharray="50.27" stroke-dashoffset="50.27"/></svg>';
  const readcHtml = `<span class="readc">${ringHtml}已读 <b class="read-n">0</b>/<b class="read-t">0</b></span>`;

  const masthead = () => `
  <div class="sheet"><header class="mast" id="mast">
    <div class="mast-top">
      <div class="l">第 <b>${esc(E.issue ?? 1)}</b> 期${P.city ? ` · ${esc(P.city)}版` : ""}${archiveHtml(ARCHIVE, E.date)}</div>
      <div class="c">${dateLong}${lunar ? ` · 农历${lunar}` : ""}</div>
      <div class="r">${wx ? `${icon(wx.icon)}<span>${esc(wx.city || "")} ${esc(wx.cond || "")} <b>${esc(wx.high)}°/${esc(wx.low)}°</b></span>` : ""}</div>
    </div>
    <div class="mast-en">${esc(P.en || "The Daybreak Ledger")}</div>
    <h1 class="mast-title">${[...(P.name || "晨報")].map((c, i) => `<span style="animation-delay:${(i * .14).toFixed(2)}s">${esc(c)}</span>`).join("")}</h1>
    <div class="mast-motto">${esc(P.motto || "")}</div>
    <div class="rule-double"></div>
    <div class="mast-bar">
      <div class="l">${esc(E.editor || "AI 编辑部")} · ${esc(E.updated || "")} 付印 · 约 <b id="rt">–</b> 分钟读完</div>
      <nav class="nav c">${navHtml}</nav>
      <div class="r">${readcHtml}<button class="ibtn" data-act="search" title="搜索往期 (/)" aria-label="搜索往期"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg></button><button class="ibtn sv" data-act="saved" title="剪报夹 (B)" aria-label="剪报夹"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-3.8-5.5 3.8z"/></svg><i class="sv-n"></i></button><button class="ibtn" data-act="install" title="安装到主屏 / 桌面" aria-label="安装" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14"/></svg></button><button class="ibtn" data-act="theme" title="日版 / 夜版 (D)">◐</button><button class="ibtn" data-act="help" title="快捷键 (?)">?</button></div>
    </div>
  </header></div>`;

  const ticker = () => {
    const items = (E.ticker && E.ticker.length ? E.ticker : allMarkets).map((it) => {
      if (it.headline) return `<span class="tk news"><b>${esc(it.label || "要闻")}</b>${esc(it.headline)}</span>`;
      const c = fmtChg(it.change);
      return `<span class="tk"><b>${esc(it.name || it.label)}</b>${esc(it.value)} <span class="${c.cls}">${c.txt}</span></span>`;
    });
    if (!items.length) return "";
    const one = items.join("");
    return `<div class="ticker" aria-label="滚动行情"><div class="ticker-track" style="--dur:${Math.max(30, items.length * 5)}s">${one}${one}</div></div>`;
  };

  const tldr = () => {
    const t = E.tldr || [];
    if (!t.length) return "";
    return `<div class="tldr" style="--n:${t.length}"><div class="tldr-label">速读<small>TL;DR</small></div>${t.map((x, i) => `<div class="tldr-item"><span class="n">${i + 1}</span>${md(x)}</div>`).join("")}</div>`;
  };

  let blockSeq = 0;
  const SEC_NAME = Object.fromEntries(E.sections.map((x) => [x.id, x.name]));
  const FB_ICON = {
    up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10.5V20H4v-9.5zM7 10.5 11 3.5c1.6 0 2.6 1.1 2.3 2.7L12.7 9.5H19a2 2 0 0 1 2 2.3l-1.2 6.4A2.2 2.2 0 0 1 17.6 20H7"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(180deg)"><path d="M7 10.5V20H4v-9.5zM7 10.5 11 3.5c1.6 0 2.6 1.1 2.3 2.7L12.7 9.5H19a2 2 0 0 1 2 2.3l-1.2 6.4A2.2 2.2 0 0 1 17.6 20H7"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1.1 5.8-5.3-2.9-5.3 2.9 1.1-5.8-4.3-4.1 5.9-.8z"/></svg>',
    bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.500h4"/></svg>',
    bm: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-3.8-5.5 3.8z"/></svg>',
  };
  // 条目级：稳定 id、可信度标记、留意书签
  const STATUS = { confirmed: ["已证实", "ok"], rumor: ["网传", "rumor"], unverified: ["待核实", "unv"], disputed: ["有争议", "disp"] };
  const hash = (t) => { let h = 5381; for (const c of String(t)) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h.toString(36); };
  const iidOf = (it) => String(it.id || "i" + hash(it.url || it.title || it.text || JSON.stringify(it))).replace(/[^\w-]/g, "").slice(0, 40);
  const IT = (it) => `data-iid="${esc(iidOf(it))}" data-ititle="${esc(String(it.title || it.text || "").replace(/\*\*|==|\[|\]\([^)]*\)/g, "").slice(0, 80))}" data-iurl="${esc(it.url || "")}"`;
  const STT = (o) => (STATUS[o.verify] ? `<span class="stt s-${STATUS[o.verify][1]}">${STATUS[o.verify][0]}</span>` : "") + (o.follow ? '<span class="stt s-follow">后续</span>' : "");
  const BM = `<button type="button" class="it-bm" data-it title="追踪这件事" aria-label="追踪这件事">${FB_ICON.bell}</button>`;
  const block = (b, sid, i) => {
    const id = b.id || `${sid}-${i}`;
    const span = Number.isInteger(b.span) ? Math.max(1, Math.min(12, b.span)) : DEF[b.type] || 4;
    const rows = b.type !== "table" && Number.isInteger(b.rows) ? Math.max(1, Math.min(4, b.rows)) : 1;
    const mdSpan = span <= 4 ? 6 : span >= 7 ? 12 : 6;
    const fn = R[b.type];
    let inner;
    try { inner = fn ? fn(b, id) : `<div class="unknown">未知版块类型：${esc(b.type)}</div>`; }
    catch (err) { console.error("版块渲染失败", b, err); inner = `<div class="unknown">这个版块（${esc(b.type)}）的数据有误，已跳过。<br><small>${esc(err.message)}</small></div>`; }
    const seq = blockSeq++;
    const tTitle = String(b.title || b.question || b.term || b.name || b.text || (arr(b.items)[0] || {}).title || (arr(b.items)[0] || {}).text || "").replace(/\*\*|==|\[|\]\([^)]*\)/g, "").slice(0, 80);
    const fb = b.type === "notice" || b.type === "decide" ? "" : `<div class="blk-fb" role="group" aria-label="反馈"><button type="button" data-fb="like" title="多来点这类 (L)" aria-label="多来点这类">${FB_ICON.up}</button><button type="button" data-fb="dislike" title="不感兴趣 (N)" aria-label="不感兴趣">${FB_ICON.down}</button><button type="button" data-fb="save" title="收藏本篇 (S)" aria-label="收藏本篇">${FB_ICON.star}</button><button type="button" class="fb-read" data-act="read" title="标记已读" aria-label="标记已读">✓</button></div>`;
    return `<article class="blk t-${esc(b.type)}${CLS[b.type] ? " " + CLS[b.type] : ""}${b.invert ? " inv" : ""}" id="b-${esc(id)}" data-id="${esc(id)}" data-seq="${seq}" data-title="${esc(tTitle)}" data-type="${esc(b.type)}" data-sec="${esc(sid)}" data-secname="${esc(SEC_NAME[sid] || "")}" data-tags="${esc(arr(b.tags).join(","))}" tabindex="-1" style="--span:${span};--span-md:${Number.isInteger(b.spanMd) ? b.spanMd : mdSpan};--rows:${rows}">${STATUS[b.verify] ? `<span class="stt blk-st s-${STATUS[b.verify][1]}">${STATUS[b.verify][0]}</span>` : ""}${inner}<span class="stamp">已阅<small>${pad2(day.getMonth() + 1)}·${pad2(day.getDate())}</small></span><button class="blk-act" data-act="read" title="标记已读 (X)" aria-label="标记已读">✓</button>${fb}<span class="fb-tag" aria-hidden="true">已标记：不感兴趣</span></article>`;
  };

  const section = (s, i) => `
  <section class="sec" id="sec-${esc(s.id)}" data-sec="${esc(s.id)}">
    <div class="sec-head"><span class="sec-no">${pad2(i + 1)}</span><h2 class="sec-name">${esc(s.name)}</h2>${s.en ? `<span class="sec-en">${esc(s.en)}</span>` : ""}<span class="sec-line"></span><span class="sec-meta">${(s.blocks || []).length} 则${s.note ? " · " + esc(s.note) : ""}${s._by ? ` · <b class="sec-by">${esc(s._by)}</b>${s._at ? " " + esc(s._at) : ""}` : ""}</span></div>
    <div class="grid-wrap"><div class="grid">${(s.blocks || []).map((b, j) => block(b, s.id, j)).join("")}</div></div>
  </section>`;

  const leftovers = () => {
    const l = arr(E.leftovers).filter((x) => x && x.title);
    if (!l.length) return "";
    return `<details class="left-box"><summary>未上版 ${l.length} 条</summary><ul>${l.map((x) => `<li>${/^https?:\/\//.test(x.url || "") ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)}<small>${esc([x.source, x.by].filter(Boolean).join(" · "))}</small></li>`).join("")}</ul></details>`;
  };

  const footer = () => `
  <footer class="sheet foot">
    <div class="rule-double"></div>
    <div class="foot-brand">${esc(P.name || "晨報")}</div>
    <p>${esc(P.en || "")} · 第 ${esc(E.issue ?? 1)} 期 · ${dateLong}<br>${esc(E.colophon || "本报内容由 AI 编辑部每日清晨更新。")}</p>
    <div class="keys"><span><kbd>J</kbd><kbd>K</kbd>上下篇</span><span><kbd>X</kbd>已读并下一篇</span><span><kbd>F</kbd>专注</span><span><kbd>D</kbd>日/夜版</span><span><kbd>1</kbd>–<kbd>9</kbd>跳版面</span><span><kbd>?</kbd>帮助</span></div>
    <div class="fin">— 完 —</div>
  </footer>`;

  const mini = $("#mini");
  mini.innerHTML = `<div class="sheet mini-in"><a class="mini-brand" href="#top">${esc(P.name || "晨報")}</a><span class="mini-date">${dateShort}</span><nav class="nav">${navHtml}</nav><div class="mini-r">${readcHtml}<button class="ibtn" data-act="search" title="搜索往期 (/)" aria-label="搜索往期"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg></button><button class="ibtn sv" data-act="saved" title="剪报夹 (B)" aria-label="剪报夹"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-3.8-5.5 3.8z"/></svg><i class="sv-n"></i></button><button class="ibtn" data-act="install" title="安装到主屏 / 桌面" aria-label="安装" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14"/></svg></button><button class="ibtn" data-act="theme" title="日版 / 夜版 (D)">◐</button></div></div>`;

  const ai = ARCHIVE.findIndex((a) => a.date === E.date);
  const older = ai >= 0 ? ARCHIVE[ai + 1] : null, newer = ai > 0 ? ARCHIVE[ai - 1] : null;
  const fmtD = (d) => { const [, m, dd] = d.split("-"); return `${+m}月${+dd}日`; };
  const nav = `${older ? `<a href="?date=${esc(older.date)}">‹ ${fmtD(older.date)}</a>` : ""}${newer ? `<a href="${ai === 1 ? "./" : "?date=" + esc(newer.date)}">${fmtD(newer.date)} ›</a>` : ""}`;
  let banner = "";
  if (wantDate) banner = `<div class="stale"><span>🗞 你正在阅读 <b>${fmtD(E.date)}</b> 的往期</span><span class="stale-nav">${nav}<a href="./" class="go">回到最新一期</a></span></div>`;
  else if (E.date < todayStr) { banner = `<div class="stale"><span>☕ 这是 <b>${fmtD(E.date)}</b> 的报纸，今天的晨报还在印刷中，送达后会自动刷新。</span><span class="stale-nav">${nav}</span></div>`; }
  if (!wantDate && !window.EDITION) watchLatest();
  let body;
  try { body = masthead() + ticker() + `<main class="sheet">${banner ? `<div class="stale-wrap">${banner}</div>` : ""}${tldr()}${sections.map(section).join("")}${leftovers()}</main>` + footer(); }
  catch (err) { console.error(err); body = `<main class="sheet"><p class="unknown" style="margin-top:40px">这一期的数据格式有误：${esc(err.message)}</p></main>`; }
  app.innerHTML = body;
  try { const sy = sessionStorage.getItem("morning:sy"); if (sy != null) { sessionStorage.removeItem("morning:sy"); requestAnimationFrame(() => scrollTo(0, +sy)); } } catch { /* */ }
  document.title = `${P.name || "晨報"} · ${dateShort}`;

  /* ---------- 阅读时长 ---------- */
  const chars = ($("main").innerText || "").replace(/\s/g, "").length;
  $("#rt").textContent = Math.max(1, Math.round(chars / 500));

  /* ---------- 已读状态 ---------- */
  const blocks = $$(".blk");

  // 手机排版：小版块两个并排；过长的版块先折叠一截
  const mq = matchMedia("(max-width: 760px)");
  const SMALL = new Set(["stat", "fact", "word", "quote", "countdown", "sky", "weather", "flashcard", "quiz", "poll", "telegram", "correction", "meter"]);
  const FOLDABLE = new Set(["lead", "story", "opinion", "classifieds", "clipping", "recipe", "versus", "letters", "review", "onthisday", "vertical", "memoriam", "table", "list", "brief", "watchlist", "ranking", "markets", "agenda"]);
  const foldTall = () => {
    if (!mq.matches) return;
    blocks.forEach((b) => {
      if (!FOLDABLE.has(b.dataset.type) || b.classList.contains("inv") || b.classList.contains("fold") || b.classList.contains("unfold") || b.scrollHeight < 640) return;
      b.classList.add("fold");
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "fold-btn"; btn.innerHTML = "展开全部 ▾";
      btn.addEventListener("click", (e) => { e.stopPropagation(); b.classList.toggle("fold", false); b.classList.add("unfold"); btn.remove(); });
      b.appendChild(btn);
    });
  };
  const mobileLayout = () => {
    blocks.forEach((b) => {
      b.classList.toggle("half", false);
      b.classList.toggle("fold", false);
      b.classList.toggle("unfold", false);
      const old = b.querySelector(":scope > .fold-btn");
      if (old) old.remove();
    });
    if (!mq.matches) return;
    let run = [];
    const flush = () => { if (run.length % 2) run[run.length - 1].classList.toggle("half", false); run = []; };
    blocks.forEach((b) => {
      const small = SMALL.has(b.dataset.type) && (b.dataset.type !== "quote" || b.textContent.length < 90);
      if (small) {
        if (run.length && run[run.length - 1].nextElementSibling !== b) flush();
        b.classList.add("half"); run.push(b);
      } else flush();
    });
    flush();
    foldTall();
  };
  mobileLayout();
  mq.addEventListener("change", mobileLayout);
  const readSet = new Set(store.get(KEY + ":read", []));
  const toast = (msg) => {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), msg.length > 14 ? 2200 : 1400);
  };
  const countable = blocks.filter((b) => !b.classList.contains("t-notice"));
  const syncRead = (announce) => {
    let n = 0;
    countable.forEach((b) => { const r = readSet.has(b.dataset.id); b.classList.toggle("read", r); n += r; });
    $$(".read-n").forEach((e) => (e.textContent = n));
    $$(".read-t").forEach((e) => (e.textContent = countable.length));
    $$(".ring .fg").forEach((c) => (c.style.strokeDashoffset = 50.27 * (1 - n / (countable.length || 1))));
    if (announce && n === countable.length) toast("☕ 今日晨报已全部读完，祝你今天顺利！");
  };
  const toggleRead = (el, force) => {
    if (!el || el.classList.contains("t-notice")) return;
    const id = el.dataset.id;
    const on = force ?? !readSet.has(id);
    on ? readSet.add(id) : readSet.delete(id);
    store.set(KEY + ":read", [...readSet]);
    syncRead(on);
  };
  syncRead(false);

  /* ---------- 入场动画 & 数字滚动 ---------- */
  const countUp = (el) => {
    const raw = el.dataset.count, m = raw.match(/^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/);
    if (!m || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const target = parseFloat(m[2].replace(/,/g, "")), dec = (m[2].split(".")[1] || "").length, comma = m[2].includes(",");
    const t0 = performance.now(), dur = 1400;
    const fmt = (v) => { let s = v.toFixed(dec); if (comma) s = Number(s).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }); return m[1] + s + m[3]; };
    const step = (t) => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 4); el.textContent = fmt(target * e); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  const markIn = (el) => {
    if (el.classList.contains("in")) return;
    el.classList.add("in");
    $$("[data-count]", el).forEach(countUp);
    el.dispatchEvent(new CustomEvent("blk:in", { bubbles: true }));
  };
  // 只有首屏的版块淡入；往下的直接就在那里，快速滑动时不用等
  blocks.forEach((b) => { if (b.getBoundingClientRect().top > innerHeight) b.classList.add("still"); });
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((ents) => ents.forEach((en) => {
      if (!en.isIntersecting) return;
      const el = en.target;
      // 同一行的版块做一点错峰
      if (!el.classList.contains("still")) el.style.transitionDelay = ((+el.dataset.seq % 3) * 0.08).toFixed(2) + "s";
      markIn(el);
      io.unobserve(el);
    }), { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    blocks.forEach((b) => io.observe(b));
  } else blocks.forEach(markIn);

  /* ---------- 吸顶小报头 / 进度 / 当前版面 ---------- */
  const prog = $(".progress");
  const onScroll = () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    prog.style.setProperty("--p", h > 0 ? (scrollY / h).toFixed(4) : 0);
    document.body.classList.toggle("compact", $("#mast").getBoundingClientRect().bottom < 0);
    let cur = null;
    $$(".sec").forEach((s) => { if (s.getBoundingClientRect().top < 140) cur = s.dataset.sec; });
    $$(".nav a").forEach((a) => a.classList.toggle("on", a.dataset.sec === cur));
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- 主题 ---------- */
  const setTheme = (t) => {
    document.documentElement.dataset.theme = t;
    store.set("morning:theme", t);
    toast(t === "dark" ? "🌙 已切换到夜版" : "☀️ 已切换到日版");
  };
  const toggleTheme = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    window.MorningFx ? window.MorningFx.ink(() => setTheme(next)) : setTheme(next);
  };

  /* ---------- 当前版块 & 键盘 ---------- */
  let cur = -1;
  const setCur = (i, scroll = true) => {
    if (!blocks.length) return;
    cur = Math.max(0, Math.min(blocks.length - 1, i));
    blocks.forEach((b, j) => b.classList.toggle("cur", j === cur));
    const el = blocks[cur];
    markIn(el);
    if (scroll) {
      const r = el.getBoundingClientRect();
      const top = scrollY + r.top - (r.height > innerHeight * .7 ? 80 : (innerHeight - r.height) / 2);
      scrollTo({ top, behavior: "smooth" });
    }
  };
  // 从视口中找最靠近顶部的版块，作为 j/k 的起点
  const nearest = () => {
    let best = 0, bd = Infinity;
    blocks.forEach((b, i) => { const d = Math.abs(b.getBoundingClientRect().top - 90); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  const help = $("#help");
  const toggleHelp = (show) => { help.hidden = show === undefined ? !help.hidden : !show; };

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /input|textarea|select/i.test(e.target.tagName)) return;
    const k = e.key;
    const base = () => (cur < 0 || !blocks[cur].getBoundingClientRect || Math.abs(blocks[cur].getBoundingClientRect().top) > innerHeight * 1.5 ? nearest() : cur);
    if (k === "j" || k === "J") { const b = base(); setCur(cur < 0 ? b : b + 1); }
    else if (k === "k" || k === "K") { setCur(base() - 1); }
    else if (k === "x" || k === "X") { const b = cur < 0 ? nearest() : cur; setCur(b, false); toggleRead(blocks[b], true); setTimeout(() => setCur(b + 1), 280); }
    else if (k === "u" || k === "U") { if (cur >= 0) toggleRead(blocks[cur], false); }
    else if (k === "f" || k === "F") { if (cur < 0) setCur(nearest()); document.body.classList.toggle("focus"); toast(document.body.classList.contains("focus") ? "◉ 专注模式：J / K 切换文章" : "○ 退出专注模式"); }
    else if (k === "d" || k === "D") toggleTheme();
    else if (k === "/") { e.preventDefault(); openSearch(); }
    else if (k === "?") { e.preventDefault(); toggleHelp(); }
    else if (k === "b" || k === "B") openDrawer();
    else if ((k === "l" || k === "L" || k === "n" || k === "N" || k === "s" || k === "S") && cur >= 0) sendFb(blocks[cur], { l: "like", n: "dislike", s: "save" }[k.toLowerCase()]);
    else if (k === "Escape") { toggleHelp(false); document.body.classList.remove("focus"); }
    else if (/^[1-9]$/.test(k) && sections[+k - 1]) { $("#sec-" + CSS.escape(sections[+k - 1].id)).scrollIntoView({ behavior: "smooth" }); }
    else if (k === "g") scrollTo({ top: 0, behavior: "smooth" });
    else return;
  });

  /* ---------- 点击 ---------- */
  document.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]");
    if (act) {
      const a = act.dataset.act;
      if (a === "logout") { fetch("api/reader/logout", { method: "POST" }).finally(() => location.replace("login")); return; }
      if (a === "search") openSearch();
      else if (a === "saved") openDrawer();
      else if (a === "install" && installEvt) { installEvt.prompt(); installEvt = null; act.hidden = true; }
      else if (a === "drawer-close") closeDrawer();
      else if (a === "theme") toggleTheme();
      else if (a === "help") toggleHelp();
      else if (a === "read") toggleRead(act.closest(".blk"));
      return;
    }
    const li = e.target.closest(".ag li");
    if (li) {
      li.classList.toggle("done");
      const ul = li.parentElement;
      store.set(KEY + ":ag:" + ul.dataset.ag, $$("li", ul).map((x, i) => (x.classList.contains("done") ? i : -1)).filter((i) => i >= 0));
      return;
    }
    if (e.target === help) { toggleHelp(false); return; }
    const blk = e.target.closest(".blk");
    if (blk && !e.target.closest("a")) setCur(blocks.indexOf(blk), false);
  });

  /* ---------- 读者反馈 · 剪报夹 · 往期搜索 ---------- */
  const API = /^https?:$/.test(location.protocol) ? "api/reader/" : null;
  const fbLocal = store.get("morning:fb", {}); // 接口不可用时（本地预览）存在浏览器里
  let fbState = {}, itState = {}, savedList = [], useLocal = false;
  const applyFb = (el, st = {}) => { el.classList.toggle("liked", st.vote === 1); el.classList.toggle("disliked", st.vote === -1); el.classList.toggle("saved", !!st.saved); };
  const updSaved = () => $$(".sv-n").forEach((n) => (n.textContent = savedList.length || ""));
  (async () => {
    const r = API && !window.EDITION ? await getJSON(API + "state?date=" + E.date) : null;
    if (r && r.ok) { fbState = r.votes || {}; itState = r.items || {}; savedList = r.saved || []; }
    else {
      useLocal = true;
      Object.entries(fbLocal).forEach(([k, v]) => { const pp = k.split("#"); if (pp[0] !== E.date) return; if (pp.length === 3) { if (v.saved) itState[pp[1] + "#" + pp[2]] = true; } else fbState[pp[1]] = v; });
      savedList = Object.values(fbLocal).filter((v) => v.saved);
    }
    blocks.forEach((b) => fbState[b.dataset.id] && applyFb(b, fbState[b.dataset.id]));
    $$("[data-iid]").forEach((li) => li.classList.toggle("marked", !!itState[li.closest(".blk").dataset.id + "#" + li.dataset.iid]));
    updSaved();
    showFollowUps();
  })();
  function showFollowUps() {
    const tracked = new Set(savedList.filter((x) => x.item && x.date < E.date).map((x) => x.item));
    const hits = [];
    E.sections.forEach((sec) => sec.blocks.forEach((b, j) => {
      const bid = b.id || `${sec.id}-${j}`;
      [b, ...arr(b.items)].forEach((it) => { if (it && it.follow && tracked.has(it.follow)) hits.push({ bid, title: it.title || it.text || b.title || "" }); });
    }));
    const main = $("main");
    if (!hits.length || !main) return;
    const box = document.createElement("div");
    box.className = "follow-box";
    box.innerHTML = `<h3>🔔 你追踪的事有进展</h3><ul>${hits.map((h) => `<li><a href="#b-${encodeURIComponent(h.bid)}">${md(h.title)}</a></li>`).join("")}</ul>`;
    const anchor = scrollY > 50 && blocks.find((b) => b.getBoundingClientRect().bottom > 90);
    const before = anchor ? anchor.getBoundingClientRect().top : 0;
    main.prepend(box);
    if (anchor) { const d = anchor.getBoundingClientRect().top - before; if (Math.abs(d) > 1) scrollBy({ top: d, behavior: "instant" }); }
  }
  const sendFb = async (el, kind) => {
    if (!el || el.classList.contains("t-notice")) return;
    const id = el.dataset.id, was = fbState[id] || { vote: 0, saved: false }, next = { ...was };
    if (kind === "like") next.vote = was.vote === 1 ? 0 : 1;
    if (kind === "dislike") next.vote = was.vote === -1 ? 0 : -1;
    if (kind === "save") next.saved = !was.saved;
    fbState[id] = next; applyFb(el, next);
    toast(kind === "save" ? (next.saved ? "★ 已收藏" : "已取消收藏")
      : next.vote === 1 ? "👍 记下了：以后多来点这类" : next.vote === -1 ? "记下了：以后少推这类" : "已取消");
    const action = kind === "save" ? (next.saved ? "save" : "unsave") : next.vote === 1 ? "like" : next.vote === -1 ? "dislike" : "unvote";
    const payload = { date: E.date, block: id, action, title: el.dataset.title, type: el.dataset.type, section: el.dataset.sec, section_name: el.dataset.secname, tags: (el.dataset.tags || "").split(",").filter(Boolean) };
    const lk = E.date + "#" + id;
    if (!next.vote && !next.saved) delete fbLocal[lk]; else fbLocal[lk] = { ...payload, vote: next.vote, saved: next.saved };
    store.set("morning:fb", fbLocal);
    savedList = savedList.filter((x) => !(x.date === E.date && x.block === id));
    if (next.saved) savedList.unshift({ date: E.date, block: id, title: el.dataset.title, section_name: el.dataset.secname, type: el.dataset.type });
    updSaved();
    if (API && !useLocal) { try { await fetch(API + "feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); } catch { /* 离线时保存在本机 */ } }
  };
  const sendItem = async (li) => {
    const el = li.closest(".blk"), blk = el.dataset.id, iid = li.dataset.iid, k = blk + "#" + iid;
    const on = !itState[k];
    itState[k] = on; li.classList.toggle("marked", on);
    toast(on ? "🔔 开始追踪，有进展会告诉你" : "已停止追踪");
    const payload = { date: E.date, block: blk, item: iid, action: on ? "save" : "unsave", title: li.dataset.ititle, url: li.dataset.iurl, type: el.dataset.type, section: el.dataset.sec, section_name: el.dataset.secname, tags: (el.dataset.tags || "").split(",").filter(Boolean) };
    const lk = E.date + "#" + k;
    if (on) fbLocal[lk] = { ...payload, saved: true }; else delete fbLocal[lk];
    store.set("morning:fb", fbLocal);
    savedList = savedList.filter((x) => !(x.date === E.date && x.block === blk && x.item === iid));
    if (on) savedList.unshift({ date: E.date, block: blk, item: iid, title: li.dataset.ititle, url: li.dataset.iurl, section_name: el.dataset.secname, type: el.dataset.type });
    updSaved();
    if (API && !useLocal) { try { await fetch(API + "feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); } catch { /* 离线时保存在本机 */ } }
  };
  document.addEventListener("click", (e) => {
    const ib = e.target.closest("[data-it]");
    if (ib && ib.closest("[data-iid]")) { e.preventDefault(); e.stopPropagation(); sendItem(ib.closest("[data-iid]")); return; }
    const b = e.target.closest("[data-fb]");
    if (b && b.closest(".blk")) { e.stopPropagation(); sendFb(b.closest(".blk"), b.dataset.fb); }
  }, true);

  const latestDate = (ARCHIVE[0] || {}).date;
  const linkTo = (d, blk) => `${d === latestDate || (!latestDate && d === E.date) ? "./" : "?date=" + encodeURIComponent(d)}#b-${encodeURIComponent(blk)}`;
  const shortD = (d) => (d || "").slice(5).replace("-", "/");

  // 剪报夹（右侧抽屉）
  const drawer = document.createElement("aside");
  drawer.className = "drawer"; drawer.hidden = true;
  drawer.innerHTML = `<div class="drawer-card" role="dialog" aria-label="剪报夹"><header><h3>剪报夹</h3><span class="drawer-n"></span><button class="ibtn" data-act="drawer-close" aria-label="关闭">✕</button></header><ol class="drawer-list"></ol></div>`;
  document.body.appendChild(drawer);
  const drawInto = () => {
    const list = drawer.querySelector(".drawer-list");
    const li = (x, n) => `<li><a href="${linkTo(x.date, x.block)}"><time>${esc(shortD(x.date))}</time><span>${esc(x.title || "（无标题）")}</span><small>${esc(x.section_name || "")}</small></a>${x.item ? `<button type="button" class="untrack" data-untrack="${n}">停止追踪</button>` : ""}</li>`;
    const group = (name, f) => { const h = savedList.map((x, n) => (f(x) ? li(x, n) : "")).join(""); return h ? `<li class="drawer-h">${name}</li>${h}` : ""; };
    drawer.querySelector(".drawer-n").textContent = `${savedList.length} 条`;
    list.innerHTML = savedList.length ? group("🔔 追踪中", (x) => x.item) + group("★ 收藏", (x) => !x.item)
      : `<li class="drawer-empty">还没有内容。<br>点文章的 <b>星标</b> 收藏，点单条的 <b>铃铛</b> 追踪后续。</li>`;
  };
  const untrack = async (x) => {
    savedList = savedList.filter((y) => y !== x);
    const k = x.block + "#" + x.item;
    if (x.date === E.date) { itState[k] = false; $$("[data-iid]").forEach((el) => { if (el.closest(".blk").dataset.id + "#" + el.dataset.iid === k) el.classList.remove("marked"); }); }
    delete fbLocal[x.date + "#" + k]; store.set("morning:fb", fbLocal);
    updSaved(); drawInto(); toast("已停止追踪");
    if (API && !useLocal) { try { await fetch(API + "feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: x.date, block: x.block, item: x.item, action: "unsave" }) }); } catch { /* */ } }
  };
  const openDrawer = () => {
    const list = drawer.querySelector(".drawer-list");
    drawInto();
    drawer.hidden = false;
    requestAnimationFrame(() => drawer.classList.add("on"));
  };
  const closeDrawer = () => { drawer.classList.remove("on"); setTimeout(() => (drawer.hidden = true), 250); };
  drawer.addEventListener("click", (e) => { const u = e.target.closest("[data-untrack]"); if (u) { e.stopPropagation(); untrack(savedList[+u.dataset.untrack]); return; } if (e.target === drawer) closeDrawer(); if (e.target.closest(".drawer-list a")) closeDrawer(); });

  // 往期搜索
  const srch = document.createElement("div");
  srch.className = "srch"; srch.hidden = true;
  srch.innerHTML = `<div class="srch-card" role="dialog" aria-label="搜索往期"><div class="srch-in"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg><input type="search" placeholder="搜索往期晨报：关键词，空格分隔" autocomplete="off"><kbd>Esc</kbd></div><div class="srch-res"><p class="srch-tip">输入关键词，搜索所有往期的标题和正文。</p></div></div>`;
  document.body.appendChild(srch);
  const sIn = srch.querySelector("input"), sRes = srch.querySelector(".srch-res");
  const openSearch = () => { srch.hidden = false; requestAnimationFrame(() => { srch.classList.add("on"); sIn.focus(); sIn.select(); }); };
  const closeSearch = () => { srch.classList.remove("on"); setTimeout(() => (srch.hidden = true), 200); };
  const hl = (text, terms) => { let h = esc(text); terms.forEach((t) => { if (t) h = h.replace(new RegExp(esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`); }); return h; };
  const localSearch = (q) => { // 没有接口时只搜当前这一期
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return blocks.filter((b) => terms.every((t) => b.innerText.toLowerCase().includes(t))).map((b) => {
      const tx = b.innerText.replace(/\s+/g, " "), i = tx.toLowerCase().indexOf(terms[0]);
      return { date: E.date, block: b.dataset.id, section_name: b.dataset.secname, title: b.dataset.title, snippet: tx.slice(Math.max(0, i - 30), i + 60) };
    });
  };
  let sTimer = 0, sSeq = 0;
  sIn.addEventListener("input", () => {
    clearTimeout(sTimer);
    sTimer = setTimeout(async () => {
      const q = sIn.value.trim(), my = ++sSeq;
      if (!q) { sRes.innerHTML = '<p class="srch-tip">输入关键词，搜索所有往期的标题和正文。</p>'; return; }
      const r = API && !window.EDITION ? await getJSON(API + "search?q=" + encodeURIComponent(q)) : null;
      if (my !== sSeq) return;
      const list = r && r.ok ? r.results : localSearch(q), terms = q.split(/\s+/);
      sRes.innerHTML = list.length ? `<p class="srch-tip">找到 ${list.length} 条${r && r.ok ? "" : "（仅当前这一期）"}</p>` + list.map((x) => `<a class="srch-hit" href="${linkTo(x.date, x.block)}"><time>${esc(shortD(x.date))}</time><div><b>${hl(x.title || "（无标题）", terms)}</b><small>${esc(x.section_name || "")}</small><p>${hl(x.snippet || "", terms)}</p></div></a>`).join("")
        : `<p class="srch-tip">没有找到“${esc(q)}”。</p>`;
    }, 220);
  });
  sIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const a = sRes.querySelector(".srch-hit"); if (a) location.href = a.href; }
  });
  srch.addEventListener("click", (e) => { if (e.target === srch) closeSearch(); if (e.target.closest(".srch-hit")) closeSearch(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!srch.hidden) { e.stopImmediatePropagation(); closeSearch(); }
    else if (!drawer.hidden) { e.stopImmediatePropagation(); closeDrawer(); }
  }, true);

  // 链接里带 #b-xxx：滚到那一篇并闪一下
  const jumpToHash = () => {
    if (!location.hash.startsWith("#b-")) return;
    const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!el) return;
    markIn(el);
    setTimeout(() => { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 2400); }, 120);
  };
  addEventListener("hashchange", jumpToHash);
  jumpToHash();
  if (qs.get("search")) openSearch(); // 主屏快捷方式“搜索往期”

  /* ---------- 插件初始化 ---------- */
  inits.forEach((f) => { try { f(app, H); } catch (err) { console.error(err); } });

  /* ---------- 一次成型：字体到位、排好版、回到上次位置，再显示 ---------- */
  {
    const PK = KEY + ":pos";
    const saved = store.get(PK, null);
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    app.style.opacity = "0";
    const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
    let late = false;
    await Promise.race([fonts, new Promise((r) => setTimeout(() => { late = true; r(); }, 150))]); // 字体已缓存时一步到位；没缓存也只多等 0.15 秒
    foldTall();
    const el = saved && blocks.find((b) => b.dataset.id === saved.id);
    const place = () => scrollTo({ top: scrollY + el.getBoundingClientRect().top - Math.max(saved.off, 90 - el.offsetHeight), behavior: "instant" });
    const restore = el && !location.hash && scrollY < 50;
    if (restore) { markIn(el); place(); toast("已回到上次读到的位置"); }
    document.dispatchEvent(new CustomEvent("paper:ready", { detail: { date: E.date, restored: !!restore } }));
    app.style.opacity = "";
    if (late) {
      const y = scrollY;
      fonts.then(() => { foldTall(); if (restore && Math.abs(scrollY - y) < 5) place(); });
    }
    let timer = 0;
    const save = () => {
      if (scrollY < 400) { store.set(PK, null); return; }
      const top = blocks.find((b) => b.getBoundingClientRect().bottom > 90);
      if (top) store.set(PK, { id: top.dataset.id, off: Math.round(top.getBoundingClientRect().top) });
    };
    addEventListener("scroll", () => { clearTimeout(timer); timer = setTimeout(save, 250); }, { passive: true });
    addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
  }

  /* ---------- 往期下拉 ---------- */
  function archiveHtml(list, cur) {
    if (!list.length) return "";
    const e = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    return `<details class="arch"><summary>往期 ▾</summary><ol>${list.slice(0, 90).map((a, i) => `<li><a href="${i === 0 ? "./" : "?date=" + e(a.date)}" class="${a.date === cur ? "on" : ""}"><time>${e(a.date.slice(5).replace("-", "/"))}</time><span>${e(a.title || "")}</span>${a.issue ? `<em>${e(a.issue)}期</em>` : ""}</a></li>`).join("")}</ol></details>`;
  }

  /* ---------- 空白页：还没有任何一期 / 指定日期不存在 ---------- */
  function renderEmpty(root, list, want, todayS) {
    const d = new Date((want || todayS) + "T07:00:00");
    const long = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(d);
    let lunar = "";
    try { lunar = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { month: "long", day: "numeric" }).format(d); } catch { /* */ }
    const last = list[0];
    const e = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const fmt = (x) => { const [, m, dd] = x.split("-"); return `${+m}月${+dd}日`; };
    root.innerHTML = `<div class="sheet empty-page"><header class="mast">
      <div class="mast-top"><div class="l">${archiveHtml(list, "")}</div><div class="c">${long}${lunar ? ` · 农历${lunar}` : ""}</div><div class="r"><button class="ibtn" data-act="theme" title="日版 / 夜版">◐</button></div></div>
      <div class="mast-en">The Daybreak Ledger</div>
      <h1 class="mast-title"><span>晨</span><span style="animation-delay:.14s">報</span></h1>
      <div class="mast-motto">每天七点，世界在这里折好等你</div>
      <div class="rule-double"></div></header>
      <section class="empty">
        <div class="press" aria-hidden="true"><span class="roll"></span><span class="sheet-out"><i></i><i></i><i></i><i></i></span><span class="roll"></span></div>
        <h2>${want ? `${fmt(want)} 没有出版` : "今日晨报 · 尚未付印"}</h2>
        <p>${want ? "这一天的报纸不存在，或已被撤下。" : "AI 编辑部正在排版。内容送达后，这里会自动出现。"}</p>
        <div class="empty-act">${last ? `<a class="empty-btn" href="${want ? "./" : "?date=" + e(last.date)}">${want ? "回到最新一期" : `翻阅最近一期 · ${fmt(last.date)}`}</a>` : ""}</div>
        <div class="empty-dots"><span></span><span></span><span></span></div>
      </section></div>`;
    document.title = "晨報 · 等待付印";
    document.addEventListener("click", (ev) => {
      if (ev.target.closest('[data-act="theme"]')) {
        const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = t;
        try { localStorage.setItem("morning:theme", JSON.stringify(t)); } catch { /* */ }
      }
    });
    if (!want) setInterval(async () => {
      try { const r = await fetch("editions/latest.json", { cache: "no-store" }); if (r.ok) location.reload(); } catch { /* */ }
    }, 60000);
  }
})();
