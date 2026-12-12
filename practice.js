/* Orbit: Practice questions (a tab on every subject page).

   Every subtopic gets a bank of exam-style questions worth a range of marks, built from that
   subject's notes, so the questions always match what the notes teach:
     - exam-style questions with their ✓ mark schemes (the "Exam-style question" sections)
     - worked problems (the "Worked example" sections, with the working as the mark scheme)
     - short-answer questions from the hand-written cards (notes/cards-<subject>.js)
     - recall questions from the key facts (Spanish: translation both ways)
     - "describe and explain" questions from the explanation sections (1 mark per point, up to 6)
     - "spot the error" questions from the common mistakes
     - Psychology: the 9-mark question for each named study, with its plan and model answer
     - Maths and Further Maths: freshly generated questions at five levels (new ones every time)
   Practise one subtopic, quiz a whole topic, or the whole subject. Answers are marked by the
   student against the mark scheme (like the Vault), and results sync through orbitDoc. */
(function () {
  "use strict";
  if (typeof SUBJECTS === "undefined") return;
  const H = OrbitUtil.esc;
  const doc = window.orbitDoc ? window.orbitDoc("practice", { runs: [] })
    : { data: { runs: [] }, save() {}, on() {} };
  const HISTORY_MAX = 120;
  const rnd = n => Math.floor(Math.random() * n);
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const strip = h => String(h || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const words = h => strip(h).split(" ").filter(Boolean).length;
  const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const MARKS = /\[\s*(\d+)\s*marks?(?:\s*\+\s*(\d+)\s*marks?([^\]]*))?\s*\]/i;
  const KIND = { exam: "Exam-style", worked: "Worked problem", card: "Short answer", fact: "Recall", trans: "Translation", explain: "Describe and explain", mistake: "Spot the error", nine: "Extended answer", gen: "Generated" };
  const BANDS = [["all", "All marks"], ["1-2", "1–2 marks"], ["3-4", "3–4 marks"], ["5-6", "5–6 marks"], ["7+", "7+ marks"]];
  const inBand = (m, b) => b === "all" || (b === "1-2" ? m <= 2 : b === "3-4" ? m >= 3 && m <= 4 : b === "5-6" ? m >= 5 && m <= 6 : m >= 7);
  const LEN_KEY = "orbit-pq-len";
  let quizLen = 10;
  try { quizLen = +localStorage.getItem(LEN_KEY) || 10; } catch (e) {}

  /* ---------------- Building the bank ---------------- */
  const notesOf = s => {
    const d = s.topic.def;
    if (d.mxn) return (d.mxn[s.topic.id] || {})[s.name];
    return typeof NOTES !== "undefined" ? (NOTES[s.topic.id] || {})[s.name] : null;
  };
  const isSpanish = s => s.topic.def.subject === "Spanish";

  function examQs(pts) {
    const out = []; let cur = null;
    pts.forEach(p => {
      const t = String(p).trim(); if (!t) return;
      if (/^✓/.test(t)) { if (cur) cur.ms.push(t.replace(/^✓\s*/, "")); return; }
      if (cur && !cur.ms.length && !MARKS.test(cur.q) && !MARKS.test(t)) { cur.q += "<br>" + t; return; }
      cur = { q: t, ms: [] }; out.push(cur);
    });
    return out.filter(x => x.ms.length).map(x => {
      const mm = x.q.match(MARKS); let m, est = false, note = "";
      if (mm) { m = +mm[1] + (mm[2] ? +mm[2] : 0); if (mm[2]) note = `${mm[1]} + ${mm[2]} marks${(mm[3] || "").trim() ? " " + mm[3].trim() : ""}`; }
      else {
        est = true;
        m = x.ms.reduce((a, l) => a + (/^marks? for/i.test(strip(l)) ? strip(l).replace(/^marks? for:?/i, "").split(/;/).filter(z => z.trim()).length - 1 : 0), x.ms.length);
        m = clamp(m, 1, 12);
      }
      return { q: x.q.replace(MARKS, "").trim(), ms: x.ms, m, est, note };
    });
  }
  const ASK = /^(calculate|work out|find|show that|explain|solve|simplify|expand|factorise|factorize|write|describe|suggest|use|balance|convert|estimate|determine|predict|compare|draw|give|state|how|what|why|which)\b/i;
  function workedQs(pts) {
    const t = pts.map(p => String(p).trim()).filter(Boolean);
    if (t.length >= 2 && (/\?$/.test(strip(t[0])) || ASK.test(strip(t[0])))) return [{ q: t[0], ms: t.slice(1), m: clamp(t.length - 1, 2, 6), est: true }];
    return t.map(p => {
      const i = p.indexOf("? ");
      if (i < 12 || i > p.length - 4 || /<[^>]*$/.test(p.slice(0, i))) return null;
      const a = p.slice(i + 2);
      return { q: p.slice(0, i + 1), ms: [a], m: words(a) > 14 ? 2 : 1, est: true };
    }).filter(Boolean);
  }
  function cardMarks(q, a) {
    const n = (strip(q).toLowerCase().match(/\b(two|three|four|five|six)\b/) || [])[1];
    if (n && !/\b(two|three|four|five|six) (times|years|days|weeks|minutes|hours|marks?)\b/i.test(strip(q))) return NUMW[n];
    const parts = strip(a).split(/;|\.\s+(?=[A-Z])/).filter(z => z.trim().length > 3).length;
    let m = clamp(parts, 1, 4);
    if (/^(explain|describe|evaluate|compare|suggest|outline|discuss)\b/i.test(strip(q))) m = Math.max(m, 2);
    return m;
  }
  const schemeOf = (a, m) => {
    if (m < 2) return [a];
    const parts = String(a).split(/;\s+/).filter(z => strip(z));
    return parts.length > 1 ? parts : [a];
  };
  const FACT = /^\s*<b>([^<]{1,70}?):?<\/b>:?\s+([\s\S]+)$/;
  const looksDefinition = t => /^(a|an|the|when|where|how|any|one|someone|something|people|information)\b/i.test(strip(t));
  const SKIP_EXPLAIN = /exam|worked|example|mistake|tip|model|plan|quotation|quotes|key quote|vocab|phrases|sentences|check yourself|summary table|^comparing them$/i;

  function factQs(s, pts, prefix) {
    const out = [];
    (pts || []).forEach((p, i) => {
      const m = String(p).match(FACT); if (!m) return;
      const label = m[1].trim(), text = m[2].trim();
      if (words(text) < 1 || strip(label).length < 2) return;
      if (isSpanish(s)) {
        if (words(label) <= 8 && words(text) <= 10) {
          out.push({ kind: "trans", q: `Translate into English: <b lang="es">${label}</b>`, ms: [text], m: 1, id: `${prefix}t${i}` });
          if (!/[()…]/.test(strip(text)) && !/\b(sing|pl|m|f)\./.test(strip(text))) out.push({ kind: "trans", q: `Translate into Spanish: <b>${text}</b>`, ms: [`<span lang="es">${label}</span>`], m: 1, id: `${prefix}r${i}` });
        }
        return;
      }
      const two = words(text) > 22 || /;/.test(strip(text));
      const q = looksDefinition(text) && words(label) <= 4
        ? `What is meant by <b>${label}</b>?`
        : `<b>${label}</b>: state the key point you need to know about this (${H(s.name)}).`;
      out.push({ kind: "fact", q, ms: schemeOf(text, two ? 2 : 1), m: two ? 2 : 1, id: `${prefix}f${i}` });
    });
    return out;
  }

  const BANK = new Map();
  document.addEventListener("orbit:notes", () => BANK.clear());
  function bankFor(s) {
    if (BANK.has(s.key)) return BANK.get(s.key);
    const n = notesOf(s) || {}, out = [];
    const add = (kind, x, id) => out.push(Object.assign({ kind, id: s.key + "#" + id, sub: s }, x));
    (n.more || []).forEach(([head, pts], si) => {
      pts = (pts || []).filter(p => typeof p === "string");
      const h = strip(head);
      if (/^(exam-style|exam question|practice question|try it|test yourself)/i.test(h)) examQs(pts).forEach((x, i) => add("exam", x, `e${si}_${i}`));
      else if (/^worked example/i.test(h)) workedQs(pts).forEach((x, i) => add("worked", x, `w${si}_${i}`));
      else if (/^common mistakes?/i.test(h)) pts.forEach((p, i) => {
        const t = strip(p), c = t.indexOf(": ");
        if (c < 6 || words(t.slice(0, c)) > 16 || words(t.slice(c + 2)) < 3) return;
        add("mistake", { q: `A student makes this mistake: <i>“${H(t.slice(0, c))}”</i>. Explain what is wrong and give the correct idea.`, ms: [H(t.slice(c + 2).replace(/^./, x => x.toUpperCase()))], m: 1 }, `m${si}_${i}`);
      });
      else {
        const labelled = pts.filter(p => FACT.test(p) && words(p) <= 14).length;
        if (pts.length && labelled / pts.length >= .6) { factQs(s, pts, `s${si}_`).forEach(x => add(x.kind, x, x.id)); return; }
        if (SKIP_EXPLAIN.test(h)) return;
        const good = pts.filter(p => strip(p).length > 25);
        if (good.length < 2) return;
        const m = Math.min(good.length, 6);
        add("explain", { q: `<b>${H(s.name)}: ${H(h)}.</b> Describe and explain the key points.`, ms: good, m, any: good.length > m }, `x${si}`);
      }
    });
    (n.qa || []).forEach(([q, a], i) => { const m = cardMarks(q, a); add("card", { q, ms: schemeOf(a, m), m }, `c${i}`); });
    factQs(s, n.p || n.facts, "").forEach(x => add(x.kind, x, x.id));
    // Psychology: the named study's 9-mark question
    if (s.topic.def.id === "psy") (window.PSY_NAMED || []).forEach(st => {
      if (!st.nine || !st.nine.q || norm(st.topic) !== norm(s.topic.name) || !sameStudy(st.name, s.name)) return;
      add("nine", { q: st.nine.q, ms: (st.nine.plan || []).concat(st.nine.how || []), m: 9, model: st.nine.model || [] }, "n_" + st.id);
    });
    // A longer "describe the key ideas" question, marked on the key points, wherever there isn't one worth 5+
    const keyPts = [].concat(n.p || [], n.steps || [], n.facts || []).filter(p => typeof p === "string" && strip(p).length > 12);
    if (keyPts.length >= 3 && !out.some(q => q.m >= 5) && !(s.topic.def.mxn && genCount(s))) {
      const m = Math.min(keyPts.length, 6);
      add("explain", { q: `<b>${H(s.name)}.</b> ${/technique|timing|how the papers|structure and form|tone|formula/i.test(s.name) ? "Explain what you need to know and do for this in the exam." : "Describe and explain the key ideas."}`, ms: keyPts, m, any: keyPts.length > m }, "k");
    }
    out.sort((a, b) => a.m - b.m);
    BANK.set(s.key, out);
    return out;
  }
  const norm = t => String(t || "").toLowerCase().replace(/et al\.?/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  function sameStudy(a, b) {
    a = norm(a); b = norm(b);
    if (a === b || b.startsWith(a) || a.startsWith(b)) return true;
    const first = x => x.split(" ").find(w => w.length > 3 && !/^(the|theory|study|of|and)$/.test(w));
    const yr = x => (x.match(/\b(1[89]\d\d|20\d\d)\b/) || [])[1];
    const fa = first(a), fb = first(b);
    return !!fa && fa === fb && (!yr(a) || !yr(b) || yr(a) === yr(b));
  }
  /* Maths and Further Maths: fresh generated questions, two at each level */
  function genFor(s, seed) {
    const g = window.orbitGen && window.orbitGen[s.topic.def.id]; if (!g) return [];
    const key = s.topic.id + "|" + s.name, out = [];
    if (!g.keys().includes(key)) return out;
    [1, 1, 2, 2, 3, 3, 4, 4, 5, 5].forEach((d, i) => {
      let it = null; try { it = g.make(key, d, (seed + i * 104729) >>> 0); } catch (e) {}
      if (!it) return;
      out.push({ kind: "gen", sub: s, id: null, lv: d, q: it.q, ms: (it.w || []).concat([`<b>Answer:</b> ${it.a}`]), m: clamp(+it.m || Math.ceil(d / 1.5) + 1, 1, 8) });
    });
    return out;
  }
  const hasGen = def => !!(window.orbitGen && window.orbitGen[def.id]);
  const genCount = s => { const g = window.orbitGen && window.orbitGen[s.topic.def.id]; return g && g.keys().includes(s.topic.id + "|" + s.name) ? 10 : 0; };
  const fullBank = (s, seed) => bankFor(s).concat(genFor(s, seed == null ? (Math.random() * 2 ** 31) >>> 0 : seed));

  /* ---------------- State ---------------- */
  const ST = {};
  const st = def => ST[def.id] || (ST[def.id] = { band: "all", run: null, open: new Set(), view: null, hOpen: null, hShow: "all" });
  const pct = (g, t) => t ? Math.round(g / t * 100) : 0;
  const ragOf = p => p >= 80 ? "green" : p >= 50 ? "amber" : "red";
  const RAGL = { green: "Confident", amber: "Getting there", red: "Struggled" };

  function startRun(def, title, scope, qs, meta) {
    const s = st(def);
    if (!qs.length) { if (typeof toast === "function") toast("No questions match that mark range here. Try All marks."); return; }
    s.run = Object.assign({ title, scope, qs, i: 0, got: {}, shown: {}, ans: {}, done: false }, meta || {});
    s.view = null; s.hOpen = null;
  }
  function pickSpread(groups, n) {
    // Round robin through the subtopics, so a topic quiz covers as many as it can
    const pools = shuffle(groups.filter(g => g.length).map(shuffle)), out = [];
    while (out.length < n && pools.some(p => p.length)) pools.forEach(p => { if (p.length && out.length < n) out.push(p.pop()); });
    return out;
  }
  const subsOf = (def, topicId) => def.subs.filter(s => !topicId || s.topic.id === topicId);
  function topicQuiz(def, topicId) {
    const s = st(def), seed = (Math.random() * 2 ** 31) >>> 0;
    const groups = subsOf(def, topicId).map((x, i) => fullBank(x, seed + i * 7).filter(q => inBand(q.m, s.band)));
    const n = quizLen === 999 ? groups.reduce((a, g) => a + g.length, 0) : quizLen;
    const qs = pickSpread(groups, n).sort((a, b) => a.m - b.m);
    const t = topicId && def.papers.flatMap(p => p.topics).find(x => x.id === topicId);
    startRun(def, t ? t.name : def.title + ": mixed", topicId ? "topic" : "subject", qs, { topicId });
  }
  function subQuiz(def, key) {
    const s = st(def), sub = def.subs.find(x => x.key === key); if (!sub) return;
    startRun(def, sub.name, "sub", fullBank(sub).filter(q => inBand(q.m, s.band)), { subKey: key });
  }
  /* ---------------- History ----------------
     Every finished quiz is kept in doc.data.runs (newest last, up to HISTORY_MAX). A quiz can be
     deleted or set to "not counted"; best scores and the redo list come only from counted quizzes. */
  const runs = () => (Array.isArray(doc.data.runs) ? doc.data.runs : (doc.data.runs = []));
  const runsOf = def => runs().filter(x => x.d === def.id);
  const tot = x => x.qs.reduce((a, q) => { if (q.g != null) { a.g += q.g; a.t += q.m; } return a; }, { g: 0, t: 0 });
  const runPct = x => { const t = tot(x); return t.t ? pct(t.g, t.t) : null; };
  function derived(def) {
    const best = {}, topics = {}, redo = {};
    runsOf(def).filter(x => x.c !== false).sort((a, b) => a.at - b.at).forEach(x => {
      const p = runPct(x);
      if (p != null && x.sc === "sub" && x.sk) best[x.sk] = Math.max(best[x.sk] || 0, p);
      if (p != null && x.sc === "topic" && x.tid) topics[x.tid] = Math.max(topics[x.tid] || 0, p);
      x.qs.forEach(q => { if (q.i && q.g != null) { if (q.g < q.m) redo[q.i] = 1; else delete redo[q.i]; } });
    });
    return { best, topics, redo };
  }
  const idsInBank = def => { const m = new Map(); def.subs.forEach(sub => bankFor(sub).forEach(q => m.set(q.id, q))); return m; };
  function redoQuiz(def) {
    const ids = derived(def).redo, all = idsInBank(def), qs = Object.keys(ids).map(id => all.get(id)).filter(Boolean);
    startRun(def, "Dropped marks", "redo", shuffle(qs).slice(0, 30).sort((a, b) => a.m - b.m));
  }
  const redoCount = def => { const ids = derived(def).redo, all = idsInBank(def); return Object.keys(ids).filter(id => all.has(id)).length; };
  const clip = (t, n) => { t = String(t || ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

  function finish(def) {
    const r = st(def).run; if (!r || r.saved) return;
    r.saved = true; r.done = true;
    const by = {};
    r.qs.forEach((q, i) => {
      if (r.got[i] == null) return;
      const b = by[q.sub.key] || (by[q.sub.key] = { sub: q.sub, g: 0, t: 0 });
      b.g += r.got[i]; b.t += q.m;
    });
    r.by = Object.values(by);
    if (!r.by.length) return; // nothing marked: nothing to keep
    const rec = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), d: def.id, at: Date.now(), sc: r.scope, t: r.title,
      tid: r.topicId || null, sk: r.subKey || null, c: true,
      qs: r.qs.map((q, i) => Object.assign({ i: q.id || null, s: q.sub.key, m: q.m, g: r.got[i] == null ? null : r.got[i], k: q.kind },
        q.id ? {} : { q: clip(strip(q.q), 300), ms: clip(strip(q.ms[q.ms.length - 1]), 200) },
        r.ans[i] ? { a: clip(r.ans[i], 400) } : {})),
    };
    runs().push(rec);
    if (runs().length > HISTORY_MAX) doc.data.runs = runs().slice(-HISTORY_MAX);
    r.runId = rec.id;
    doc.save();
    document.dispatchEvent(new CustomEvent("orbit-grow", { detail: { kind: "practice", n: 1 } }));
  }
  const runById = id => runs().find(x => x.id === id);
  function setCounted(id, on) { const x = runById(id); if (!x) return; x.c = !!on; doc.save(); }
  function delRun(def, id, after) {
    const list = runs(), i = list.findIndex(x => x.id === id); if (i < 0) return;
    const [gone] = list.splice(i, 1); doc.save();
    const back = () => { const l = runs(); l.push(gone); l.sort((a, b) => a.at - b.at); doc.save(); after && after(); };
    if (typeof undoToast === "function") undoToast("Quiz deleted.", back); else if (typeof toast === "function") toast("Quiz deleted.");
  }
  const SCOPE = { sub: "Subtopic", topic: "Topic quiz", subject: "Whole subject", redo: "Redo" };
  const when = t => new Date(t).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  /* ---------------- Drawing ---------------- */
  const range = qs => { if (!qs.length) return ""; const lo = Math.min(...qs.map(q => q.m)), hi = Math.max(...qs.map(q => q.m)); return lo === hi ? `${lo} mark${lo === 1 ? "" : "s"}` : `${lo}–${hi} marks`; };
  const chip = (txt, cls) => `<span class="pq-tag${cls ? " " + cls : ""}">${txt}</span>`;

  function home(def) {
    const s = st(def), topics = def.papers.flatMap(p => p.topics.map(t => [p, t])), dv = derived(def);
    let total = 0;
    const rows = topics.map(([p, t]) => {
      const subs = t.subs || def.subs.filter(x => x.topic.id === t.id);
      let tn = 0;
      const list = subs.map(sub => {
        const qs = bankFor(sub).filter(q => inBand(q.m, s.band)), gn = s.band === "all" || s.band !== "7+" ? genCount(sub) : 0, n = qs.length + gn;
        tn += n;
        const best = dv.best[sub.key], rag = (typeof syl !== "undefined" && syl.ratings[sub.key]) || "";
        return `<li class="pq-sub"><i class="dot ${rag || "none"}" title="${RAGL[rag] || "Not rated"}"></i>
          <div class="pq-sub-t"><b>${H(sub.name)}</b><span>${n ? `${n} question${n === 1 ? "" : "s"}${gn ? " · new ones each time" : ""} · ${range(qs.concat(gn ? [{ m: 1 }, { m: 5 }] : []))}` : "No questions in this mark range"}</span></div>
          ${best != null ? `<span class="pq-best ${ragOf(best)}" title="Your best score (counted quizzes)">${best}%</span>` : ""}
          <button type="button" class="chip sm" data-pq-sub="${H(sub.key)}"${n ? "" : " disabled"}>Practise</button></li>`;
      }).join("");
      total += tn;
      const tb = dv.topics[t.id], open = s.open.has(t.id);
      return `<details class="pq-topic glass" data-pq-topic="${H(t.id)}"${open ? " open" : ""}>
        <summary><span class="pq-th"><b>${H(t.name)}</b><span>${p.name ? H(p.name) + " · " : ""}${subs.length} subtopics · ${tn} questions</span></span>
          ${tb != null ? `<span class="pq-best ${ragOf(tb)}" title="Best topic quiz (counted quizzes)">${tb}%</span>` : ""}
          <button type="button" class="primary sm pq-tq" data-pq-tquiz="${H(t.id)}"${tn ? "" : " disabled"}>Quiz this topic</button>
          <svg class="pq-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></summary>
        <ul class="pq-subs">${list}</ul></details>`;
    }).join("");
    const rc = redoCount(def), hn = runsOf(def).length;
    return `<div class="pq-hero glass">
        <div><p class="block-label">Practice questions</p>
        <h2>${total.toLocaleString("en-GB")} exam-style questions${hasGen(def) ? ", plus fresh ones every time" : ""}</h2>
        <p class="muted">For every subtopic, worth ${H(range(def.subs.flatMap(x => bankFor(x))) || "a range of marks")}. Write your answer, check it against the mark scheme, then give yourself the marks. Practise one subtopic, quiz a whole topic, or mix the whole subject.</p></div>
        <div class="pq-controls">
          <div class="pq-bands" role="group" aria-label="Marks">${BANDS.map(([b, l]) => `<button type="button" class="chip sm" data-pq-band="${b}" aria-pressed="${s.band === b}">${l}</button>`).join("")}</div>
          <label class="pq-len">Quiz length <select data-pq-len>${[[5, "5"], [10, "10"], [20, "20"], [30, "30"], [999, "All"]].map(([v, l]) => `<option value="${v}"${quizLen === v ? " selected" : ""}>${l} questions</option>`).join("")}</select></label>
          <div class="pq-go"><button type="button" class="primary" data-pq-mix>Mixed quiz: whole subject</button>${rc ? `<button type="button" class="chip" data-pq-redo>Redo dropped marks <b>${rc}</b></button>` : ""}<button type="button" class="chip" data-pq-hist>Quiz history${hn ? ` <b>${hn}</b>` : ""}</button></div>
        </div></div>
      <div class="pq-topics">${rows}</div>`;
  }

  function markButtons(q, i, r) {
    const got = r.got[i];
    if (q.m <= 12) return `<div class="pq-marks" role="group" aria-label="Your mark">${Array.from({ length: q.m + 1 }, (_, k) => `<button type="button" class="pq-mk${got === k ? " on" : ""}" data-pq-mark="${k}" aria-pressed="${got === k}">${k}</button>`).join("")}</div>`;
    return `<div class="pq-marks"><input class="input pq-num" type="number" min="0" max="${q.m}" step="1" value="${got == null ? "" : got}" aria-label="Your mark out of ${q.m}"> <span class="muted">/ ${q.m}</span> <button type="button" class="chip sm" data-pq-setnum>Save mark</button></div>`;
  }
  function runView(def) {
    const r = st(def).run;
    if (r.done) return summary(def, r);
    const q = r.qs[r.i], i = r.i, shown = r.shown[i], got = r.got[i];
    const marked = Object.keys(r.got).length, gg = Object.values(r.got).reduce((a, b) => a + b, 0), gt = r.qs.reduce((a, x, k) => a + (r.got[k] != null ? x.m : 0), 0);
    const mt = q.note ? q.note : `${q.est ? "≈ " : ""}${q.m} mark${q.m === 1 ? "" : "s"}`;
    return `<div class="pq-run">
      <div class="pq-bar"><button type="button" class="chip sm" data-pq-back>← All practice</button>
        <div class="pq-bt"><b>${H(r.title)}</b><span>Question ${i + 1} of ${r.qs.length}${marked ? ` · ${gg} / ${gt} marks so far` : ""}</span></div>
        <div class="pq-prog" aria-hidden="true"><i style="width:${(i / r.qs.length) * 100}%"></i></div></div>
      <article class="pq-card glass">
        <div class="pq-meta">${chip(mt, "m")}${chip(q.kind === "gen" ? `Level ${q.lv}` : KIND[q.kind])}${r.scope !== "sub" ? chip(H(q.sub.name), "s") : ""}</div>
        <div class="pq-q">${q.q}</div>
        <label class="pq-ans"><span>Your answer</span><textarea class="input" data-pq-ans rows="${q.m >= 6 ? 8 : q.m >= 3 ? 5 : 2}" placeholder="${q.m >= 6 ? "Plan, then write in full sentences…" : "Type your answer…"}">${H(r.ans[i] || "")}</textarea></label>
        ${shown ? `<div class="pq-ms"><p class="block-label">Mark scheme${q.any ? ` <span class="muted">· any ${q.m} of these, 1 mark each</span>` : q.est ? ` <span class="muted">· points to look for</span>` : ""}</p>
            <ul>${q.ms.map(x => `<li>${x}</li>`).join("")}</ul>
            ${q.model && q.model.length ? `<details class="pq-model"><summary>Model answer</summary>${q.model.map(x => `<p>${x}</p>`).join("")}</details>` : ""}
          </div>
          <div class="pq-self"><p><b>How many marks did you get?</b> <span class="muted">Be strict: only give a mark if your answer says it.</span></p>${markButtons(q, i, r)}</div>`
          : `<div class="pq-act"><button type="button" class="primary" data-pq-show>Check against the mark scheme</button></div>`}
      </article>
      <div class="pq-nav"><button type="button" class="chip" data-pq-prev${i ? "" : " disabled"}>Previous</button>
        <button type="button" class="chip" data-pq-skip>${i === r.qs.length - 1 ? "Finish" : got != null ? "Next" : "Skip"}</button></div>
    </div>`;
  }
  function summary(def, r) {
    const tg = r.by.reduce((a, b) => a + b.g, 0), tt = r.by.reduce((a, b) => a + b.t, 0), p = pct(tg, tt), skipped = r.qs.length - Object.keys(r.got).length;
    const dropped = r.qs.filter((q, i) => r.got[i] != null && r.got[i] < q.m).length;
    return `<div class="pq-run">
      <div class="pq-bar"><button type="button" class="chip sm" data-pq-back>← All practice</button><div class="pq-bt"><b>${H(r.title)}</b><span>Finished</span></div></div>
      <div class="pq-sum glass">
        ${tt ? `<div class="pq-big ${ragOf(p)}"><b>${p}%</b><span>${tg} / ${tt} marks</span></div>
        <p>${p >= 80 ? "Excellent. You’re exam-ready on this." : p >= 50 ? "Good progress. Redo the questions you dropped marks on, then try again." : "Go back over the notes for this, then have another go."}${skipped ? ` <span class="muted">${skipped} skipped.</span>` : ""}</p>` : `<p>You didn’t mark any questions this time.</p>`}
        ${r.by.length ? `<table class="pq-tab"><thead><tr><th>Subtopic</th><th>Marks</th><th></th></tr></thead><tbody>${r.by.map(b => { const bp = pct(b.g, b.t); return `<tr><td>${H(b.sub.name)}</td><td>${b.g} / ${b.t}</td><td><span class="pq-best ${ragOf(bp)}">${bp}%</span></td></tr>`; }).join("")}</tbody></table>` : ""}
        <div class="pq-go">
          ${r.by.length ? `<button type="button" class="primary" data-pq-rate>${r.by.length === 1 ? `Rate this “${RAGL[ragOf(p)]}”` : "Update my ratings from this"}</button>` : ""}
          ${dropped ? `<button type="button" class="chip" data-pq-again="dropped">Redo the ${dropped} I dropped marks on</button>` : ""}
          <button type="button" class="chip" data-pq-again="all">${r.qs.some(q => q.kind === "gen") ? "Try again with new questions" : "Try again"}</button>
        </div>
        ${r.runId && runById(r.runId) ? (() => { const x = runById(r.runId); return `<div class="pq-keep">
          <button type="button" class="pq-switch" role="switch" aria-checked="${x.c !== false}" data-pq-count="${x.id}"><i></i><span>${x.c !== false ? "Counts towards best scores and redo" : "Not counted"}</span></button>
          <button type="button" class="chip sm" data-pq-hist>See history</button>
          <button type="button" class="chip sm quiet pq-del" data-pq-del="${x.id}">Delete this quiz</button></div>`; })() : ""}
        <p class="muted pq-note">Ratings: 80%+ Confident, 50%+ Getting there, below that Struggled.</p>
      </div>
      <div class="pq-review">${r.qs.map((q, i) => `<details class="pq-rv"><summary><span class="pq-rvm ${r.got[i] == null ? "skip" : r.got[i] === q.m ? "full" : r.got[i] ? "part" : "zero"}">${r.got[i] == null ? "–" : r.got[i]}/${q.m}</span><span class="pq-rvq">${H(strip(q.q).slice(0, 140))}${strip(q.q).length > 140 ? "…" : ""}</span></summary>
        <div class="pq-q">${q.q}</div>${r.ans[i] ? `<p class="pq-yours"><b>Your answer:</b> ${H(r.ans[i])}</p>` : ""}<ul class="pq-msl">${q.ms.map(x => `<li>${x}</li>`).join("")}</ul></details>`).join("")}</div>
    </div>`;
  }

  function historyView(def) {
    const s = st(def), all = runsOf(def).slice().reverse();
    if (s.hOpen && runById(s.hOpen)) return historyDetail(def, runById(s.hOpen));
    const counted = all.filter(x => x.c !== false), shown = all.filter(x => s.hShow === "all" || (s.hShow === "c" ? x.c !== false : x.c === false));
    const cp = counted.map(runPct).filter(p => p != null), avg = cp.length ? Math.round(cp.reduce((a, b) => a + b, 0) / cp.length) : null;
    const marks = counted.reduce((a, x) => { const t = tot(x); a.g += t.g; a.t += t.t; return a; }, { g: 0, t: 0 });
    const trend = counted.slice(0, 20).reverse();
    return `<div class="pq-run pq-hist">
      <div class="pq-bar"><button type="button" class="chip sm" data-pq-home>← All practice</button>
        <div class="pq-bt"><b>Quiz history</b><span>${all.length} quiz${all.length === 1 ? "" : "zes"} · ${counted.length} counted</span></div></div>
      ${all.length ? `<div class="pq-stats glass">
          <div><b>${counted.length}</b><span>Counted quizzes</span></div>
          <div><b>${avg == null ? "–" : avg + "%"}</b><span>Average score</span></div>
          <div><b>${marks.g} / ${marks.t}</b><span>Marks</span></div>
          ${trend.length > 1 ? `<div class="pq-trend" aria-label="Your last ${trend.length} counted scores, oldest first">${trend.map(x => { const p = runPct(x) || 0; return `<i class="${ragOf(p)}" style="height:${Math.max(6, p)}%" title="${H(x.t)}: ${p}%"></i>`; }).join("")}</div>` : ""}
        </div>
        <div class="pq-bands" role="group" aria-label="Show">${[["all", "All"], ["c", "Counted"], ["n", "Not counted"]].map(([k, l]) => `<button type="button" class="chip sm" data-pq-hshow="${k}" aria-pressed="${s.hShow === k}">${l}</button>`).join("")}</div>
        <ul class="pq-hlist">${shown.map(x => { const t = tot(x), p = runPct(x); return `<li class="pq-hrow${x.c === false ? " off" : ""}">
          <button type="button" class="pq-hmain" data-pq-hopen="${x.id}"><b>${H(x.t)}</b><span>${when(x.at)} · ${SCOPE[x.sc] || "Quiz"} · ${x.qs.length} question${x.qs.length === 1 ? "" : "s"}</span></button>
          <span class="pq-hscore">${p == null ? "–" : `<span class="pq-best ${ragOf(p)}">${p}%</span>`}<small>${t.g}/${t.t}</small></span>
          <button type="button" class="pq-switch sm" role="switch" aria-checked="${x.c !== false}" data-pq-count="${x.id}" title="${x.c !== false ? "Counted: click to stop counting it" : "Not counted: click to count it"}"><i></i><span>${x.c !== false ? "Counts" : "Not counted"}</span></button>
          <button type="button" class="pq-x" data-pq-del="${x.id}" aria-label="Delete this quiz" title="Delete"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button></li>`; }).join("") || `<li class="pq-hnone muted">Nothing here.</li>`}</ul>
        <div class="pq-go"><button type="button" class="chip sm quiet pq-del" data-pq-clear>Delete all ${H(def.title)} history</button></div>
        <p class="muted pq-note">Quizzes that aren’t counted stay in your history but don’t affect best scores, topic scores or Redo dropped marks. Ratings you’ve already set don’t change.</p>`
      : `<div class="o-empty"><b>No quizzes yet</b><span class="muted">Finish a practice quiz and it appears here, with your score and every answer.</span></div>`}
    </div>`;
  }
  function historyDetail(def, x) {
    const all = idsInBank(def), t = tot(x), p = runPct(x), by = {};
    x.qs.forEach(q => { if (q.g == null) return; const b = by[q.s] || (by[q.s] = { g: 0, t: 0 }); b.g += q.g; b.t += q.m; });
    const subName = k => (def.subs.find(s => s.key === k) || {}).name || "Subtopic";
    return `<div class="pq-run pq-hist">
      <div class="pq-bar"><button type="button" class="chip sm" data-pq-hback>← Quiz history</button>
        <div class="pq-bt"><b>${H(x.t)}</b><span>${when(x.at)} · ${SCOPE[x.sc] || "Quiz"}</span></div></div>
      <div class="pq-sum glass">
        <div class="pq-big"><b>${p == null ? "–" : p + "%"}</b><span>${t.g} / ${t.t} marks</span></div>
        <table class="pq-tab"><thead><tr><th>Subtopic</th><th>Marks</th><th></th></tr></thead><tbody>${Object.entries(by).map(([k, b]) => { const bp = pct(b.g, b.t); return `<tr><td>${H(subName(k))}</td><td>${b.g} / ${b.t}</td><td><span class="pq-best ${ragOf(bp)}">${bp}%</span></td></tr>`; }).join("")}</tbody></table>
        <div class="pq-keep">
          <button type="button" class="pq-switch" role="switch" aria-checked="${x.c !== false}" data-pq-count="${x.id}"><i></i><span>${x.c !== false ? "Counts towards best scores and redo" : "Not counted"}</span></button>
          <button type="button" class="chip sm quiet pq-del" data-pq-del="${x.id}">Delete this quiz</button></div>
        <p class="muted pq-note">Marked yourself wrongly? Change any mark below; scores update straight away.</p>
      </div>
      <div class="pq-review">${x.qs.map((q, i) => { const bq = q.i && all.get(q.i), text = bq ? bq.q : H(q.q || "This question is no longer in the notes."), ms = bq ? bq.ms : q.ms ? [H(q.ms)] : [];
        return `<details class="pq-rv"><summary><span class="pq-rvm ${q.g == null ? "skip" : q.g === q.m ? "full" : q.g ? "part" : "zero"}">${q.g == null ? "–" : q.g}/${q.m}</span><span class="pq-rvq">${H(clip(strip(text), 140))}</span></summary>
          <div class="pq-q">${text}</div>${q.a ? `<p class="pq-yours"><b>Your answer:</b> ${H(q.a)}</p>` : ""}${ms.length ? `<ul class="pq-msl">${ms.map(m => `<li>${m}</li>`).join("")}</ul>` : ""}
          <label class="pq-remark">Your mark <select data-pq-remark="${x.id}:${i}"><option value=""${q.g == null ? " selected" : ""}>Not marked</option>${Array.from({ length: q.m + 1 }, (_, k) => `<option value="${k}"${q.g === k ? " selected" : ""}>${k} / ${q.m}</option>`).join("")}</select></label></details>`; }).join("")}</div>
    </div>`;
  }

  function draw(el, def) {
    const s = st(def);
    el.classList.add("pq");
    el.innerHTML = s.run ? runView(def) : s.view === "history" ? historyView(def) : home(def);
    if (!el.dataset.pqOn) { el.dataset.pqOn = "1"; bind(el, def); }
  }
  const redraw = (el, def, top) => { draw(el, def); if (top) { const y = el.getBoundingClientRect().top + scrollY - 90; if (scrollY > y) scrollTo({ top: Math.max(0, y), behavior: "smooth" }); } };

  function bind(el, def) {
    el.addEventListener("input", e => {
      const t = e.target;
      if (t.matches("[data-pq-ans]")) { const r = st(def).run; if (r) r.ans[r.i] = t.value.slice(0, 8000); }
    });
    el.addEventListener("change", e => {
      if (e.target.matches("[data-pq-len]")) { quizLen = +e.target.value || 10; try { localStorage.setItem(LEN_KEY, String(quizLen)); } catch (x) {} }
      if (e.target.matches("[data-pq-remark]")) {
        const [id, i] = e.target.dataset.pqRemark.split(":"), x = runById(id), q = x && x.qs[+i]; if (!q) return;
        q.g = e.target.value === "" ? null : clamp(+e.target.value, 0, q.m); doc.save();
        const open = [...el.querySelectorAll(".pq-rv")].map(d => d.open); redraw(el, def);
        el.querySelectorAll(".pq-rv").forEach((d, k) => { d.open = !!open[k]; });
      }
    });
    el.addEventListener("toggle", e => {
      const d = e.target; if (!d.matches || !d.matches("details[data-pq-topic]")) return;
      const o = st(def).open; d.open ? o.add(d.dataset.pqTopic) : o.delete(d.dataset.pqTopic);
    }, true);
    el.addEventListener("click", e => {
      const b = e.target.closest && e.target.closest("[data-pq-band],[data-pq-sub],[data-pq-tquiz],[data-pq-mix],[data-pq-redo],[data-pq-back],[data-pq-show],[data-pq-mark],[data-pq-setnum],[data-pq-prev],[data-pq-skip],[data-pq-rate],[data-pq-again],[data-pq-hist],[data-pq-home],[data-pq-hopen],[data-pq-hback],[data-pq-hshow],[data-pq-count],[data-pq-del],[data-pq-clear]");
      if (!b || b.disabled) return;
      e.preventDefault();
      const s = st(def), r = s.run, ds = b.dataset;
      if (ds.pqBand) { s.band = ds.pqBand; return redraw(el, def); }
      if (b.hasAttribute("data-pq-hist")) { s.run = null; s.view = "history"; s.hOpen = null; return redraw(el, def, true); }
      if (b.hasAttribute("data-pq-home")) { s.view = null; s.hOpen = null; return redraw(el, def, true); }
      if (ds.pqHopen) { s.hOpen = ds.pqHopen; return redraw(el, def, true); }
      if (b.hasAttribute("data-pq-hback")) { s.hOpen = null; return redraw(el, def, true); }
      if (ds.pqHshow) { s.hShow = ds.pqHshow; return redraw(el, def); }
      if (ds.pqCount) { const x = runById(ds.pqCount); if (x) { setCounted(x.id, x.c === false); if (typeof toast === "function") toast(x.c === false ? "This quiz no longer counts." : "This quiz counts again."); } return redraw(el, def); }
      if (ds.pqDel) {
        const wasOpen = s.hOpen === ds.pqDel, inRun = r && r.runId === ds.pqDel;
        delRun(def, ds.pqDel, () => redraw(el, def));
        if (wasOpen) s.hOpen = null;
        if (inRun) { s.run = null; s.view = "history"; }
        return redraw(el, def, wasOpen || inRun);
      }
      if (b.hasAttribute("data-pq-clear")) {
        const n = runsOf(def).length;
        if (!n || !confirm(`Delete all ${n} ${def.title} quiz${n === 1 ? "" : "zes"} from your history? Best scores and Redo dropped marks for ${def.title} will start again. This can’t be undone.`)) return;
        doc.data.runs = runs().filter(x => x.d !== def.id); doc.save(); s.hOpen = null;
        if (typeof toast === "function") toast("History deleted.");
        return redraw(el, def);
      }
      if (ds.pqSub) { subQuiz(def, ds.pqSub); return redraw(el, def, true); }
      if (ds.pqTquiz) { topicQuiz(def, ds.pqTquiz); return redraw(el, def, true); }
      if (b.hasAttribute("data-pq-mix")) { topicQuiz(def, null); return redraw(el, def, true); }
      if (b.hasAttribute("data-pq-redo")) { redoQuiz(def); return redraw(el, def, true); }
      if (b.hasAttribute("data-pq-back")) {
        if (r && !r.done && Object.keys(r.got).length && !confirm("Leave this quiz? Questions you’ve marked so far will be saved.")) return;
        if (r && !r.done && Object.keys(r.got).length) finish(def);
        s.run = null; return redraw(el, def, true);
      }
      if (!r) return;
      if (b.hasAttribute("data-pq-show")) { r.shown[r.i] = true; redraw(el, def); el.querySelector(".pq-ms")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
      if (ds.pqMark != null) { r.got[r.i] = +ds.pqMark; return next(el, def); }
      if (b.hasAttribute("data-pq-setnum")) { const v = el.querySelector(".pq-num"), n = Math.round(+v.value); if (!(n >= 0 && n <= r.qs[r.i].m)) { v.focus(); return; } r.got[r.i] = n; return next(el, def); }
      if (b.hasAttribute("data-pq-prev")) { r.i = Math.max(0, r.i - 1); return redraw(el, def, true); }
      if (b.hasAttribute("data-pq-skip")) return next(el, def);
      if (b.hasAttribute("data-pq-rate")) {
        if (typeof setRating === "function") r.by.forEach(x => setRating(x.sub.key, ragOf(pct(x.g, x.t))));
        if (typeof toast === "function") toast(r.by.length === 1 ? `Rated “${RAGL[ragOf(pct(r.by[0].g, r.by[0].t))]}”.` : `Updated ${r.by.length} ratings.`);
        if (typeof renderSubject === "function") renderSubject(def);
        b.disabled = true; return;
      }
      if (ds.pqAgain) {
        const old = r; s.run = null;
        if (ds.pqAgain === "dropped") startRun(def, old.title, old.scope, old.qs.filter((q, i) => old.got[i] != null && old.got[i] < q.m), { topicId: old.topicId, subKey: old.subKey });
        else if (old.scope === "sub") subQuiz(def, old.subKey);
        else if (old.scope === "topic") topicQuiz(def, old.topicId);
        else if (old.scope === "subject") topicQuiz(def, null);
        else redoQuiz(def);
        return redraw(el, def, true);
      }
    });
  }
  function next(el, def) {
    const r = st(def).run;
    if (r.i >= r.qs.length - 1) finish(def); else r.i++;
    redraw(el, def, true);
  }

  /* ---------------- Register the tab's renderer on every subject ---------------- */
  window.orbitPanes = window.orbitPanes || {};
  SUBJECTS.forEach(def => { (window.orbitPanes[def.id] = window.orbitPanes[def.id] || {}).practice = draw; });
  // The tab may already be open (e.g. a page reload while it was selected)
  SUBJECTS.forEach(def => { if (def.ui && def.ui.seg === "practice" && def.el && def.el.panes.practice) draw(def.el.panes.practice, def); });
  doc.on && doc.on(() => SUBJECTS.forEach(def => { const p = def.el && def.el.panes.practice; if (p && !p.hidden && !st(def).run) draw(p, def); }));

  /* For the tests and for anything else that wants the bank */
  window.orbitPractice = { bankFor, fullBank, runs, derived, count: def => def.subs.reduce((a, s) => a + bankFor(s).length + genCount(s), 0) };
})();
