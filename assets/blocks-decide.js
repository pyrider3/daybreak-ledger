/* 决断版块：读者在页面上拍板，结果存到服务器，总编用 /api/decisions 读回去 */
(window.MORNING_PLUGINS = window.MORNING_PLUGINS || []).push((H) => {
  const { esc, md, E, toast } = H;
  const DATA = {};
  const LATER = "稍后再说";
  const arr = (v) => (Array.isArray(v) ? v : []);
  const opts = (b) => {
    const o = arr(b.options).length ? b.options : b.mode === "yesno" ? ["同意", "不同意"] : b.mode === "triage" ? ["做", "推迟", "不做"] : b.mode === "swipe" ? ["不要", "要"] : b.mode === "checklist" ? ["完成"] : b.mode === "scale" ? ["1", "2", "3", "4", "5"] : [];
    return o.map((x) => (typeof x === "object" ? x : { label: String(x) }));
  };
  const btn = (o) => `<button type="button" class="dc-o" data-v="${esc(o.label)}" aria-pressed="false"><b>${esc(o.label)}${o.recommend ? '<i class="dc-rec">推荐</i>' : ""}</b>${o.desc ? `<small>${md(o.desc)}</small>` : ""}</button>`;
  const itemId = (it, i) => String(it.id || "n" + i);

  const PER = ["triage", "swipe", "checklist"];
  const itHtml = (it) => `<div class="dc-it"><b>${md(it.title || it.text || it.label)}</b>${it.desc ? `<small>${md(it.desc)}</small>` : ""}</div>`;
  const li = (it, i, inner, cls) => `<li${cls ? ` class="${cls}"` : ""} data-item="${esc(it.id || "")}" data-k="${esc(itemId(it, i))}" data-name="${esc(it.title || it.text || it.label || "")}">${inner}</li>`;
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
  const field = (f) => {
    const t = f.type || "text", name = `data-f="${esc(f.label)}"`;
    const input = t === "select" ? `<select ${name}><option value="">请选择</option>${arr(f.options).map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : t === "toggle" ? `<input type="checkbox" class="dc-sw" ${name}>`
      : `<input type="${t}" ${name} maxlength="200" placeholder="${esc(f.placeholder || "")}">`;
    return `<label class="dc-field dc-f-${t}"><span>${esc(f.label)}</span>${input}</label>`;
  };
  const body = (b, mode) => {
    if (mode === "text") return "";
    if (mode === "triage") return `<ul class="dc-list">${arr(b.items).map((it, i) => li(it, i, `${itHtml(it)}<div class="dc-row">${opts(b).map(btn).join("")}</div>`)).join("")}</ul>`;
    if (mode === "checklist") return `<div class="dc-prog"><i></i></div><ul class="dc-list dc-check">${arr(b.items).map((it, i) => li(it, i, `<button type="button" class="dc-o dc-tick" data-v="完成" aria-pressed="false" aria-label="完成">✓</button>${itHtml(it)}`)).join("")}</ul>`;
    if (mode === "swipe") return `<div class="dc-deck"><ul>${arr(b.items).map((it, i) => li(it, i, `${itHtml(it)}<div class="dc-row">${opts(b).map(btn).join("")}</div>`, "dc-card")).join("")}</ul><p class="dc-end">都看完了</p></div><div class="dc-deckbar"><span class="dc-count"></span><button type="button" class="dc-undo">↶ 撤回上一张</button></div>`;
    if (mode === "rank") return `<ol class="dc-rank">${arr(b.items).map((it, i) => li(it, i, `<span class="dc-grip" aria-hidden="true">⠿</span>${itHtml(it)}<button type="button" class="dc-mv" data-d="-1" aria-label="上移">↑</button><button type="button" class="dc-mv" data-d="1" aria-label="下移">↓</button>`)).join("")}</ol>`;
    if (mode === "slider" || mode === "number") {
      const min = num(b.min, 0), max = num(b.max, 100), step = num(b.step, 1), v = num(b.value, mode === "slider" ? Math.round((min + max) / 2) : min);
      const range = `min="${min}" max="${max}" step="${step}" value="${v}" data-unit="${esc(b.unit || "")}"`;
      return mode === "slider"
        ? `<div class="dc-slide"><output>${v}${esc(b.unit || "")}</output><input type="range" class="dc-val" ${range} aria-label="拖动选择"><div class="dc-ends"><span>${esc(b.minLabel || min)}</span><span>${esc(b.maxLabel || max)}</span></div></div>`
        : `<div class="dc-step"><button type="button" data-s="-1" aria-label="减少">−</button><input type="number" class="dc-val" inputmode="decimal" ${range}><em>${esc(b.unit || "")}</em><button type="button" data-s="1" aria-label="增加">＋</button></div>`;
    }
    if (mode === "date") return `<input class="dc-val dc-date" type="${b.time ? "datetime-local" : "date"}" aria-label="选日期">`;
    if (mode === "form") return `<div class="dc-form">${arr(b.fields).map(field).join("")}</div>`;
    return `<div class="dc-opts dc-${esc(mode)}">${opts(b).map(btn).join("")}</div>`;
  };

  const render = (b, id) => {
    const mode = b.mode || "single";
    DATA[id] = b;
    const main = body(b, mode);
    const send = ["multi", "text", "rank", "slider", "number", "date", "form"].includes(mode);
    return `<div class="dc" data-dc="${esc(id)}" data-mode="${esc(mode)}"><div class="dc-h"><span>待你拍板</span>${b.due ? `<em>期限 ${esc(b.due)}</em>` : ""}</div><h3 class="h2">${md(b.title)}</h3>${b.context ? `<p class="dc-ctx">${md(b.context)}</p>` : ""}${main}
      <textarea class="dc-note" rows="${mode === "text" ? 3 : 1}" maxlength="1000" placeholder="${esc(b.placeholder || (mode === "text" ? "写下你的决定…" : "备注（可不填）"))}" aria-label="备注"></textarea>
      <div class="dc-foot">${send ? '<button type="button" class="dc-send">确定</button>' : ""}<button type="button" class="dc-later">${LATER}</button><span class="dc-state" role="status"></span></div></div>`;
  };

  const init = () => {
    const boxes = [...document.querySelectorAll(".dc")];
    const api = async (path, body) => {
      const r = await fetch("/api/reader/" + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      return r.json();
    };
    const picked = (el) => [...el.querySelectorAll('.dc-o[aria-pressed="true"]')].map((x) => x.dataset.v);
    const paint = (el, choice) => el.querySelectorAll(".dc-o").forEach((x) => x.setAttribute("aria-pressed", String(choice.includes(x.dataset.v))));
    const buzz = () => navigator.vibrate && navigator.vibrate(12);

    /* 悬浮按钮：还剩几件没定，点一下跳到下一件 */
    const chip = document.createElement("button");
    chip.type = "button"; chip.className = "dc-chip"; chip.hidden = true;
    document.body.appendChild(chip);
    const open = () => boxes.filter((x) => !x.classList.contains("done") && !x.classList.contains("later"));
    let at = -1, had = false;
    const tally = () => {
      const n = open().length;
      chip.hidden = !boxes.length || (!n && !had);
      chip.textContent = n ? `待定 ${n} 件 ↓` : "✓ 都定了";
      chip.classList.toggle("ok", !n);
      if (n) had = true;
      else if (had) setTimeout(() => (chip.hidden = true), 2000);
    };
    chip.addEventListener("click", () => {
      const o = open();
      if (!o.length) return;
      o[(at = (at + 1) % o.length)].closest(".blk").scrollIntoView({ behavior: "smooth", block: "center" });
    });

    /* 按页面上的现状刷新进度和“已定”标记 */
    const sync = (box) => {
      const mode = box.dataset.mode, items = [...box.querySelectorAll("li[data-item]")];
      if (!PER.includes(mode)) return;
      const n = items.filter((x) => x.querySelector('[aria-pressed="true"]')).length;
      box.classList.toggle("done", n === items.length);
      if (n) box.classList.remove("later");
      if (mode === "checklist") box.querySelector(".dc-prog i").style.width = `${(n / items.length) * 100}%`;
      if (mode === "swipe") {
        let top = false;
        items.forEach((x) => {
          const gone = Boolean(x.querySelector('[aria-pressed="true"]'));
          x.classList.toggle("gone", gone);
          x.classList.toggle("top", !gone && !top);
          if (!gone) top = true;
          if (!gone) x.style.transform = "";
        });
        box.querySelector(".dc-end").hidden = n !== items.length;
        box.querySelector(".dc-count").textContent = `${n} / ${items.length}`;
        box.querySelector(".dc-undo").hidden = !n;
      }
    };

    /* 需要点“确定”的几种：收集当前值 */
    const collect = (box) => {
      const mode = box.dataset.mode;
      if (mode === "multi") return picked(box);
      if (mode === "text") return box.querySelector(".dc-note").value.trim() ? ["已回复"] : [];
      if (mode === "rank") return [...box.querySelectorAll(".dc-rank li")].map((x, i) => `${i + 1}. ${x.dataset.name}`);
      if (mode === "form") return [...box.querySelectorAll("[data-f]")].map((x) => [x.dataset.f, x.type === "checkbox" ? (x.checked ? "是" : "否") : x.value.trim()]).filter(([, v]) => v).map(([k, v]) => `${k}：${v}`);
      const v = box.querySelector(".dc-val");
      return v.value ? [v.value.replace("T", " ") + (v.dataset.unit || "")] : [];
    };
    /* 把存过的值放回页面 */
    const restore = (box, choice) => {
      const mode = box.dataset.mode;
      if (choice[0] === LATER) return;
      if (mode === "rank") {
        const ol = box.querySelector(".dc-rank");
        choice.forEach((c) => { const x = [...ol.children].find((y) => y.dataset.name === c.replace(/^\d+\. /, "")); if (x) ol.appendChild(x); });
      } else if (mode === "form") {
        box.querySelectorAll("[data-f]").forEach((x) => {
          const hit = choice.find((c) => c.startsWith(x.dataset.f + "："));
          if (!hit) return;
          const v = hit.slice(x.dataset.f.length + 1);
          if (x.type === "checkbox") x.checked = v === "是"; else x.value = v;
        });
      } else if (["slider", "number", "date"].includes(mode)) {
        const v = box.querySelector(".dc-val"), raw = v.dataset.unit ? choice[0].replace(v.dataset.unit, "") : choice[0];
        v.value = mode === "date" ? raw.replace(" ", "T") : raw;
        const out = box.querySelector("output"); if (out) out.textContent = choice[0];
      } else paint(box, choice);
    };

    boxes.forEach((box) => {
      const id = box.dataset.dc, mode = box.dataset.mode, note = box.querySelector(".dc-note"), state = box.querySelector(".dc-state");
      const saved = new Map(), history = []; // 每一项最后一次存下的选择；翻卡的顺序
      box.saved = saved;
      let queue = Promise.resolve(); // 连续点击时按顺序保存
      const save = (item, choice) => {
        state.textContent = "保存中…";
        const noteText = item ? "" : note.value;
        queue = queue.then(async () => {
          try {
            await api("decide", { date: E.date, block: id, item, choice, note: noteText });
            saved.set(item, choice);
            const later = !item && choice[0] === LATER;
            if (!PER.includes(mode)) box.classList.toggle("done", choice.length > 0 && !later);
            box.classList.toggle("later", later);
            sync(box); tally();
            state.textContent = later ? "先放着，之后还会提醒" : choice.length ? "✓ 记下了" : "已保存";
          } catch {
            state.textContent = "没存上，请再点一次";
            toast("没存上：检查网络或重新登录");
          }
        });
      };
      const pick = (li, v) => { // 逐项的几种：选一项
        paint(li, v ? [v] : []);
        sync(box); tally(); buzz();
        save(li.dataset.item, v ? [v] : []);
      };
      box.addEventListener("click", (e) => {
        e.stopPropagation();
        const o = e.target.closest(".dc-o"), mv = e.target.closest(".dc-mv"), st = e.target.closest("[data-s]");
        if (o) {
          const li = o.closest("li"), was = o.getAttribute("aria-pressed") === "true";
          if (mode === "multi") { o.setAttribute("aria-pressed", String(!was)); state.textContent = "点“确定”保存"; return; }
          if (li) { if (mode === "swipe") history.push(li); pick(li, was ? "" : o.dataset.v); return; }
          paint(box, was ? [] : [o.dataset.v]);
          buzz();
          save("", was ? [] : [o.dataset.v]);
        } else if (mv) {
          const li = mv.closest("li"), up = mv.dataset.d === "-1", other = up ? li.previousElementSibling : li.nextElementSibling;
          if (other) { up ? other.before(li) : other.after(li); state.textContent = "点“确定”保存"; }
        } else if (st) {
          const v = box.querySelector(".dc-val");
          st.dataset.s === "1" ? v.stepUp() : v.stepDown();
          state.textContent = "点“确定”保存";
        } else if (e.target.closest(".dc-undo")) {
          const li = history.pop() || [...box.querySelectorAll("li.gone")].pop();
          if (li) pick(li, "");
        } else if (e.target.closest(".dc-send")) {
          const choice = collect(box);
          if (!choice.length) { state.textContent = "先选一项或写点什么"; return; }
          buzz();
          save("", choice);
        } else if (e.target.closest(".dc-later")) {
          if (!PER.includes(mode)) paint(box, []);
          save("", [LATER]);
        }
      });
      box.addEventListener("input", (e) => {
        if (e.target.type === "range") box.querySelector("output").textContent = e.target.value + (e.target.dataset.unit || "");
      });
      note.addEventListener("change", () => {
        if (mode === "text") return;
        save("", saved.get("") || (mode === "multi" ? picked(box) : []));
      });
      // 在版块里打字、拖动时不触发整页快捷键和长按放大
      box.addEventListener("keydown", (e) => e.stopPropagation());
      box.addEventListener("pointerdown", (e) => e.stopPropagation());

      /* 拖动：翻卡左右划，排序上下拖手柄 */
      box.addEventListener("pointerdown", (e) => {
        const card = e.target.closest(".dc-card.top"), grip = e.target.closest(".dc-grip");
        if (grip) {
          e.preventDefault();
          const li = grip.closest("li");
          li.classList.add("drag");
          const move = (ev) => {
            const prev = li.previousElementSibling, next = li.nextElementSibling;
            const mid = (x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; };
            if (prev && ev.clientY < mid(prev)) prev.before(li);
            else if (next && ev.clientY > mid(next)) next.after(li);
          };
          const up = () => { li.classList.remove("drag"); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); state.textContent = "点“确定”保存"; };
          addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
        } else if (card && !e.target.closest("button")) {
          const x0 = e.clientX;
          let dx = 0;
          const move = (ev) => { dx = ev.clientX - x0; card.style.transition = "none"; card.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`; };
          const up = (ev) => {
            removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
            card.style.transition = "";
            const o = opts(DATA[id]);
            if (ev.type === "pointerup" && Math.abs(dx) > 90 && o.length > 1) { history.push(card); card.style.transform = ""; pick(card, o[dx > 0 ? o.length - 1 : 0].label); }
            else card.style.transform = "";
          };
          addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
        }
      });
      sync(box);
    });
    tally();

    if (window.EDITION) return;
    api("state?date=" + E.date).then((r) => {
      boxes.forEach((box) => {
        const id = box.dataset.dc, b = DATA[id];
        const mine = (item) => { const v = (r.decisions || {})[`${id}#${item}`]; return v && v.title === b.title ? v : null; };
        const whole = mine("");
        const later = Boolean(whole) && whole.choice[0] === LATER;
        if (whole) { box.querySelector(".dc-note").value = whole.note; box.saved.set("", whole.choice); }
        if (PER.includes(box.dataset.mode)) {
          box.querySelectorAll("li[data-item]").forEach((li) => { const v = mine(li.dataset.item); if (v) paint(li, v.choice); });
          box.classList.toggle("later", later);
          sync(box);
        } else if (whole) {
          restore(box, whole.choice);
          box.classList.toggle("later", later);
          box.classList.toggle("done", !later && whole.choice.length > 0);
        }
        if (whole) box.querySelector(".dc-state").textContent = later ? "先放着，之后还会提醒" : "✓ 记下了";
      });
      tally();
      const wait = arr(r.pending);
      const main = document.querySelector("main");
      if (wait.length && main) {
        const el = document.createElement("details");
        el.className = "dc-wait";
        el.innerHTML = `<summary>之前还有 ${wait.length} 件事没定</summary><ul>${wait.map((x) => `<li><a href="?date=${esc(x.date)}#b-${esc(x.block)}">${esc(x.title)}</a><small>${esc(x.date.slice(5))}</small></li>`).join("")}</ul>`;
        main.prepend(el);
      }
    }).catch(() => {});
  };

  return { blocks: { decide: { render, span: 6 } }, init };
});
