/* Orbit: smoke tests.

     npm install        (once)
     npm test

   Serves the site from this folder and opens it in Chromium, signed in as a
   test student. Supabase is replaced by a small fake that keeps data in memory,
   so nothing touches a real account. Checks:
     1. Every tab opens without a script error, on a computer and on a phone.
     2. A change saves, with a version number.
     3. Offline: the change waits on the device, "Offline" shows, and it saves
        once the connection comes back.
     4. Two devices: a save made elsewhere in the meantime is merged, not lost.
     5. update() changes only the fields it names.
     6. The Vault: a written answer asks the student to mark it themselves.
     7. Nothing is sent anywhere but this site and Supabase.
     8. Saving still works on a database that hasn't been updated yet.
     9. Psychology Named Studies open and save.
    10. The Vault: questions to redo, grades over time, automatic ratings and examiner reports.
    11. The Papers tabs.
    12. Flashcard questions: four different options, the right one marked, asked as a real question with no gaps,
        no sentence-completion or Grade 9 cards, and number answers all written the same way. Review brings a miss
        back later in the session; a quiz runs to its results.
    13. Krillion: every answer matches itself, each prompt has one gem, and answers can be reported.
    14. Practicals lab: every practical opens; a run fills the table and graph and is saved as done;
        the Physics tab shows it and ↺ clears the tick.
    15. Tests: the speaking test opens from the Tests page and the Spanish Speaking tab, saves typed answers
        and lists them at the end.
    16. Glass, the one look: the side rail, the group tabs, the three Home pages with their dots, the
        Subjects panel and every place open without a script error, on a computer and on a phone; a subject
        shows its title alone, the tools rail on the right switches its tools, Focus next opens a
        subtopic whose tools take over the rail, the top right is empty, and Settings → Sidebar changes the rail; search opens from the round button;
        a game plays clear of the sidebar; and anyone who had picked the old Original look gets Glass. */
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cfg = fs.readFileSync(path.join(ROOT, "config.js"), "utf8");
const SB = cfg.match(/supabaseUrl:\s*"([^"]+)"/)[1].replace(/\/+$/, "");
const REF = new URL(SB).hostname.split(".")[0];
const UID = "00000000-0000-4000-8000-000000000001";
const USER = { id: UID, aud: "authenticated", role: "authenticated", email: "student@example.com", user_metadata: { name: "Test Student" }, app_metadata: { provider: "email" }, created_at: "2026-01-01T00:00:00Z" };

/* ---------- a static server for the site ---------- */
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  // The site's own catalogue holds only privately uploaded papers; tests use the worked examples
  const pn = u.pathname === "/vault/index.json" ? "/vault/examples/index.json" : u.pathname;
  let f = path.join(ROOT, decodeURIComponent(pn));
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${server.address().port}/`;

/* ---------- a fake Supabase ---------- */
const docs = new Map(); // path -> { data, version }
let offline = false, oldDatabase = false;
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
function docsQuery(url) {
  let rows = [...docs.entries()].map(([p, d]) => ({ path: p, data: d.data, version: d.version }));
  const eq = url.searchParams.get("path"), like = url.searchParams.get("path");
  if (eq && eq.startsWith("eq.")) rows = rows.filter(r => r.path === eq.slice(3));
  if (like && like.startsWith("like.")) { const pre = like.slice(5).replace(/\\(.)/g, "$1").replace(/%$/, ""); rows = rows.filter(r => r.path.startsWith(pre)); }
  return rows.sort((a, b) => a.path.localeCompare(b.path));
}
async function fakeSupabase(route) {
  const req = route.request(), url = new URL(req.url()), p = url.pathname, method = req.method();
  if (method === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
  if (offline) return route.abort("internetdisconnected");
  const body = req.postData() ? JSON.parse(req.postData()) : null;
  // A database that hasn't had supabase/setup.sql run again: no version column or save functions
  if (oldDatabase && p === "/rest/v1/docs" && method === "GET" && /version/.test(url.searchParams.get("select") || "")) return json(route, { code: "42703", message: "column docs.version does not exist" }, 400);
  if (oldDatabase && /^\/rest\/v1\/rpc\/doc_(put|merge)$/.test(p)) return json(route, { code: "PGRST202", message: "Could not find the function" }, 404);
  if (p.startsWith("/auth/v1/user")) return json(route, USER);
  if (p.startsWith("/auth/v1/token")) return json(route, session());
  if (p === "/rest/v1/docs") {
    if (method === "GET") {
      const rows = docsQuery(url);
      if ((req.headers()["accept"] || "").includes("vnd.pgrst.object")) return rows.length ? json(route, rows[0]) : json(route, null);
      return json(route, rows);
    }
    if (method === "DELETE") { docsQuery(url).forEach(r => docs.delete(r.path)); return json(route, null, 204); }
    if (method === "POST") { [].concat(body).forEach(r => { const cur = docs.get(r.path); docs.set(r.path, { data: r.data, version: cur ? cur.version + 1 : 1 }); }); return json(route, null, 201); }
  }
  if (p === "/rest/v1/rpc/doc_put") {
    const cur = docs.get(body.p_path), base = body.p_base;
    if (!cur) {
      if (base !== null && base > 0) return json(route, { ok: false, version: 0, data: null });
      docs.set(body.p_path, { data: body.p_data, version: 1 }); return json(route, { ok: true, version: 1 });
    }
    if (base !== null && base !== cur.version) return json(route, { ok: false, version: cur.version, data: cur.data });
    cur.data = body.p_data; cur.version++; return json(route, { ok: true, version: cur.version });
  }
  if (p === "/rest/v1/rpc/doc_merge") {
    const cur = docs.get(body.p_path) || { data: {}, version: 0 };
    const next = { data: { ...cur.data, ...body.p_patch }, version: cur.version + 1 };
    docs.set(body.p_path, next); return json(route, next);
  }
  if (p.startsWith("/rest/v1/rpc/")) return json(route, null);
  if (p.startsWith("/rest/v1/")) return json(route, []);
  if (p.startsWith("/storage/") || p.startsWith("/functions/")) return json(route, {}, 404);
  return json(route, {});
}
const session = () => ({ access_token: "test-token", refresh_token: "test-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24, user: USER });

/* ---------- running the checks ---------- */
const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
await context.addInitScript(([key, s]) => { try { if (!localStorage.getItem(key)) localStorage.setItem(key, s); } catch (e) {} }, [`sb-${REF}-auth-token`, JSON.stringify(session())]);
await context.route(SB + "/**", fakeSupabase);
await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
await context.routeWebSocket(/supabase\.co/, ws => ws.close());

const errors = [];
const page = await context.newPage();
page.on("pageerror", e => errors.push(String(e && e.stack || e)));

let failed = 0;
async function check(name, fn) {
  const before = errors.length;
  try { await fn(); if (errors.length > before) throw new Error("Script error:\n  " + errors.slice(before).join("\n  ")); console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n    " + String(e.message || e).split("\n").join("\n    ")); }
}
const until = async (fn, what, ms = 8000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error("Timed out waiting for " + what); await new Promise(r => setTimeout(r, 100)); } };
const db = (fnBody, arg) => page.evaluate(async ([src, a]) => { const db = await window.orbitStore.use("db"); const uid = (await (await window.orbitStore.use("user")).id()); return new Function("db", "uid", "arg", `return (async () => { ${src} })()`)(db, uid, a); }, [fnBody, arg]);

console.log("Orbit smoke tests");
await page.goto(SITE + "index.html");
await page.waitForFunction(() => window.orbitStore && window.TABS !== undefined || document.querySelector("#nav a"), null, { timeout: 15000 });

await check("every tab opens without a script error", async () => {
  const tabs = await page.$$eval("#nav a[data-tab]", as => as.map(a => a.dataset.tab));
  if (tabs.length < 10) throw new Error("Only found " + tabs.length + " tabs");
  for (const id of tabs) {
    await page.evaluate(id => { location.hash = "#" + id; }, id);
    await page.waitForFunction(id => { const v = document.getElementById("view-" + id); return v && !v.hidden; }, id, { timeout: 5000 });
    await page.waitForTimeout(150);
  }
});

const P = `data/users/${UID}/`;
await check("Home loads no subject notes; a subject's notes load when it opens", async () => {
  const fresh = await context.newPage();
  fresh.on("pageerror", e => errors.push(String(e && e.stack || e)));
  await fresh.goto(SITE + "index.html#home"); await fresh.waitForTimeout(1500);
  const home = await fresh.evaluate(() => [...document.scripts].filter(s => /\/notes\//.test(s.src)).length);
  if (home) throw new Error(home + " notes files load on Home");
  await fresh.evaluate(() => { location.hash = "#biology"; });
  await fresh.waitForFunction(() => window.orbitNotes.ready("biology"), null, { timeout: 8000 });
  const st = await fresh.evaluate(() => ({ bio: [...document.scripts].some(s => /notes\/biology\.js/.test(s.src)), sp: [...document.scripts].some(s => /notes\/spanish\.js/.test(s.src)) }));
  await fresh.close();
  if (!st.bio) throw new Error("Biology's notes did not load when Biology opened");
  if (st.sp) throw new Error("Spanish notes loaded on the Biology page");
});

await page.evaluate(() => window.orbitNotes.all());
await check("every extra note (notes/*.js) belongs to a real subtopic", async () => {
  const bad = await page.evaluate(() => {
    const out = [];
    (window.ORBIT_NOTES || []).forEach(x => Object.keys(x.notes || {}).forEach(name => {
      if (!ALL_SUBS.some(s => s.topic.id === x.topic && s.name === name)) out.push(x.topic + " › " + name);
    }));
    return out;
  });
  if (bad.length) throw new Error("No such subtopic: " + bad.join("; "));
});

await check("a change saves, with a version number", async () => {
  await db(`await db.doc("data/users/" + uid + "/smoke").set({ a: 1 });`);
  const d = docs.get("smoke");
  if (!d || d.data.a !== 1 || d.version !== 1) throw new Error("Server has " + JSON.stringify(d));
});

await check("offline changes wait on the device, then save", async () => {
  offline = true;
  await db(`await db.doc("data/users/" + uid + "/smoke").set({ a: 2 });`);
  await until(() => page.evaluate(() => { const p = document.querySelector(".sync-pill"); return p && !p.hidden && /Offline/.test(p.textContent); }), "the Offline pill");
  const queued = await page.evaluate(() => window.orbitSync.state().waiting);
  if (queued !== 1) throw new Error("Expected 1 change waiting, got " + queued);
  if (docs.get("smoke").data.a !== 1) throw new Error("The server changed while offline");
  // The change survives a reload while offline
  await page.reload();
  await page.waitForFunction(() => window.orbitSync, null, { timeout: 15000 });
  await db(`return 1;`);
  await until(() => page.evaluate(() => window.orbitSync.state().waiting === 1), "the queue to load after reload");
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await until(() => docs.get("smoke").data.a === 2, "the change to reach the server");
  await until(() => page.evaluate(() => window.orbitSync.state().waiting === 0), "the queue to empty");
});

await check("a save from another device is merged, not overwritten", async () => {
  await db(`await db.doc("data/users/" + uid + "/merge").set({ mine: 1, theirs: 1 });`);
  await db(`await db.doc("data/users/" + uid + "/merge").get();`);
  // Another device changes "theirs" behind this one's back
  const d = docs.get("merge"); d.data = { ...d.data, theirs: 2, extra: true }; d.version++;
  await db(`await db.doc("data/users/" + uid + "/merge").set({ mine: 2, theirs: 1 });`);
  const now = docs.get("merge").data;
  if (now.mine !== 2 || now.theirs !== 2 || now.extra !== true) throw new Error("Merged to " + JSON.stringify(now));
});

await check("update() changes only the fields it names", async () => {
  docs.set("upd", { data: { keep: "yes", n: 1 }, version: 1 });
  await db(`await db.doc("data/users/" + uid + "/upd").update({ n: 2 });`);
  const now = docs.get("upd").data;
  if (now.keep !== "yes" || now.n !== 2) throw new Error("Got " + JSON.stringify(now));
});

await check("the Vault asks the student to mark a written answer", async () => {
  await page.evaluate(() => { location.hash = "#vault/paper/orbit-bio-p1h-a/answer"; });
  const box = page.locator("#vt-p-01-3 textarea").first();
  await box.waitFor({ timeout: 10000 });
  await box.fill("The nucleus controls the cell and the cell membrane controls what enters.");
  const mark = page.locator('#vt-p-01-3 [data-act="mark"]');
  await mark.waitFor({ timeout: 5000 });
  await mark.click();
  await page.locator('#vt-p-01-3 [data-act="self"]').first().waitFor({ timeout: 5000 });
  await page.locator('#vt-p-01-3 [data-act="self"][data-n="2"]').click();
  await page.locator("#vt-p-01-3 .vt-score").waitFor({ timeout: 5000 });
  const score = await page.locator("#vt-p-01-3 .vt-score").innerText();
  if (!/2\s*\/\s*2/.test(score)) throw new Error("Score shows " + score);
});

await check("the Vault: questions to redo, grades over time and automatic ratings", async () => {
  const now = Date.now();
  await db(`await db.doc("data/users/" + uid + "/vault/attempts/orbit-ma-p1h-a").set(arg);`, {
    paperId: "orbit-ma-p1h-a", status: "completed", startedAt: now - 9e5, completedAt: now, total: 30, score: 3,
    result: { score: 3, total: 30, pct: 10, grade: 0 },
    history: [{ score: 20, total: 30, grade: 6, completedAt: now - 5 * 864e5 }],
    answers: { "1": { choice: ["A"], mark: { awarded: 0, max: 1, by: "rule" } }, "2": { final: "1", mark: { awarded: 3, max: 3, by: "rule" } }, "3": { final: "0", mark: { awarded: 0, max: 2, by: "rule" } } },
  });
  await page.evaluate(() => { location.hash = "#vault"; });
  // The Vault shows one subject at a time: pick Maths in the top bar
  await page.evaluate(() => { const b = document.querySelector('#view-vault [data-vsub="Maths"]'); if (b) b.click(); });
  await page.locator(".vt-redo").waitFor({ timeout: 10000 });
  const redo = await page.locator(".vt-redo").textContent();
  if (!/2 questions/.test(redo)) throw new Error("Redo says: " + redo);
  const card = await page.locator(".vt-gcard").first().textContent();
  if (!/Maths/.test(card) || !/Predicted/.test(card)) throw new Error("Grades card says: " + card);
  // Redo the two questions: get question 1 right this time and hand in
  await page.evaluate(() => { location.hash = "#vault/redo"; });
  const q1 = page.locator('[id="vt-p-orbit-ma-p1h-a--1"]');
  await q1.waitFor({ timeout: 10000 });
  if (await page.locator('[id="vt-p-orbit-ma-p1h-a--3"]').count() !== 1) throw new Error("Question 3 isn’t in the redo set");
  const right = await page.evaluate(() => window.orbitVault.loadPaper("orbit-ma-p1h-a").then(d => d.parts.find(p => p.id === "1").scheme.correct[0]));
  await q1.locator(`.vt-opt[data-opt="${right}"]`).click();
  await page.waitForTimeout(500);
  const hand = page.locator('[data-act="handin"]');
  await hand.click(); await hand.click();
  await page.waitForFunction(() => /\/review$/.test(location.hash), null, { timeout: 10000 });
  await page.locator(".vt-autorated").waitFor({ timeout: 5000 });
  const left = await page.evaluate(() => window.orbitVault.test.redoHits("all").map(h => h.pid));
  if (left.join() !== "3") throw new Error("Still to redo: " + left.join());
  const rated = await page.evaluate(() => Object.keys(syl.ratings).length);
  if (!rated) throw new Error("No ratings were set");
});

await check("the Vault: examiner reports show on the cover and under the mark scheme", async () => {
  const res = await page.evaluate(async () => {
    const d = await window.orbitVault.loadPaper("orbit-ma-p1h-a");
    return window.orbitVault.test.applyReport(d, { url: "https://example.com/report.pdf", series: "June 2026", summary: "Most students did well.", questions: { "01": "Read the options carefully.", "Q4(a)": "Expand fully.", "99": "No such question" } });
  });
  if (res.n !== 2 || res.missed.join() !== "99") throw new Error("Applied " + JSON.stringify(res));
  await page.evaluate(() => { location.hash = "#vault/paper/orbit-ma-p1h-a"; });
  await page.locator(".vt-report").first().waitFor({ timeout: 5000 });
  const txt = await page.locator(".vt-report").first().innerText();
  if (!/Most students did well/.test(txt) || !/full report/i.test(txt)) throw new Error("Report box says: " + txt);
});

await check("the Vault: a speaking test shows its cards with nothing to answer", async () => {
  await page.evaluate(() => { location.hash = "#vault/paper/orbit-sp-p2h-a/answer"; });
  await page.locator(".vt-spk-card").first().waitFor({ timeout: 5000 });
  const hash = await page.evaluate(() => location.hash);
  if (hash !== "#vault/paper/orbit-sp-p2h-a") throw new Error("The answer page wasn't sent back to the cards: " + hash);
  const n = await page.locator(".vt-spk-card").count();
  if (n !== 4) throw new Error(`Expected 4 cards, saw ${n}`);
  if (await page.locator('#view-vault .vt-part, #view-vault [data-vt="start"], #view-vault textarea').count()) throw new Error("A speaking test shows answer boxes or a Start button");
  await page.click('[data-spk-test="2"]');
  const shown = await page.locator(".vt-spk-card .vt-spk-head b").allInnerTexts();
  if (shown.join() !== "Role-play 2,Reading aloud 1,Photo card A") throw new Error("Test 2 shows " + shown.join(", "));
  await page.click('[data-spk-test="0"]');
  if (await page.locator(".vt-spk-card").count() !== 4) throw new Error("All cards didn't come back");
});

await check("Label diagrams: a diagram's labels hide behind numbers, typed answers are marked and the best score saves", async () => {
  const fair = await page.evaluate(() => { const L = window.orbitLabels; return [
    L.right("mitochondria", ["Mitochondrion"]), L.right("cell wal", ["Cell wall"]), L.right("vacuole", ["Permanent", "vacuole"]),
    L.right("outer core", ["Outer core", "liquid iron and nickel"]), L.right("acrosome", ["Acrosome (enzymes)"]), !L.right("nucleus", ["Cell membrane"]), !L.right("", ["Lens"])]; });
  if (fair.some(x => !x)) throw new Error("Marking got these wrong: " + JSON.stringify(fair));
  await page.evaluate(() => { location.hash = "#biology"; });
  await page.click('.gl-trail [data-tool="diagrams"]');
  await page.locator('#view-biology [data-lq-open="animal-cell"]').click();
  const inputs = page.locator("#view-biology .lq-list input");
  await inputs.first().waitFor({ timeout: 5000 });
  const n = await inputs.count(), marks = await page.locator("#view-biology .lq-art .lq-m").count();
  if (n !== 5 || marks !== 5) throw new Error(`Expected 5 numbered labels, saw ${n} boxes and ${marks} numbers`);
  if (await page.locator("#view-biology .lq-art text.lq-hide").count() !== 5) throw new Error("The labels aren't hidden");
  for (let i = 0; i < n; i++) await inputs.nth(i).fill("nucleus");
  await page.click('#view-biology [data-lq="check"]');
  const sc = await page.locator("#view-biology .lq-score").innerText();
  if (!/^1 out of 5/.test(sc)) throw new Error("Score: " + sc);
  await page.locator('#view-biology [data-lq="mine"]').first().click();
  await page.waitForTimeout(600);
  await page.waitForTimeout(900);
  const saved = [...docs.entries()].find(([k]) => /labels/.test(k));
  if (!saved || saved[1].data.best["animal-cell"].got !== 2) throw new Error("Not saved: " + JSON.stringify(saved && saved[1].data) + " docs: " + [...docs.keys()].join(", "));
});

await check("Psychology Named Studies: a study opens, a card flips and a 9-mark draft saves", async () => {
  await page.evaluate(() => { location.hash = "#psychology"; });
  await page.click('.gl-trail [data-tool="studies"]');
  await page.locator('[data-ns-open="asch"]').click();
  await page.locator(".ns-aprc").waitFor({ timeout: 5000 });
  await page.locator(".ns-fc").click();
  await page.locator('[data-ns="know"]').click();
  await page.locator(".ns-draft textarea").fill("Asch tested conformity.");
  await page.waitForTimeout(900);
  const saved = [...docs.entries()].find(([k]) => /psy-studies/.test(k));
  if (!saved || !saved[1].data.known["asch:0"] || !/conformity/.test(saved[1].data.drafts.asch)) throw new Error("Not saved: " + JSON.stringify(saved));
});

await check("no request goes anywhere but this site and Supabase", async () => {
  const seen = [];
  page.on("request", r => { const u = r.url(); if (!u.startsWith(SITE) && !u.startsWith(SB) && !/fonts\.(googleapis|gstatic)\.com|^data:|^blob:/.test(u)) seen.push(u); });
  await page.reload();
  await page.waitForTimeout(1500);
  if (seen.length) throw new Error("Unexpected requests:\n" + seen.join("\n"));
});

await check("saving still works before the database is updated", async () => {
  oldDatabase = true;
  await page.reload();
  await page.waitForFunction(() => window.orbitSync, null, { timeout: 15000 });
  await db(`await db.doc("data/users/" + uid + "/old").set({ a: 1 }); await db.doc("data/users/" + uid + "/old").update({ b: 2 });`);
  const now = docs.get("old") && docs.get("old").data;
  if (!now || now.a !== 1 || now.b !== 2) throw new Error("Got " + JSON.stringify(now));
  oldDatabase = false;
});

await check("the Papers tabs work", async () => {
  await page.evaluate(() => { location.hash = "#vault"; }); await page.waitForTimeout(800);
  await page.click('#view-vault .o-ptabs a[href="#past-papers"]'); await page.waitForTimeout(400);
  const pp = await page.evaluate(() => !document.getElementById("view-past-papers").hidden && document.querySelector("#view-past-papers .o-ptabs [aria-selected=true]").textContent);
  if (pp !== "Logged papers") throw new Error("The Logged papers tab didn't open");
});

await page.evaluate(() => window.orbitNotes.all());
await check("practice questions: every subtopic has some, a topic quiz runs, and quiz history can be uncounted, re-marked and deleted", async () => {
  const counts = await page.evaluate(() => SUBJECTS.map(d => ({ id: d.id, empty: d.subs.filter(s => !window.orbitPractice.fullBank(s, 1).length).map(s => s.name), n: window.orbitPractice.count(d) })));
  const empty = counts.filter(c => c.empty.length);
  if (empty.length) throw new Error("Subtopics with no practice questions: " + empty.map(c => c.id + ": " + c.empty.slice(0, 5).join(", ")).join("; "));
  const bad = await page.evaluate(() => { const out = []; SUBJECTS.forEach(d => d.subs.forEach(s => window.orbitPractice.fullBank(s, 1).forEach(q => { if (!(q.m >= 1) || !q.q || !q.ms.length) out.push(s.key + " " + q.kind); }))); return out; });
  if (bad.length) throw new Error("Questions without marks or a mark scheme: " + bad.slice(0, 5).join(", "));
  await page.evaluate(() => { location.hash = "#biology"; }); await page.waitForTimeout(700);
  await page.click('.gl-trail [data-tool="practice"]'); await page.waitForTimeout(400);
  await page.click("#view-biology [data-pq-tquiz]"); await page.waitForTimeout(300);
  await page.fill("#view-biology [data-pq-ans]", "My answer");
  await page.click("#view-biology [data-pq-show]"); await page.waitForTimeout(200);
  if (!(await page.$("#view-biology .pq-ms li"))) throw new Error("The mark scheme didn't show");
  await page.click('#view-biology [data-pq-mark="0"]'); await page.waitForTimeout(200);
  const second = await page.$eval("#view-biology .pq-bt span", s => s.textContent);
  if (!/Question 2/.test(second)) throw new Error("Marking didn't move on: " + second);
  page.once("dialog", d => d.accept());
  await page.click("#view-biology [data-pq-back]");
  await page.waitForTimeout(400);
  const redo = () => page.evaluate(() => Object.keys(window.orbitPractice.derived(SUBJECTS.find(d => d.id === "bio")).redo).length);
  const saved = await page.evaluate(() => (JSON.parse(localStorage.getItem("orbit-practice") || "{}").runs || []).length);
  if (saved !== 1) throw new Error("The quiz wasn't saved to history");
  if (!(await redo())) throw new Error("The dropped mark wasn't added to redo");
  // History: the quiz is listed; not counting it takes it out of redo; deleting removes it, and undo brings it back
  await page.click("#view-biology [data-pq-hist]"); await page.waitForTimeout(300);
  if ((await page.$$("#view-biology .pq-hrow")).length !== 1) throw new Error("Quiz history doesn't list the quiz");
  await page.click("#view-biology .pq-hrow [data-pq-count]"); await page.waitForTimeout(200);
  if (await redo()) throw new Error("A quiz that isn't counted still adds to redo");
  if (!(await page.$("#view-biology .pq-hrow.off"))) throw new Error("The quiz isn't shown as not counted");
  await page.click("#view-biology .pq-hrow [data-pq-count]"); await page.waitForTimeout(200);
  if (!(await redo())) throw new Error("Counting the quiz again didn't restore redo");
  await page.click("#view-biology .pq-hmain"); await page.waitForTimeout(200);
  await page.click("#view-biology .pq-rv summary");
  await page.selectOption("#view-biology [data-pq-remark]", { index: 0 }); await page.waitForTimeout(200);
  await page.click("#view-biology [data-pq-hback]"); await page.waitForTimeout(200);
  await page.click("#view-biology .pq-hrow [data-pq-del]"); await page.waitForTimeout(200);
  if ((await page.$$("#view-biology .pq-hrow")).length) throw new Error("Deleting didn't remove the quiz");
  await page.click("#toast-action"); await page.waitForTimeout(300);
  if ((await page.$$("#view-biology .pq-hrow")).length !== 1) throw new Error("Undo didn't bring the quiz back");
  await page.click("#view-biology [data-pq-home]");
  // Leaving the tab hides it: another tab's page shows instead
  await page.click('.gl-trail [data-tool="cards"]'); await page.waitForTimeout(300);
  const left = await page.evaluate(() => getComputedStyle(document.querySelector('#view-biology [data-pane="practice"]')).display);
  if (left !== "none") throw new Error("The Practice questions page stays on screen after choosing another tab");
});

await page.evaluate(() => window.orbitNotes.all());
await check("quiz questions are fair: four different options, the right one marked, a real question and no gaps", async () => {
  const bad = await page.evaluate(() => {
    const all = buildCards(), out = [];
    if (all.some(c => c.kind === "g9" && quizOK(c))) out.push("a Grade 9 card is quizzed");
    let made = 0, tried = 0;
    all.filter(quizOK).forEach((c, i) => {
      if (i % 3) return; // a third of them is plenty
      tried++;
      const q = makeQuestion(c, all) || makeQuestion(c, all); if (!q) return;
      made++;
      if (q.options.length !== 4 || new Set(q.options).size !== 4) out.push("options: " + c.front);
      if (!(q.correct >= 0 && q.correct < 4)) out.push("no right answer: " + c.front);
      if (["point", "g9", "model"].includes(c.kind)) out.push("excluded kind quizzed: " + c.kind);
      const nums = q.options.filter(o => /^\(?HT?\)?\s*-?\d/.test(o));
      if (nums.length === 4 && new Set(q.options.map(o => /\.$/.test(o))).size > 1) out.push("numbers written differently: " + q.options.join(" | "));
      const t = quizText(c, q); if (!t.ctx || !t.ask) out.push("no context: " + c.front);
      if (!/\?$/.test(q.ask)) out.push("not a question: " + q.ask);
      if (!c.term && c.kind !== "source" && c.kind !== "meaning") out.push("a card that isn't a key term, word or quotation: " + c.front);
      if (q.options.some(o => o.includes("____")) || (q.panel || "").includes("____")) out.push("a gap in a question: " + c.front);
    });
    if (made < tried * 0.97) out.push(`only ${made} of ${tried} cards made a question`);
    if (all.some(c => ["summary", "g9", "mistake", "exam", "point", "model"].includes(c.kind))) out.push("summary, insight, mistake or exam cards are still in the deck");
    return out.slice(0, 5);
  });
  if (bad.length) throw new Error(bad.join("\n"));
});

await check("Review: a question opens, a miss comes back later in the session, and Continue moves on", async () => {
  const r = await page.evaluate(async () => {
    startStudy("subject:bio", "cards", "all");
    await new Promise(r => setTimeout(r, 200));
    const q = S.qs[0], t = quizText(q.card, q);
    const ask = document.querySelector("#st-body .qz-ask").textContent, opts = [...document.querySelectorAll("#st-body .opt-text")].map(o => o.textContent);
    const shown = ask.replace(/\s+/g, " ").trim() === t.ask && opts.join("|") === q.options.join("|");
    const flip = !!document.querySelector("#study .card3d, #study .tilt, [data-act='flip']");
    const n = S.qs.length, id = q.card.id;
    document.querySelector(`#st-body .opt[data-opt="${(q.correct + 1) % 4}"]`).click();
    const fb = !document.getElementById("st-fb").hidden && /Not quite/.test(document.getElementById("st-fb").textContent);
    const back = S.qs.length === n + 1 && S.qs.slice(1).some(x => x.card.id === id && x.again);
    document.querySelector("#st-fb [data-act='next']").click();
    const moved = S.i === 1 && document.getElementById("st-fb").hidden;
    closeStudy();
    return { shown, flip, fb, back, moved, ask, main: t.ask };
  });
  if (!r.shown) throw new Error("Review shows " + r.ask + " instead of " + r.main);
  if (r.flip) throw new Error("The flip card is still there");
  if (!r.fb) throw new Error("No feedback bar after a wrong answer");
  if (!r.back) throw new Error("A missed question doesn't come back later in the session");
  if (!r.moved) throw new Error("Continue didn't move on to the next question");
});

await page.evaluate(() => window.orbitNotes.all());
await check("a quiz runs to the end and lists the misses", async () => {
  const r = await page.evaluate(async () => {
    studyOpts.len = "10"; startStudy("subject:sp", "quiz");
    const n = S.qs.length;
    for (let i = 0; i < n; i++) { const q = S.qs[S.i]; answer(i === 0 ? -1 : q.correct); nextQ(); }
    const res = document.querySelector("#st-body .result"), misses = document.querySelectorAll("#st-body .miss").length;
    closeStudy();
    return { n, res: !!res, misses };
  });
  if (r.n !== 10) throw new Error("A 10-question quiz had " + r.n + " questions");
  if (!r.res) throw new Error("No results screen");
  if (r.misses !== 1) throw new Error("Expected 1 miss listed, saw " + r.misses);
});

await check("Krillion: every answer matches itself, one gem per prompt, and answers can be reported", async () => {
  const kp = await context.newPage();
  await kp.goto(SITE + "games/krillion.html"); await kp.waitForFunction(() => typeof krLoad === "function", null, { timeout: 10000 });
  const res = await kp.evaluate(() => {
    const db = krLoad(), bad = [];
    db.qs.filter(q => q.raw.a).forEach(q => {
      if (q.list.filter(e => e.tier === 6).length > 1) bad.push("more than one gem: " + q.p);
      q.list.forEach(e => e.names.forEach(nm => { const m = krMatch(q, nm); if (!m.ok || m.ent !== e) bad.push(q.p + " :: " + nm); }));
    });
    krStartUnlimited();
    for (let i = 0; i < 20 && KR.run; i++) { if (KR.run.phase === "q") { const q = krLoad().byId.get(KR.run.ids[KR.run.i]); krLock({ ent: q.list[0], fz: false, inp: q.list[0].name }); } else { try { krNextQ(); } catch (e) { krFinish(); } } }
    if (KR.run) krFinish();
    return { n: db.qs.length, bad: bad.slice(0, 5), nbad: bad.length, report: !!document.querySelector(".kr-rep-btn"), all: !!document.querySelector(".kr-all") };
  });
  await kp.close();
  if (res.nbad) throw new Error(res.nbad + " answers don't match: " + res.bad.join("; "));
  if (!res.report || !res.all) throw new Error("The results screen is missing See all answers or Report");
});

await check("Games: a library of square tiles, and Krillion plays between the top bar and the dock", async () => {
  await page.evaluate(() => { location.hash = "#games"; });
  await page.locator('#view-games a.gl-game[href="#games/krillion"]').waitFor({ timeout: 5000 });
  const box = await page.locator("#view-games .gl-game .gl-cover").first().boundingBox();
  if (Math.abs(box.width - box.height) > 1) throw new Error("The cover isn't square: " + box.width + "×" + box.height);
  await page.locator('#view-games a.gl-game[href="#games/krillion"]').click();
  await page.frameLocator(".gm-stage iframe").locator("#krRoot .kr-hero").waitFor({ timeout: 15000 });
  const fit = await page.evaluate(() => {
    const st = document.querySelector(".gm-stage").getBoundingClientRect(), bar = document.querySelector(".topbar").getBoundingClientRect();
    return { top: st.top, bar: bar.bottom, full: !!document.fullscreenElement, crumbs: document.querySelector(".o-crumbs").textContent.replace(/\s+/g, " ") };
  });
  if (Math.abs(fit.top - fit.bar) > 2) throw new Error(`The game starts at ${fit.top}px, not under the top bar (${fit.bar}px)`);
  if (fit.full) throw new Error("Krillion went browser full screen");
  if (!/Games.*Krillion/.test(fit.crumbs)) throw new Error("Breadcrumb reads " + fit.crumbs);
  await page.evaluate(() => { location.hash = "#games"; });
  await page.waitForFunction(() => document.querySelector(".gm-stage").hidden && !document.documentElement.classList.contains("gm-on"), null, { timeout: 5000 });
});

await check("Study log: log a session and it shows in the history", async () => {
  await page.evaluate(() => { location.hash = "#study-log"; });
  await page.locator("#f-topic").fill("Smoke test topic");
  await page.locator('#f-time [data-m="30"]').click();
  await page.locator("#log-btn").click();
  await page.locator("#log-list .entry", { hasText: "Smoke test topic" }).waitFor({ timeout: 5000 });
  const subs = await page.$$eval("#subject-tabs .stab", b => b.map(x => x.dataset.s));
  if (subs.indexOf("Geography") > subs.indexOf("Psychology") || subs.indexOf("Psychology") > subs.indexOf("Religious Studies")) throw new Error("Subjects out of order: " + subs.join(", "));
  await page.locator('#log-list .entry:has-text("Smoke test topic") .del').click({ force: true });
});

await check("Tests: the speaking test opens from its Practice button, a typed answer saves and the answers show at the end", async () => {
  await page.evaluate(() => { localStorage.removeItem("orbit-tests-v1"); location.hash = "#tests"; });
  const card = page.locator('#view-tests .tst-card[data-test="sp-speaking-dec-2026"]');
  await card.waitFor({ timeout: 5000 });
  if (!(await card.textContent()).includes("December 2026 Speaking Test")) throw new Error("test card has no title");
  await card.locator("[data-tst-practice]").first().click();
  await page.locator("#tst .tst-input").waitFor({ timeout: 5000 });
  const n = await page.evaluate(() => window.orbitTests.TESTS[0].qs.length);
  await page.locator("#tst [data-tact=save]").click();
  if (await page.locator("#tst [data-r=fb]").isVisible()) throw new Error("an empty answer was saved");
  await page.locator("#tst .tst-input").fill("Vivo en un pueblo pequeño ");
  await page.locator('#tst [data-key="á"]').click();
  await page.locator("#tst [data-tact=save]").click();
  await page.locator("#tst .tst-fb .fb-next").waitFor({ timeout: 3000 });
  await page.locator("#tst .tst-fb .fb-next").click();
  if (!(await page.locator("#tst .qz-ctx").textContent()).includes(`Question 2 of ${n}`)) throw new Error("Continue didn't move on");
  for (let i = 1; i < n; i++) await page.locator("#tst [data-tact=skip]").click();
  await page.locator("#tst .tst-sum").waitFor({ timeout: 3000 });
  const sum = await page.locator("#tst .tst-sum").textContent();
  if (!sum.includes("Vivo en un pueblo pequeño á") || !sum.includes(`1/${n}`)) throw new Error("the summary doesn't show the answer");
  await page.keyboard.press("Escape");
  await page.locator('#view-tests [data-tst-review]').waitFor({ timeout: 3000 });
  await page.evaluate(() => { location.hash = "#spanish"; });
  await page.locator('.gl-trail [data-tool="speaking"]').click();
  await page.locator('#view-spanish [data-tst-practice="sp-speaking-dec-2026"]').click();
  await page.locator("#tst .tst-input").waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
});

await check("Practicals lab: every practical opens, a run is saved as done, and a science tab can clear the tick", async () => {
  await page.evaluate(() => { location.hash = "#practicals"; });
  await page.locator('#view-practicals [data-lab="p-spring"]').click();
  const frame = page.frameLocator(".gm-full iframe");
  await frame.locator("#tabs").waitFor({ timeout: 15000 });
  const fr = page.frames().find(f => /labs\/practicals\.html/.test(f.url()));
  const bad = await fr.evaluate(async () => {
    const errs = []; addEventListener("error", e => errs.push(e.message));
    for (const d of window.LAB.ALL) {
      location.hash = d.id; await new Promise(r => setTimeout(r, 120));
      document.querySelector('#tabs [data-tab="do"]').click(); document.querySelector('#tabs [data-tab="exam"]').click();
      if (/went wrong/.test(document.getElementById("hud").textContent)) errs.push(d.id + " didn't set up");
      if (!d.qs.length || !d.method.length) errs.push(d.id + " has no questions or method");
    }
    location.hash = "p-spring"; await new Promise(r => setTimeout(r, 150));
    return errs;
  });
  if (bad.length) throw new Error(bad.join("; "));
  await frame.locator('#tabs [data-tab="do"]').click();
  await frame.locator("#ff").click();
  await frame.locator("#all").click();
  await frame.locator("#run", { hasText: "All done" }).waitFor({ timeout: 60000 });
  if (await frame.locator("#table td").count() < 7) throw new Error("The results table didn't fill");
  if (!(await frame.locator("#graph canvas").count())) throw new Error("No graph");
  await until(async () => (await db(`const s = await db.doc("data/users/" + uid + "/practicals").get(); return s.exists && s.data().done;`) || {})["p-spring"], "the practical to be saved as done", 10000);
  await page.locator(".gm-full [data-lexit]").click();
  await page.locator('#view-practicals .lab-card.done [data-lab="p-spring"]').waitFor({ timeout: 5000 });
  // the Practicals lab tab on Physics shows the tick, and ↺ clears it
  await page.evaluate(() => { location.hash = "#physics"; });
  await page.click('.gl-trail [data-tool="lab"]');
  await page.locator('#view-physics .lab-card.done [data-lab="p-spring"]').waitFor({ timeout: 5000 });
  await page.click('#view-physics [data-labclear="p-spring"]');
  await until(async () => !(await db(`const s = await db.doc("data/users/" + uid + "/practicals").get(); return s.exists && s.data().done;`) || {})["p-spring"], "the tick to be cleared", 10000);
  if (await page.locator('#view-physics .lab-card.done').count()) throw new Error("The tick is still showing after clearing it");
});
await check("the Vault: the Maths paper maker makes a paper you answer and mark in the Vault", async () => {
  await page.evaluate(() => { location.hash = "#vault"; });
  await page.locator('#view-vault [data-vsub="Maths"]').first().waitFor({ state: "attached", timeout: 10000 });
  await page.evaluate(() => document.querySelector('#view-vault [data-vsub="Maths"]').click());
  await page.locator('.vt-gen-host [data-mx="make"]').click();
  const part = page.locator("#view-vault .vt-part").first();
  await part.waitFor({ timeout: 10000 });
  const hash = decodeURIComponent(await page.evaluate(() => location.hash));
  if (!/^#vault\/paper\/gen--ma--/.test(hash)) throw new Error("Opened " + hash);
  if (!(await part.locator('.vt-mode [data-mode="ink"]').count())) throw new Error("No Write option");
  await part.locator("textarea").fill("my working");
  await part.locator("[data-final]").fill("1");
  await part.locator('[data-act="mark"]').click();
  await part.locator(".vt-ms-body").waitFor({ timeout: 5000 });
  const ms = await part.locator(".vt-ms-body").innerText();
  if (!/Method/.test(ms) || !/Answer/.test(ms)) throw new Error("Mark scheme says: " + ms);
  await page.evaluate(() => { location.hash = "#vault"; });
  await page.locator(".vt-gen-list .vt-paper").first().waitFor({ timeout: 10000 });
});

await check("Maths practice questions: type or write, and a mark scheme", async () => {
  await page.evaluate(() => { location.hash = "#maths"; });
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('#view-maths .seg [data-seg="practice"]').click());
  if (await page.locator('#view-maths .seg [data-seg="papers"]').count()) throw new Error("The paper maker is still on the Maths page");
  await page.locator('#view-maths [data-mx="daily"]').click();
  const q = page.locator("#view-maths .mx-run .mxq").first();
  await q.locator("textarea").fill("2x = 6");
  await q.locator('[data-mx="amode"][data-v="ink"]').click();
  await q.locator(".vt-ink-pad canvas").first().waitFor({ timeout: 5000 });
  await q.locator('[data-mx="amode"][data-v="type"]').click();
  if (await q.locator("textarea").inputValue() !== "2x = 6") throw new Error("Typed working was lost");
  await q.locator('[data-mx="toggle"]').click();
  const sol = await q.locator(".mx-sol").innerText();
  if (!/Mark scheme/i.test(sol)) throw new Error("Shows: " + sol);
});

await check("the Guide: tabs, a page per subject, tutor prompts and buttons into the app", async () => {
  await page.evaluate(() => { location.hash = "#guide"; });
  await page.evaluate(() => document.querySelector('#gd-seg [data-gdtab="tutors"]').click());
  if (await page.locator("#view-guide .gx-tutors, #view-guide a[href*='claude.ai']").count()) throw new Error("Tutor links should be gone");
  if (!await page.locator("#view-guide .gx-prompt").count()) throw new Error("No tutor prompts");
  await page.evaluate(() => document.querySelector('#gd-seg [data-gdtab="subjects"]').click());
  if (await page.locator("#view-guide .gx-subs [data-sub]").count() !== 10) throw new Error("Not 10 subjects");
  await page.locator('#view-guide .gx-subs [data-sub="chem"]').click();
  await page.waitForFunction(() => document.querySelector('#view-guide .gx-subject[data-subject="chem"]'), null, { timeout: 5000 });
  if (await page.locator("#view-guide .gx-exams li").count() !== 2) throw new Error("Chemistry should list 2 papers");
  if (await page.locator("#view-guide .gx-prompt").count() !== 3) throw new Error("Chemistry should have 3 tutor prompts");
  await page.locator('#view-guide [data-go="seg:blurt"]').click();
  await page.waitForFunction(() => location.hash === "#chemistry" && document.querySelector('#view-chemistry .seg [data-seg="blurt"]').getAttribute("aria-selected") === "true", null, { timeout: 5000 });
});

await check("old Equation drill and Exam mixer data is cleared from this device and the account", async () => {
  ["eqdrill", "mixer"].forEach(n => docs.set(n, { data: { old: true }, version: 1 }));
  await page.evaluate(() => {
    localStorage.removeItem("orbit-cleared-drill-mixer");
    ["orbit-eqdrill", "orbit-mixer", "orbit-drill-ui", "orbit-mixer-ui"].forEach(k => localStorage.setItem(k, "{}"));
  });
  await page.reload();
  await page.waitForFunction(() => localStorage.getItem("orbit-cleared-drill-mixer") === "1", null, { timeout: 15000 });
  const left = await page.evaluate(() => ["orbit-eqdrill", "orbit-mixer", "orbit-drill-ui", "orbit-mixer-ui"].filter(k => localStorage.getItem(k) !== null));
  if (left.length) throw new Error("Still on this device: " + left.join(", "));
  for (let i = 0; i < 50 && ["eqdrill", "mixer"].some(n => docs.has(n)); i++) await page.waitForTimeout(200);
  const still = ["eqdrill", "mixer"].filter(n => docs.has(n));
  if (still.length) throw new Error("Still in the account: " + still.join(", "));
});

await check("on a phone, every tab opens without a script error", async () => {
  const phone = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block" });
  await phone.addInitScript(([key, s]) => { try { if (!localStorage.getItem(key)) localStorage.setItem(key, s); } catch (e) {} }, [`sb-${REF}-auth-token`, JSON.stringify(session())]);
  await phone.route(SB + "/**", fakeSupabase);
  await phone.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await phone.routeWebSocket(/supabase\.co/, ws => ws.close());
  const pg = await phone.newPage();
  pg.on("pageerror", e => errors.push(String(e && e.stack || e)));
  await pg.goto(SITE + "index.html");
  await pg.waitForFunction(() => document.documentElement.dataset.device === "phone" && document.querySelector(".gl-rail"), null, { timeout: 15000 });
  const tabs = await pg.$$eval("#nav a[data-tab]", as => as.map(a => a.dataset.tab));
  for (const id of tabs) {
    await pg.evaluate(id => { location.hash = "#" + id; }, id);
    await pg.waitForFunction(id => { const v = document.getElementById("view-" + id); return v && !v.hidden; }, id, { timeout: 5000 });
    await pg.waitForTimeout(100);
  }
  await phone.close();
});

async function glassContext(opts, prefs) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  if (prefs) await ctx.addInitScript(p => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("orbit-prefs", p); } }, JSON.stringify(prefs));
  await ctx.addInitScript(([key, s]) => { try { if (!localStorage.getItem(key)) localStorage.setItem(key, s); } catch (e) {} }, [`sb-${REF}-auth-token`, JSON.stringify(session())]);
  await ctx.route(SB + "/**", fakeSupabase);
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await ctx.routeWebSocket(/supabase\.co/, ws => ws.close());
  const pg = await ctx.newPage();
  pg.on("pageerror", e => errors.push(String(e && e.stack || e)));
  await pg.goto(SITE + "index.html");
  await pg.waitForFunction(() => document.documentElement.dataset.ui === "glass" && document.querySelector(".gl-rail") && document.querySelector(".gl-pager"), null, { timeout: 15000 });
  return { ctx, pg };
}
async function glassTour(pg) {
  // Home: three pages, the dots move between them and the solar system is on the first
  if (await pg.$$eval(".gl-page", x => x.length) !== 3) throw new Error("Home should have three pages");
  if (!await pg.$(".gl-p1 #today")) throw new Error("The solar system is not on the first Home page");
  for (const i of [2, 1, 0]) {
    await pg.click(`.gl-dots [data-page="${i}"]`);
    await until(() => pg.evaluate(i => document.querySelector(`.gl-dots [data-page="${i}"]`).getAttribute("aria-selected") === "true" && !document.querySelectorAll(".gl-page")[i].inert, i), "Home page " + (i + 1));
  }
  // Every place on the rail, and every tab inside it
  const places = await pg.$$eval(".gl-rail a[data-place]:not([hidden])", as => as.map(a => a.dataset.place));
  if (places.length < 4) throw new Error("Only " + places.length + " places on the rail");
  for (const id of places) {
    await pg.click(`.gl-rail a[data-place="${id}"]`);
    await until(() => pg.evaluate(id => document.querySelector(`.gl-rail a[data-place="${id}"]`).getAttribute("aria-current") === "page", id), "the " + id + " place");
    for (const view of await pg.$$eval(".gl-tabs:not([hidden]) a[href^='#']", as => as.map(a => a.getAttribute("href").slice(1)))) {
      await pg.click(`.gl-tabs a[href="#${view}"]`);
      await pg.waitForFunction(v => { const el = document.getElementById("view-" + v); return el && !el.hidden; }, view, { timeout: 5000 });
    }
  }
  // The Subjects panel lists every subject and opens one
  await pg.click('.gl-rail [data-place="subjects"]');
  await until(() => pg.evaluate(() => !document.getElementById("gl-subjects").hidden), "the Subjects panel");
  const subs = await pg.$$eval("#gl-subjects a[href^='#']", as => as.map(a => a.getAttribute("href").slice(1)));
  const first = subs.find(h => h !== "guide" && h !== "games") || subs[0];
  if (subs.length < 5) throw new Error("The Subjects panel lists only " + subs.length + " links");
  await pg.click(`#gl-subjects a[href="#${first}"]`);
  await pg.waitForFunction(v => !document.getElementById("view-" + v).hidden && document.getElementById("gl-subjects").hidden, first, { timeout: 5000 });
  // The subject's page: the title alone on every tab, and Focus next opens a subtopic
  const head = await pg.evaluate(v => { const h = document.querySelector(`#view-${v} .o-shead`); const vis = el => !!(el && el.offsetParent); return { title: vis(h && h.querySelector(".page-title")), extra: [".eyebrow", ".o-sactions"].some(q => vis(h && h.querySelector(q))) }; }, first);
  if (!head.title || head.extra) throw new Error("The subject heading should show the title alone");
  // Nothing sits in the top right but a running timer
  if (await pg.evaluate(() => [...document.querySelectorAll(".topbar > .dock > :not(#ft-pill)")].some(e => e.offsetParent))) throw new Error("The top-right capsule still shows");
  // The tools rail on the right (a round button that opens it on a phone) switches the subject's tools; no tabs along the top
  if (await pg.evaluate(v => !!document.querySelector(`#view-${v} .s-main > .seg`)?.offsetParent, first)) throw new Error("The subject's top tabs still show");
  for (const tool of ["practice", "topics"]) {
    if (await pg.isVisible(".gl-tfab")) await pg.click(".gl-tfab");
    await pg.click(`.gl-trail [data-tool="${tool}"]`);
    await until(() => pg.evaluate(([v, t]) => document.querySelector(`#view-${v} .seg [data-seg="${t}"]`).getAttribute("aria-selected") === "true" && document.querySelector(`.gl-trail [data-tool="${t}"]`).hasAttribute("aria-current"), [first, tool]), "the " + tool + " tool");
  }
  if (await pg.$(`#view-${first} .gl-sfocus:not([hidden]) button`)) {
    await pg.click(`#view-${first} .gl-sfocus button`);
    await until(() => pg.evaluate(v => { const d = document.querySelector(`#view-${v} .s-detail`); return d && !d.hidden && d.textContent.trim().length > 0; }, first), "Focus next to open a subtopic");
    // With a subtopic open, the right-hand rail holds its tools: Notes, Flashcards, Quiz and the rest
    await until(() => pg.evaluate(() => document.querySelector(".gl-trail [data-sd]")?.getAttribute("aria-label") === "Notes"), "the subtopic's tools on the rail");
    const sw = await pg.$$eval(".gl-trail [data-sd]", bs => bs.map(b => b.getAttribute("aria-label")));
    if (sw.length < 3 || !sw.includes("Flashcards")) throw new Error("The subtopic tools show: " + sw.join(", "));
  }
  // A game (Krillion) plays clear of the sidebar: beside it on a computer, above it on a phone
  await pg.evaluate(() => { location.hash = "#games/krillion"; });
  await pg.waitForFunction(() => { const st = document.querySelector(".gm-stage"); return st && !st.hidden; }, null, { timeout: 10000 });
  const clash = await pg.evaluate(() => { const a = document.querySelector(".gm-stage").getBoundingClientRect(), b = document.querySelector(".gl-rail").getBoundingClientRect(); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; });
  if (clash) throw new Error("The game sits under the sidebar");
  await pg.evaluate(() => { location.hash = "#games"; });
  await pg.waitForFunction(() => document.querySelector(".gm-stage").hidden, null, { timeout: 5000 });
  // Search is a round button above the rail on a computer
  if ((pg.viewportSize() || {}).width >= 900) {
    await pg.click(".gl-search");
    await until(() => pg.evaluate(() => document.activeElement && document.activeElement.matches("input")), "the search box");
    await pg.keyboard.press("Escape");
  }
}
await check("Glass: the rail, group tabs, Home pages, Subjects panel and every place open, and Settings → Sidebar changes the rail", async () => {
  const { ctx, pg } = await glassContext({ viewport: { width: 1280, height: 900 } });
  await glassTour(pg);
  // No element id is used twice (Glass adds its own)
  const dup = await pg.evaluate(() => { const seen = new Set(), d = []; document.querySelectorAll("[id]").forEach(e => { if (seen.has(e.id)) d.push(e.id); seen.add(e.id); }); return d; });
  if (dup.length) throw new Error("Duplicate ids: " + dup.join(", "));
  await pg.evaluate(() => { location.hash = "#settings"; });
  await pg.waitForSelector("#pp-sec-rail", { timeout: 5000 });
  if (await pg.$('[data-pref="ui"]')) throw new Error("Settings still offers the old Look choice");
  // Settings → Sidebar: take Social off, move Plan down, add the Guide, then put it back
  await pg.click('#pp-sec-rail [data-rc="social"] .gl-rc-sw');
  await pg.click('#pp-sec-rail [data-rc="plan"] [data-rc-move="1"]');
  await pg.click('#pp-sec-rail [data-rc="guide"] .gl-rc-sw');
  const railNow = await pg.$$eval(".gl-rail > [data-place]:not([hidden])", as => as.map(a => a.dataset.place).join(","));
  if (railNow !== "home,subjects,plan,exams,progress,guide") throw new Error("The sidebar after changes: " + railNow);
  // No limit: everything can go on
  for (let b; (b = await pg.$('#pp-sec-rail .gl-rc-sw[aria-checked="false"]'));) await b.click();
  const railAll = await pg.$$eval(".gl-rail > [data-place]:not([hidden])", as => as.length);
  if (railAll !== await pg.$$eval(".gl-rail > [data-place]", as => as.length)) throw new Error("Not everything could go on the sidebar: " + railAll);
  await pg.click("#pp-sec-rail [data-rc-reset]");
  const railBack = await pg.$$eval(".gl-rail > [data-place]:not([hidden])", as => as.map(a => a.dataset.place).join(","));
  if (railBack !== "home,plan,subjects,exams,progress,social") throw new Error("The sidebar after reset: " + railBack);
  await ctx.close();
});
await check("someone who had chosen the old Original look gets Glass, and the old settings are tidied away", async () => {
  const { ctx, pg } = await glassContext({ viewport: { width: 1280, height: 900 } }, { ui: "original", dockshow: "tap", docknames: "below", dockv: 2, size: "l" });
  await pg.waitForSelector(".gl-rail", { timeout: 10000 });
  const st = await pg.evaluate(() => ({ ui: document.documentElement.dataset.ui, saved: JSON.parse(localStorage.getItem("orbit-prefs") || "{}") }));
  if (st.ui !== "glass") throw new Error("The page opened as " + st.ui);
  if (["ui", "dockshow", "docknames", "dockv"].some(k => k in st.saved)) throw new Error("Old settings are still saved: " + JSON.stringify(st.saved));
  if (st.saved.size !== "l") throw new Error("Other settings were lost: " + JSON.stringify(st.saved));
  await ctx.close();
});
await check("Glass on a phone: the bottom bar, Home pages and every place open", async () => {
  const { ctx, pg } = await glassContext({ ...devices["iPhone 13"] });
  await glassTour(pg);
  await ctx.close();
});

await browser.close();
server.close();
console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);
