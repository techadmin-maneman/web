#!/usr/bin/env node
// Lessons registry: every reviewer FAIL becomes a lesson; each lesson is pushed down the ladder
// test > lint > visual check > scoped manual item. `select` gives reviewers only the lessons a diff can trip.
//   node lessons.mjs select [--base <ref>] [--json]     scoped checklist for HEAD vs base (default: merge-base with origin's default)
//   node lessons.mjs add --scope global|repo --class C --triggers a,b --check test|lint|visual|manual --text "..." --source "..." [--ref path] [--why "..."] [--replaces ID]
//   node lessons.mjs automate <ID> --ref <test, rule or snapshot path>
//   node lessons.mjs prune [--days 90] [--apply]
//   node lessons.mjs stats
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { statSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";

const HOME = join(homedir(), ".claude", "lessons");
const GLOBAL = process.env.LESSONS_GLOBAL || join(HOME, "global.json"), STATS = join(HOME, "stats.json"), LOG = join(HOME, "select-log.jsonl");
const args = process.argv.slice(2), cmd = args[0];
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true); };
const sh = (a, cwd) => { const r = spawnSync("git", a, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, windowsHide: true }); return r.status === 0 ? r.stdout : null; };
const readJ = (p, d) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return d; } };
const writeJ = (p, o) => writeFileSync(p, JSON.stringify(o, null, 1) + "\n");
const today = new Date().toISOString().slice(0, 10);
const cwd = process.cwd();
const top = (sh(["rev-parse", "--show-toplevel"], cwd) || "").trim();
const HEADREF = (opt("head") && opt("head") !== true) ? opt("head") : "HEAD";
const REPO = top ? join(top, ".claude", "lessons.json") : null;

function load() {
  const regs = [{ scope: "global", path: GLOBAL, ...readJ(GLOBAL, { bundles: {}, lessons: [] }) }];
  if (REPO && existsSync(REPO)) regs.push({ scope: "repo", path: REPO, ...readJ(REPO, { bundles: {}, lessons: [] }) });
  const bundles = Object.assign({}, ...regs.map((r) => r.bundles || {}));
  return { regs, bundles };
}
const isManual = (l) => l.check !== "automated";
const save = (r) => { const { scope, path, ...rest } = r; writeJ(path, rest); };

function globRe(g) {
  let s = "", i = 0;
  while (i < g.length) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") { const sl = g[i + 2] === "/"; s += sl ? "(?:.*/)?" : ".*"; i += sl ? 3 : 2; continue; }
    if (c === "*") s += "[^/]*";
    else if (c === "?") s += "[^/]";
    else if (c === "{") { const j = g.indexOf("}", i); s += "(?:" + g.slice(i + 1, j).split(",").map((x) => x.replace(/[.+^$()|[\]\\]/g, "\\$&")).join("|") + ")"; i = j; }
    else s += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
    i++;
  }
  return new RegExp("^" + s + "$", "i");
}

function baseRef() {
  const b = opt("base");
  if (b && b !== true) return b;
  for (const r of ["origin/HEAD", "origin/main", "origin/master"]) { const mb = sh(["merge-base", "HEAD", r], top); if (mb) return mb.trim(); }
  return null;
}

function diffOf(base) {
  const ns = sh(["diff", "--name-status", "-M", base, HEADREF], top) || "";
  const files = [], renames = [];
  for (const line of ns.split(/\r?\n/).filter(Boolean)) {
    const p = line.split("\t");
    if (p[0].startsWith("R")) { renames.push({ from: p[1], to: p[2] }); files.push({ path: p[2], status: "R" }); }
    else files.push({ path: p[1], status: p[0][0] });
  }
  const raw = sh(["diff", "-U0", "--no-color", "-M", base, HEADREF], top) || "";
  const byFile = {}; let cur = null;
  for (const l of raw.split(/\r?\n/)) {
    if (l.startsWith("+++ ")) { cur = l.slice(4).replace(/^b\//, ""); byFile[cur] = byFile[cur] || []; continue; }
    if (cur && l.startsWith("+")) byFile[cur].push(l);
  }
  for (const f of files) f.added = (byFile[f.path] || []).join("\n");
  const added = files.map((f) => f.added).join("\n");
  return { files, renames, added };
}

function bundleHits(bundles, d) {
  const hit = {};
  for (const [name, b] of Object.entries(bundles)) {
    let ok = false;
    if (b.paths) { const res = b.paths.map(globRe); ok = d.files.some((f) => res.some((r) => r.test(f.path))); }
    if (!ok && b.status) ok = d.files.some((f) => b.status.includes(f.status));
    if (!ok && b.diff) ok = b.diff.some((re) => new RegExp(re, "im").test(d.added));
    if (ok) hit[name] = true;
  }
  return hit;
}

// Lessons the ladder already turned into computation: run them and print what they find.
function computed(d) {
  const out = [];
  const testSpec = ["*.test.*", "*.spec.*", "e2e/**", "test/**", "tests/**"];
  const importers = new Map();
  for (const f of d.files) {
    if (f.status === "D" || /\.(test|spec)\./.test(f.path) || !/\.(ts|tsx|js|jsx|mjs)$/.test(f.path)) continue;
    const stem = f.path.replace(/^.*\//, "").replace(/\.[^.]+$/, "");
    if (stem === "index" || stem.length < 3) continue;
    const g = sh(["grep", "-l", "-E", `from ['"][^'"]*/${stem}(\\.[a-z]+)?['"]`, "--", ...testSpec], top);
    if (g) for (const t of g.split(/\r?\n/).filter(Boolean)) importers.set(t, f.path);
  }
  if (importers.size) out.push({ id: "G039", title: "Tests that import a changed file (run each by name)", items: [...importers].slice(0, 60).map(([t, f]) => `${t}  (imports ${f})`) });
  const refs = [];
  for (const r of d.renames) {
    const g = sh(["grep", "-l", "-F", r.from, "--", "."], top);
    if (g) for (const t of g.split(/\r?\n/).filter(Boolean)) refs.push(`${t} still names ${r.from} (moved to ${r.to})`);
  }
  if (d.renames.length) out.push({ id: "G040", title: "Moved files still named by path as text", items: refs.length ? refs.slice(0, 60) : ["none found"] });
  // G063 + G066: evidence files (--evidence a,b or a folder): identical bytes under two names, and any made before the
  // last commit, which shows code that is no longer there.
  const ev = opt("evidence");
  if (ev && ev !== true) {
    const paths = [];
    for (const p of String(ev).split(",")) { try { const s = statSync(p); if (s.isDirectory()) { for (const n of readdirSync(p)) if (/\.(png|jpe?g|webp)$/i.test(n)) paths.push(join(p, n)); } else paths.push(p); } catch { out.push({ id: "G066", title: "Evidence path not found", items: [p] }); } }
    const headT = Number((sh(["log", "-1", "--format=%ct", HEADREF], top) || "0").trim()) * 1000;
    const byHash = new Map(), stale = [];
    for (const p of paths) { const h = createHash("sha256").update(readFileSync(p)).digest("hex"); (byHash.get(h) || byHash.set(h, []).get(h)).push(p); if (statSync(p).mtimeMs < headT) stale.push(p); }
    const dups = [...byHash.values()].filter((v) => v.length > 1).map((v) => v.join("  ==  "));
    out.push({ id: "G063", title: `Evidence: identical pictures under different names (${paths.length} checked)`, items: dups.length ? dups : ["none"] });
    out.push({ id: "G066", title: "Evidence older than the last commit (re-take each)", items: stale.length ? stale.slice(0, 60) : ["none"] });
  }
  return out;
}

// G073: a fix's tests must fail with the fix taken out. In a throwaway worktree at HEAD, every changed file that is not
// a test goes back to the base; the given test command must then fail.
function prove() {
  if (!top) { console.error("not in a git repository"); process.exit(2); }
  const base = baseRef(); if (!base) { console.error("no base: pass --base <ref>"); process.exit(2); }
  const TESTF = /(^|\/)(e2e|tests?)\/|\.(test|spec)\./i;
  const d = diffOf(base), src = d.files.filter((f) => !TESTF.test(f.path)), tests = d.files.filter((f) => TESTF.test(f.path) && f.status !== "D").map((f) => f.path);
  let run = opt("run");
  if (!run || run === true) {
    const vt = tests.filter((p) => p.startsWith("test/"));
    if (!vt.length) { console.error("no changed test under test/: pass --run \"<command that runs the fix's tests>\""); process.exit(2); }
    run = `npx vitest run ${vt.map((p) => `"${p}"`).join(" ")}`;
  }
  if (!src.length) { console.log("nothing but tests changed: nothing to take out"); return; }
  const wt = join(tmpdir(), `lessons-prove-${Date.now()}`);
  if (sh(["worktree", "add", "--detach", wt, HEADREF], top) === null) { console.error("could not make a worktree"); process.exit(2); }
  try {
    for (const f of src) {
      const from = d.renames.find((r) => r.to === f.path)?.from || f.path;
      if (f.status === "A" || (f.status === "R" && !sh(["cat-file", "-e", `${base}:${from}`], top))) rmSync(join(wt, f.path), { force: true });
      else sh(["checkout", base, "--", from], wt);
      if (f.status === "R" && from !== f.path) rmSync(join(wt, f.path), { force: true });
    }
    for (const nm of ["node_modules"]) { const s = join(top, nm); if (existsSync(s) && !existsSync(join(wt, nm))) symlinkSync(s, join(wt, nm), "junction"); }
    const r = spawnSync(run, { cwd: wt, shell: true, encoding: "utf8", timeout: Number(opt("timeout", 900)) * 1000, windowsHide: true });
    const tail = `${r.stdout || ""}${r.stderr || ""}`.split(/\r?\n/).filter(Boolean).slice(-12).join("\n");
    if (r.status !== 0 && /Cannot find module|ERR_MODULE_NOT_FOUND|SyntaxError|Failed to load|failed to resolve import|ENOENT/i.test(tail)) { console.log(`INCONCLUSIVE [G073]: the tests could not run with the fix taken out (a setup error, not a failed check). Prove it by hand.\n${tail}`); process.exitCode = 1; }
    else if (r.status === 0) { console.log(`FAIL [G073]: \`${run}\` passes with the fix taken out (${src.length} source files reverted), so it does not prove the fix.\n${tail}`); process.exitCode = 1; }
    else console.log(`PASS [G073]: \`${run}\` fails with the fix taken out (${src.length} source files reverted), as it should.\n${tail}`);
  } finally {
    // The junction must go before the worktree does, or removing the worktree could walk into the real node_modules.
    const link = join(wt, "node_modules");
    try { if (existsSync(link)) spawnSync("cmd", ["/c", "rmdir", link], { windowsHide: true }); } catch {}
    if (existsSync(link)) console.error(`left ${wt} in place: its node_modules link could not be removed safely`);
    else sh(["worktree", "remove", "--force", wt], top);
  }
}

function select() {
  if (!top) { console.error("not in a git repository"); process.exit(2); }
  const base = baseRef();
  if (!base) { console.error("no base: pass --base <ref>"); process.exit(2); }
  const { regs, bundles } = load();
  const d = diffOf(base), hit = bundleHits(bundles, d);
  const picked = [];
  // Per file: a lesson applies where one changed file both trips its trigger and matches its `when`.
  const res = {}; for (const [n, b] of Object.entries(bundles)) res[n] = { paths: (b.paths || []).map(globRe), diff: (b.diff || []).map((x) => new RegExp(x, "im")), status: b.status || [] };
  const TESTF = /(^|\/)(e2e|tests?)\/|\.(test|spec)\./i;
  const fileHits = (f, n) => { const b = res[n]; if (!b) return false; if (TESTF.test(f.path) && !["tests", "mocks", "always"].includes(n)) return false; return b.paths.some((r) => r.test(f.path)) || b.status.includes(f.status) || b.diff.some((r) => r.test(f.added)); };
  for (const r of regs) for (const l of r.lessons) {
    if (!isManual(l)) continue;
    const w = l.when ? new RegExp(l.when, "im") : null;
    const where = d.files.filter((f) => l.triggers.some((t) => fileHits(f, t)) && (!w || w.test(f.added) || w.test(f.path)));
    if (where.length) picked.push({ ...l, files: where.map((f) => f.path) });
  }
  const comp = computed(d);
  mkdirSync(HOME, { recursive: true });
  const stats = readJ(STATS, {});
  for (const l of picked) { const s = stats[l.id] || { hits: 0 }; s.hits++; s.lastHit = today; stats[l.id] = s; }
  writeJ(STATS, stats);
  const total = regs.reduce((n, r) => n + r.lessons.length, 0);
  appendFileSync(LOG, JSON.stringify({ date: today, repo: top, head: (sh(["rev-parse", "HEAD"], top) || "").trim(), files: d.files.length, bundles: Object.keys(hit), manual: picked.length, total }) + "\n");
  if (opt("json")) { console.log(JSON.stringify({ base, bundles: Object.keys(hit), lessons: picked, computed: comp }, null, 1)); return; }
  const byClass = {};
  const evid = picked.filter((l) => l.class === "evidence");
  for (const l of picked.filter((x) => x.class !== "evidence")) (byClass[l.class] ||= []).push(l);
  const lp = existsSync(join(HOME, "last-prune")) ? readFileSync(join(HOME, "last-prune"), "utf8").trim() : "never";
  const overdue = lp === "never" || (Date.now() - Date.parse(lp)) / 864e5 > 30;
  const lines = [...(overdue ? [`> Lessons last pruned: ${lp}. Run \`node ~/.claude/lessons/lessons.mjs prune\` and automate its "automate next" items before this review.`, ""] : []), `# Lessons this diff can trip (${picked.length} of ${total}; ${d.files.length} files vs ${base.slice(0, 10)})`, `Triggered: ${Object.keys(hit).join(", ") || "none"}`, "",
    "Put each item in the review brief with its evidence (a test, a measurement or a screenshot), or one line on why the change cannot reach it. Reviewers FAIL a brief that skips one.", ""];
  for (const [c, ls] of Object.entries(byClass).sort()) { lines.push(`## ${c}`); for (const l of ls) lines.push(`- [${l.id}] ${l.text}${l.partly ? `  [partly held by ${l.partly}]` : ""}  (in ${l.files.slice(0, 3).join(", ")}${l.files.length > 3 ? ` +${l.files.length - 3}` : ""})`); lines.push(""); }
  if (evid.length) { lines.push("## evidence rules (apply to every screenshot and measurement in this review)"); for (const l of evid) lines.push(`- [${l.id}] ${l.text}`); lines.push(""); }
  for (const c of comp) { lines.push(`## computed: ${c.title} [${c.id}]`); for (const i of c.items) lines.push(`- ${i}`); lines.push(""); }
  console.log(lines.join("\n"));
}

function add() {
  const scope = opt("scope"), check = opt("check"), text = opt("text"), cls = opt("class"), trig = opt("triggers"), source = opt("source"), ref = opt("ref"), why = opt("why"), rep = opt("replaces");
  if (!["global", "repo"].includes(scope) || !text || !cls || !trig || !source || !["test", "lint", "visual", "manual"].includes(check)) {
    console.error('usage: add --scope global|repo --class C --triggers a,b --check test|lint|visual|manual --text "..." --source "FAIL or PR" [--ref path] [--why "..."] [--replaces ID]'); process.exit(2);
  }
  const path = scope === "global" ? GLOBAL : REPO;
  if (!path) { console.error("repo scope needs a git repository"); process.exit(2); }
  const reg = readJ(path, { version: 1, cap_manual: 40, bundles: {}, lessons: [] });
  const { bundles } = load();
  const unknown = String(trig).split(",").filter((t) => !bundles[t] && !(reg.bundles || {})[t]);
  if (unknown.length) { console.error(`unknown trigger bundle(s): ${unknown.join(", ")}. Add them to "bundles" in ${path} first.`); process.exit(2); }
  // The ladder: an automatable lesson lands with its check (--ref) and never joins the manual list.
  if (check !== "manual" && (!ref || ref === true)) { console.error(`--check ${check} needs --ref <the ${check} written in this PR>. If none can be written, use --check manual --why "...".`); process.exit(2); }
  if (check === "manual") {
    if (!why || why === true) { console.error("--check manual needs --why: say why no test, lint rule or visual check can catch it."); process.exit(2); }
    const manual = reg.lessons.filter(isManual).length, cap = reg.cap_manual || 40;
    if (manual >= cap && (!rep || rep === true)) { console.error(`manual list is at or over its cap (${manual}/${cap}). Automate one first (automate ID --ref ...) or merge this into one (--replaces ID).`); process.exit(2); }
  }
  const prefix = scope === "global" ? "G" : "M";
  const n = Math.max(0, ...reg.lessons.map((l) => Number(l.id.slice(1)) || 0)) + 1;
  const e = { id: `${prefix}${String(n).padStart(3, "0")}`, class: cls, triggers: String(trig).split(","), check: check === "manual" ? "manual" : "automated", text, source, added: today };
  if (check !== "manual") { e.ref = ref; e.automate = check; } else e.why = why;
  if (rep && rep !== true) { const i = reg.lessons.findIndex((l) => l.id === rep); if (i < 0) { console.error(`no ${rep}`); process.exit(2); } e.merged = [rep, ...(reg.lessons[i].merged || [])]; reg.lessons.splice(i, 1); }
  reg.lessons.push(e); writeJ(path, reg);
  console.log(`added ${e.id} (${e.check}) to ${path}`);
}

function automate() {
  const id = args[1], ref = opt("ref");
  if (!id || !ref || ref === true) { console.error("usage: automate <ID> --ref <path of the test, lint rule or snapshot>"); process.exit(2); }
  for (const r of load().regs) { const l = r.lessons.find((x) => x.id === id); if (l) { l.automate = l.automate || "test"; l.check = "automated"; l.ref = ref; l.automated = today; save(r); console.log(`${id} automated: ${ref}`); return; } }
  console.error(`no ${id}`); process.exit(2);
}

function prune() {
  const days = Number(opt("days", 90)), apply = !!opt("apply");
  writeFileSync(join(HOME, "last-prune"), today);
  const stats = readJ(STATS, {}), cut = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  for (const r of load().regs) {
    const stale = r.lessons.filter((l) => isManual(l) && l.added < cut && (!stats[l.id] || stats[l.id].lastHit < cut));
    const groups = {}; for (const l of r.lessons.filter(isManual)) (groups[l.class + "|" + [...l.triggers].sort().join(",")] ||= []).push(l.id);
    const manual = r.lessons.filter(isManual).length, cap = r.cap_manual || 40;
    console.log(`\n${r.scope} (${r.path}): ${r.lessons.length} lessons, ${manual} manual (cap ${cap})${manual > cap ? "  OVER CAP: no new manual lessons until it is under" : ""}`);
    console.log(`  not triggered in ${days} days: ${stale.map((l) => l.id).join(", ") || "none"}`);
    for (const [k, v] of Object.entries(groups)) if (v.length > 2) console.log(`  merge candidates (${k}): ${v.join(", ")}`);
    const next = r.lessons.filter((l) => isManual(l) && l.automate).sort((a, b) => ((stats[b.id] || {}).hits || 0) - ((stats[a.id] || {}).hits || 0)).slice(0, 5);
    if (next.length) console.log(`  automate next (most triggered): ${next.map((l) => `${l.id}->${l.automate}`).join(", ")}`);
    if (apply && stale.length) {
      const arch = r.path.replace(/\.json$/, ".archive.json"), a = readJ(arch, { lessons: [] });
      a.lessons.push(...stale.map((l) => ({ ...l, archived: today }))); writeJ(arch, a);
      r.lessons = r.lessons.filter((l) => !stale.includes(l)); save(r);
      console.log(`  archived ${stale.length} to ${arch}`);
    }
  }
}

function stats() {
  const log = existsSync(LOG) ? readFileSync(LOG, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : [];
  for (const r of load().regs) {
    const by = {};
    for (const l of r.lessons) { const k = isManual(l) ? `manual (target ${l.automate || "none"})` : "automated"; by[k] = (by[k] || 0) + 1; }
    const auto = r.lessons.length - r.lessons.filter(isManual).length;
    console.log(`${r.scope}: ${r.lessons.length} lessons, ${Math.round(100 * auto / Math.max(1, r.lessons.length))}% automated, cap ${r.cap_manual || 40} manual`, JSON.stringify(by));
  }
  const recent = log.slice(-20);
  if (recent.length) console.log(`last ${recent.length} selects: ${(recent.reduce((s, x) => s + x.manual, 0) / recent.length).toFixed(1)} manual items on average, of ${recent.at(-1).total}`);
}

({ select, add, automate, prune, stats, prove }[cmd] || (() => { console.error("commands: select | add | automate | prune | stats"); process.exit(2); }))();
