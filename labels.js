/* Orbit: Label the diagram.
   Any notes diagram with three or more labels can be turned into a test: the labels are hidden
   behind numbers and you type what each one is. Labels are the ones drawn with a leader line
   (L() in notes/figs-*.js) plus any text with the class "lq".
   - In the notes: a "Label it" button under each such diagram tests you there and then.
   - On Biology, Chemistry, Physics and Geography: a "Label diagrams" tab lists every one, with your best score.
   Best scores are saved to your account (data/users/<uid>/labels). */
(function () {
  "use strict";
  const H = OrbitUtil.esc;
  const Doc = window.orbitDoc || ((n, d) => ({ data: JSON.parse(JSON.stringify(d)), save() {}, on() {} }));
  const prog = Doc("labels", { best: {} });
  const FIGS = () => window.NOTE_FIGS || {};
  const TAB_SUBJECTS = ["bio", "chem", "phys", "geo"];
  const MIN = 3;

  /* ---------- the labels in a diagram ---------- */
  const lineText = t => { const sp = [...t.querySelectorAll("tspan")]; return (sp.length ? sp.map(x => x.textContent.trim()) : [t.textContent.trim()]).filter(Boolean); };
  function labelEls(svg) {
    const out = [];
    svg.querySelectorAll("circle.dn").forEach(c => { const t = c.nextElementSibling; if (t && t.tagName.toLowerCase() === "text" && lineText(t).length) out.push(t); });
    svg.querySelectorAll("text.lq").forEach(t => { if (!out.includes(t) && lineText(t).length) out.push(t); });
    return out;
  }
  const counts = new Map();
  function countOf(key) {
    if (counts.has(key)) return counts.get(key);
    const art = FIGS()[key]; let n = 0;
    if (typeof art === "string" && art.startsWith("<svg")) { const tp = document.createElement("template"); tp.innerHTML = art; const svg = tp.content.querySelector("svg"); n = svg ? labelEls(svg).length : 0; }
    counts.set(key, n);
    return n;
  }
  const eligible = key => countOf(key) >= MIN;

  /* ---------- every diagram, with where it lives in the notes ---------- */
  let LIST = null;
  document.addEventListener("orbit:notes", () => { LIST = null; });
  function list() {
    if (LIST) return LIST;
    LIST = [];
    const seen = new Set();
    (typeof ALL_SUBS !== "undefined" ? ALL_SUBS : []).forEach(s => {
      const def = s.topic.def, n = (typeof NOTES !== "undefined" && (NOTES[s.topic.id] || {})[s.name]) || (def.mxn && (def.mxn[s.topic.id] || {})[s.name]) || null;
      ((n && n.figs) || []).forEach(([, key, cap]) => {
        if (seen.has(def.id + "|" + key) || !eligible(key)) return;
        seen.add(def.id + "|" + key);
        LIST.push({ key, def, topic: s.topic.name, sub: s.name, title: titleOf(key, cap) });
      });
    });
    return LIST;
  }
  function titleOf(key, cap) {
    const art = FIGS()[key] || "", m = art.match(/aria-label="([^"]+)"/);
    return (m && m[1]) || (cap ? String(cap).replace(/<[^>]+>/g, "") : key);
  }

  /* ---------- marking a typed label ---------- */
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[₀-₉]/g, d => String(d.charCodeAt(0) - 8320)).replace(/[−–—]/g, "-")
    .replace(/[^a-z0-9+\-= ]/g, " ").replace(/\s+/g, " ").trim().replace(/^(the|a|an) /, "");
  const single = s => s.replace(/^permanent /, "").replace(/ies$/, "y").replace(/(?<=[a-z]{3})(es|s)$/, "");
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 3) return 9;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  /* The answers accepted for a label: all of it, the part before any "(" or ":", and for a name
     with a description on the lines below it (Crust / thin, solid rock …), the first line. */
  function keysOf(lines) {
    const full = lines.join(" "), out = [full, full.split(/\s*[(:]/)[0]];
    if (lines.length > 1 && lines.slice(1).join(" ").length > 12) out.push(lines[0]);
    return [...new Set(out.map(norm).filter(Boolean))];
  }
  function right(typed, lines) {
    const a = single(norm(typed));
    if (!a) return false;
    return keysOf(lines).some(k => {
      const b = single(k);
      if (a === b || a.replace(/ /g, "") === b.replace(/ /g, "")) return true;
      const tol = b.length >= 9 ? 2 : b.length >= 5 ? 1 : 0;
      return lev(a, b) <= tol;
    });
  }

  /* ---------- a test on one diagram ---------- */
  function mount(host, key, opts = {}) {
    host.innerHTML = `<div class="lq" data-key="${H(key)}">
        <div class="lq-art nfig">${FIGS()[key] || ""}</div>
        <ol class="lq-list"></ol>
        <div class="lq-acts"><button type="button" class="primary" data-lq="check">Check</button><button type="button" class="chip" data-lq="show">Show the answers</button><button type="button" class="chip" data-lq="again" hidden>Try again</button>${opts.done ? `<button type="button" class="chip" data-lq="done">${H(opts.done)}</button>` : ""}</div>
        <p class="lq-score" aria-live="polite"></p>
      </div>`;
    const box = host.querySelector(".lq"), svg = box.querySelector("svg");
    const els = svg ? labelEls(svg) : [];
    // Number them top to bottom, then left to right, as a printed question would
    const items = els.map(t => ({ t, lines: lineText(t), bb: t.getBBox() }))
      .sort((a, b) => (Math.round(a.bb.y / 12) - Math.round(b.bb.y / 12)) || (a.bb.x - b.bb.x));
    const NS = "http://www.w3.org/2000/svg";
    items.forEach((it, i) => {
      it.t.classList.add("lq-hide");
      const anchor = it.t.getAttribute("text-anchor") || "start", w = 26, h = 19, bb = it.bb;
      const x = anchor === "end" ? bb.x + bb.width - w : anchor === "middle" ? bb.x + bb.width / 2 - w / 2 : bb.x;
      const y = bb.y + Math.min(bb.height, 17) / 2 - h / 2;
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "lq-m"); g.dataset.i = i;
      g.innerHTML = `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w}" height="${h}" rx="9.5"/><text x="${(x + w / 2).toFixed(1)}" y="${(y + 13.5).toFixed(1)}" text-anchor="middle">${i + 1}</text>`;
      it.t.parentNode.appendChild(g);
      it.m = g;
    });
    box.querySelector(".lq-list").innerHTML = items.map((it, i) => `<li data-i="${i}"><span class="lq-n">${i + 1}</span><input class="input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="${i === items.length - 1 ? "done" : "next"}" aria-label="Label ${i + 1}"><span class="lq-fb"></span></li>`).join("");
    const st = { items, checked: false, got: 0, key };
    box._lq = st;
    return box;
  }
  function reveal(it, cls) { it.t.classList.remove("lq-hide"); it.m.classList.add("lq-gone"); if (cls) it.t.classList.add(cls); }
  function score(box) {
    const st = box._lq, n = st.items.length, got = st.items.filter(it => it.ok).length;
    st.got = got;
    const p = box.querySelector(".lq-score");
    p.innerHTML = `<b>${got}</b> out of ${n}${got === n ? " · every label right" : ""}`;
    const best = prog.data.best || {}, old = best[st.key];
    if (!old || got > old.got || old.of !== n) { prog.data.best = Object.assign({}, best, { [st.key]: { got, of: n, at: Date.now() } }); prog.save(); }
  }
  function check(box) {
    const st = box._lq;
    st.checked = true;
    st.items.forEach((it, i) => {
      const li = box.querySelector(`.lq-list li[data-i="${i}"]`), inp = li.querySelector("input"), fb = li.querySelector(".lq-fb");
      it.ok = right(inp.value, it.lines);
      inp.readOnly = true;
      li.dataset.ok = it.ok;
      fb.innerHTML = it.ok ? `<span class="lq-tick" aria-label="Right">✓</span>` : `<span class="lq-ans">${H(it.lines.join(" "))}</span><button type="button" class="chip sm" data-lq="mine" data-i="${i}">I was right</button>`;
      reveal(it, it.ok ? "lq-ok" : "lq-no");
    });
    box.querySelector('[data-lq="check"]').hidden = true;
    box.querySelector('[data-lq="show"]').hidden = true;
    box.querySelector('[data-lq="again"]').hidden = false;
    score(box);
  }
  function showAll(box) {
    box._lq.items.forEach((it, i) => { reveal(it); const li = box.querySelector(`.lq-list li[data-i="${i}"]`); li.querySelector("input").readOnly = true; li.querySelector(".lq-fb").innerHTML = `<span class="lq-ans">${H(it.lines.join(" "))}</span>`; });
    box.querySelector('[data-lq="check"]').hidden = true;
    box.querySelector('[data-lq="show"]').hidden = true;
    box.querySelector('[data-lq="again"]').hidden = false;
    box.querySelector(".lq-score").textContent = "Learn them, then try again.";
  }

  /* ---------- in the notes: "Label it" under a diagram ---------- */
  function enhance() {
    document.querySelectorAll("figure.nfig[data-fig]:not([data-lqd])").forEach(f => {
      f.dataset.lqd = "1";
      if (!eligible(f.dataset.fig)) return;
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip sm lq-go"; b.dataset.lqGo = f.dataset.fig;
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h9M4 12h6M4 18h9"/><circle cx="18" cy="12" r="3"/></svg>Label it`;
      f.appendChild(b);
    });
  }
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; enhance(); }); }).observe(document.body, { childList: true, subtree: true });
  enhance();

  function openInNotes(fig) {
    const key = fig.dataset.fig;
    fig._orig = fig.innerHTML;
    fig.classList.add("lq-in");
    mount(fig, key, { done: "Back to the diagram" });
    const first = fig.querySelector(".lq-list input"); if (first) first.focus({ preventScroll: true });
  }
  function closeInNotes(fig) {
    fig.innerHTML = fig._orig; fig.classList.remove("lq-in");
  }

  /* ---------- the "Label diagrams" tab ---------- */
  const OPEN = {};
  function badge(key) {
    const b = (prog.data.best || {})[key];
    if (!b) return `<span class="lq-badge">New</span>`;
    return `<span class="lq-badge" data-full="${b.got === b.of}">${b.got === b.of ? "✓ " : ""}${b.got}/${b.of}</span>`;
  }
  function pane(el, def) {
    const all = list().filter(x => x.def === def);
    el.dataset.lqPane = def.id;
    const cur = all.find(x => x.key === OPEN[def.id]);
    if (cur) {
      const i = all.indexOf(cur), next = all[i + 1];
      el.innerHTML = `<div class="lq-top"><button type="button" class="chip sm" data-lq="list">← All diagrams</button><span>${i + 1} of ${all.length}</span></div>
        <section class="lq-one glass"><p class="eyebrow">${H(cur.topic)} · ${H(cur.sub)}</p><h2>${H(cur.title)}</h2><p class="lq-how">Type what each numbered label is, then press Check. Tap a number to jump to its box.</p><div class="lq-host"></div>
        ${next ? `<div class="lq-next"><button type="button" class="primary" data-lq-open="${H(next.key)}">Next diagram</button></div>` : `<div class="lq-next"><button type="button" class="primary" data-lq="list">That’s all of them</button></div>`}</section>`;
      mount(el.querySelector(".lq-host"), cur.key);
      return;
    }
    const best = prog.data.best || {}, full = all.filter(x => best[x.key] && best[x.key].got === best[x.key].of).length;
    const todo = all.find(x => !best[x.key]) || all.find(x => !(best[x.key].got === best[x.key].of)) || all[0];
    const topics = [...new Set(all.map(x => x.topic))];
    el.innerHTML = `<section class="gm-one glass lq-head"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h9M4 12h6M4 18h9"/><circle cx="18" cy="12" r="3"/></svg>
        <div><b>${full} of ${all.length} diagrams labelled perfectly</b><span>The labels are hidden behind numbers: type what each one is. Your best score is kept.</span></div>
        ${todo ? `<button type="button" class="primary" data-lq-open="${H(todo.key)}">${full === all.length ? "Do one again" : Object.keys(best).some(k => all.some(x => x.key === k)) ? "Next diagram" : "Start"}</button>` : ""}</section>
      ${topics.map(t => `<section class="lq-topic"><h3>${H(t)}</h3><div class="lq-grid">${all.filter(x => x.topic === t).map(x => `<button type="button" class="lq-tile glass" data-lq-open="${H(x.key)}"><span class="lq-thumb nfig" aria-hidden="true">${FIGS()[x.key]}</span><span class="lq-tt"><b>${H(x.title)}</b><small>${H(x.sub)} · ${countOf(x.key)} labels</small></span>${badge(x.key)}</button>`).join("")}</div></section>`).join("")}`;
  }
  window.orbitPanes = window.orbitPanes || {};
  TAB_SUBJECTS.forEach(id => { (window.orbitPanes[id] = window.orbitPanes[id] || {}).diagrams = pane; });
  const paneOf = node => node.closest("[data-lq-pane]");
  const defOf = el => (typeof SUBJECTS !== "undefined" ? SUBJECTS : []).find(d => d.id === el.dataset.lqPane);
  function redraw(el) { const def = defOf(el); if (def) { pane(el, def); el.scrollIntoView({ block: "start" }); scrollBy(0, -90); } }
  prog.on && prog.on(() => document.querySelectorAll("[data-lq-pane]").forEach(el => { if (!el.querySelector(".lq")) { const def = defOf(el); if (def) pane(el, def); } }));

  /* ---------- events ---------- */
  document.addEventListener("click", e => {
    const go = e.target.closest("[data-lq-go]");
    if (go) { e.preventDefault(); openInNotes(go.closest("figure")); return; }
    const op = e.target.closest("[data-lq-open]");
    if (op && paneOf(op)) { const el = paneOf(op); OPEN[el.dataset.lqPane] = op.dataset.lqOpen; redraw(el); const f = el.querySelector(".lq-list input"); if (f) f.focus({ preventScroll: true }); return; }
    const m = e.target.closest(".lq-m");
    if (m) { const box = m.closest(".lq"), inp = box && box.querySelectorAll(".lq-list input")[+m.dataset.i]; if (inp && !inp.readOnly) inp.focus(); return; }
    const b = e.target.closest("[data-lq]");
    if (!b) return;
    const box = b.closest(".lq"), k = b.dataset.lq;
    if (k === "list") { const el = paneOf(b); if (el) { OPEN[el.dataset.lqPane] = null; redraw(el); } return; }
    if (!box) return;
    if (k === "check") return check(box);
    if (k === "show") return showAll(box);
    if (k === "again") { const host = box.parentNode, fig = host.matches("figure") ? host : null; mount(host, box.dataset.key, fig ? { done: "Back to the diagram" } : {}); const f = host.querySelector(".lq-list input"); if (f) f.focus({ preventScroll: true }); return; }
    if (k === "done") { const fig = box.closest("figure"); if (fig) closeInNotes(fig); return; }
    if (k === "mine") { const it = box._lq.items[+b.dataset.i]; it.ok = true; it.t.classList.replace("lq-no", "lq-ok"); const li = b.closest("li"); li.dataset.ok = "true"; li.querySelector(".lq-fb").innerHTML = `<span class="lq-tick" aria-label="Counted">✓</span><span class="lq-ans">${H(it.lines.join(" "))}</span>`; score(box); }
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    const inp = e.target.closest && e.target.closest(".lq-list input");
    if (!inp || inp.readOnly) return;
    e.preventDefault();
    const box = inp.closest(".lq"), all = [...box.querySelectorAll(".lq-list input")], i = all.indexOf(inp);
    if (i < all.length - 1) all[i + 1].focus(); else check(box);
  });
  document.addEventListener("focusin", e => {
    const inp = e.target.closest && e.target.closest(".lq-list input"); if (!inp) return;
    const box = inp.closest(".lq"), i = +inp.closest("li").dataset.i;
    box.querySelectorAll(".lq-m").forEach(g => g.classList.toggle("lq-cur", +g.dataset.i === i));
  });

  window.orbitLabels = { list, eligible, right, keysOf };
})();
