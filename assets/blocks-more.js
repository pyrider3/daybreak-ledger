/* ==========================================================
   晨報 · 说明类版块（5 种）
   infographic 一图看懂 · interview 人物专访 · profile 人物简介卡
   glossary 名词解释 · compare 对比表（前后 / 两款）
   ========================================================== */
(window.MORNING_PLUGINS = window.MORNING_PLUGINS || []).push((H) => {
  "use strict";
  const { esc, md, pad2, kicker, bt, halftone } = H;
  const arr = (v) => (Array.isArray(v) ? v : []);
  const initials = (s) => String(s || "?").replace(/\s+/g, "").slice(0, 2);

  const blocks = {
    /* ---------- 一图看懂：步骤 / 流程 ---------- */
    infographic: {
      span: 12,
      render: (b) => {
        const steps = arr(b.steps);
        const mode = b.layout === "vertical" ? "vert" : "flow";
        return `${kicker(b.kicker)}${bt(b.title || "一图看懂", b.en || "EXPLAINED")}${b.deck ? `<p class="ig-deck">${md(b.deck)}</p>` : ""}<ol class="ig ${mode}" style="--n:${steps.length}">${steps.map((s, i) => {
          const o = typeof s === "string" ? { title: s } : s;
          return `<li class="ig-s${o.hot ? " hot" : ""}"><span class="ig-n">${o.icon ? esc(o.icon) : pad2(i + 1)}</span><div class="ig-b"><h4>${md(o.title)}</h4>${o.text ? `<p>${md(o.text)}</p>` : ""}${o.tag ? `<em>${esc(o.tag)}</em>` : ""}</div></li>`;
        }).join("")}</ol>${b.note ? `<p class="ig-note">${md(b.note)}</p>` : ""}`;
      },
    },

    /* ---------- 人物专访：一问一答 ---------- */
    interview: {
      span: 8,
      render: (b) => {
        const p = b.person || {};
        const pic = p.image ? halftone({ seed: p.name, ratio: "1 / 1", ...p.image }) : `<span class="iv-ini">${esc(initials(p.name))}</span>`;
        return `${kicker(b.kicker || "人物专访")}<div class="iv-head"><div class="iv-pic">${pic}</div><div><h3 class="iv-t">${md(b.title || p.name || "")}</h3>${p.name ? `<div class="iv-who"><b>${esc(p.name)}</b>${p.title ? ` · ${esc(p.title)}` : ""}</div>` : ""}</div></div>${b.deck ? `<p class="iv-deck">${md(b.deck)}</p>` : ""}<dl class="iv">${arr(b.qa).map((x) => `<div class="iv-q"><dt><i>问</i>${md(x.q)}</dt><dd><i>答</i><div>${md(x.a)}</div></dd></div>`).join("")}</dl>${b.source ? `<p class="iv-src">${b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.source)} →</a>` : esc(b.source)}</p>` : ""}`;
      },
    },

    /* ---------- 人物简介卡 ---------- */
    profile: {
      span: 4,
      render: (b) => {
        const pic = b.image ? halftone({ seed: b.name, ratio: "1 / 1", ...b.image }) : `<span class="pf-ini">${esc(initials(b.name))}</span>`;
        const facts = arr(b.facts);
        return `<div class="pf"><div class="pf-lab">${esc(b.label || "人物")}</div><div class="pf-top"><div class="pf-pic">${pic}</div><div><h3>${esc(b.name)}</h3>${b.title ? `<div class="pf-role">${esc(b.title)}</div>` : ""}${b.org ? `<div class="pf-org">${esc(b.org)}</div>` : ""}</div></div>${b.summary ? `<p class="pf-sum">${md(b.summary)}</p>` : ""}${facts.length ? `<dl class="pf-f">${facts.map((f) => `<div><dt>${esc(f.k)}</dt><dd>${md(f.v)}</dd></div>`).join("")}</dl>` : ""}${arr(b.tags).length ? `<div class="pf-tags">${b.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join("")}</div>` : ""}${b.url ? `<a class="pf-go" href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.source || "更多")} →</a>` : ""}</div>`;
      },
    },

    /* ---------- 名词解释侧栏 ---------- */
    glossary: {
      span: 4,
      cls: "gl-box",
      render: (b) => `<div class="gls"><div class="gls-h"><b>${esc(b.title || "名词解释")}</b><span>${esc(b.en || "GLOSSARY")}</span></div><dl>${arr(b.items).map((it) => `<div><dt>${esc(it.term)}${it.en ? `<small>${esc(it.en)}</small>` : ""}</dt><dd>${md(it.definition || it.text || "")}</dd></div>`).join("")}</dl></div>`,
    },

    /* ---------- 对比表：前后 / 两款 ---------- */
    compare: {
      span: 8,
      render: (b) => {
        const L = b.left || {}, R = b.right || {};
        const ba = b.mode === "beforeafter";
        const cell = (v, win) => `<div class="cp-c${win ? " win" : ""}">${md(v == null ? "—" : v)}</div>`;
        return `${kicker(b.kicker)}${bt(b.title || (ba ? "前后对比" : "对比"), b.en || "COMPARE")}<div class="cp${ba ? " ba" : ""}"><div class="cp-h"><span></span><div class="cp-l"><b>${esc(L.label)}</b>${L.sub ? `<small>${esc(L.sub)}</small>` : ""}</div>${ba ? '<span class="cp-ar" aria-hidden="true">→</span>' : ""}<div class="cp-r"><b>${esc(R.label)}</b>${R.sub ? `<small>${esc(R.sub)}</small>` : ""}</div></div>${arr(b.rows).map((r) => `<div class="cp-row"><div class="cp-k">${esc(r.k)}</div>${cell(r.a, r.win === "a")}${ba ? "<span></span>" : ""}${cell(r.b, r.win === "b")}</div>`).join("")}</div>${b.verdict ? `<p class="cp-v"><b>结论</b>${md(b.verdict)}</p>` : ""}`;
      },
    },
  };

  return { blocks };
});
