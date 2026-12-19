// The planner's background workers (docs/planner/README.md, "One command"): starts `/pr` in a worktree as a headless
// Claude Code run, starts it again in a fresh session when it hands over, and says what needs a person. `/master`
// runs it; nothing here touches the code, git or GitHub.
//
//   node scripts/dev/planner-workers.ts launch ../web-pr-<n> [--max 2]
//   node scripts/dev/planner-workers.ts wait [--minutes 9] [--max 2]
//   node scripts/dev/planner-workers.ts status
//   node scripts/dev/planner-workers.ts stop ../web-pr-<n>
//
// `wait` returns once something needs a person, or after --minutes with nothing to say, printing one JSON line.
// PLANNER_CLAUDE names another command to run in Claude Code's place, and PLANNER_POLL_MS how often `wait` looks (the
// tests use a stand-in and a short look).

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { decide, plannerWorktrees, readStatus, withStatus, type WorkerAction } from "../lib/planner-workers.ts";

/** A worker's own record, beside its logs. */
interface Run {
  pid: number;
  runs: number;
  reported: string;
}

const MAX_RUNS = 8;
const QUIET_MINUTES = 60;
/** Opus 5.5 at its standard context, so a worker hands over well before a 1M window would let it grow. */
const WORKER_ARGS = [
  "-p",
  "/pr",
  "--model",
  "claude-opus-5-5",
  "--permission-mode",
  "auto",
  "--permission-prompts",
  "none",
  "--output-format",
  "text",
];

const CLAUDE = process.env.PLANNER_CLAUDE ?? "claude";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { max: { type: "string", default: "2" }, minutes: { type: "string", default: "9" } },
});

const runFile = (dir: string) => join(dir, ".handoff-logs", "worker.json");

function readRun(dir: string): Run | undefined {
  return existsSync(runFile(dir)) ? (JSON.parse(readFileSync(runFile(dir), "utf8")) as Run) : undefined;
}

function alive(pid: number): boolean {
  // 0 is a launch that failed or a run already reported ended, and signalling 0 reaches this process's own group.
  if (pid === 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function worktrees(): { dir: string; n: number }[] {
  return plannerWorktrees(execFileSync("git", ["worktree", "list", "--porcelain"], { encoding: "utf8" }));
}

function running(): number {
  return worktrees().filter(({ dir }) => {
    const run = readRun(dir);
    return run !== undefined && alive(run.pid);
  }).length;
}

function start(dir: string, runs: number): void {
  const logs = join(dir, ".handoff-logs");
  mkdirSync(logs, { recursive: true });
  const out = openSync(join(logs, `worker-${String(runs)}.log`), "a");
  // npm installs claude as a .cmd, which only a shell can run, and a shell started detached loses its child's output:
  // on Windows this script runs again in between, detached, and gives the shell a hidden console.
  const [command, args] =
    process.platform === "win32" ? [process.execPath, [import.meta.filename, "run-in-shell"]] : [CLAUDE, WORKER_ARGS];
  const child = spawn(command, args, {
    cwd: dir,
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env, PLANNER_HEADLESS: "1" },
    windowsHide: true,
  });
  child.unref();
  writeFileSync(runFile(dir), `${JSON.stringify({ pid: child.pid ?? 0, runs, reported: "" } satisfies Run)}\n`);
}

/** The Windows half of `start`: Claude Code through the shell, in this folder, writing where this process writes. */
function runInShell(): void {
  spawnSync(`"${CLAUDE}" ${WORKER_ARGS.join(" ")}`, { shell: true, stdio: "inherit", windowsHide: true });
}

function launch(target: string): void {
  const dir = resolve(target);
  const handoff = join(dir, "HANDOFF.md");
  if (!existsSync(handoff)) throw new Error(`${dir} has no HANDOFF.md: /pr start makes it first`);
  const run = readRun(dir);
  if (run !== undefined && alive(run.pid)) throw new Error(`a worker is already running in ${dir}`);
  if (running() >= Number(values.max)) throw new Error(`${values.max} workers are running already`);
  writeFileSync(handoff, withStatus(readFileSync(handoff, "utf8"), "building"));
  start(dir, (run?.runs ?? 0) + 1);
  console.log(JSON.stringify({ launched: dir }));
}

/** One pass over the workers: relaunches what handed over, and returns what needs a person. */
function sweep(): { dir: string; n: number; action: WorkerAction }[] {
  return worktrees().flatMap(({ dir, n }) => {
    const run = readRun(dir);
    const handoff = join(dir, "HANDOFF.md");
    if (run === undefined || !existsSync(handoff)) return [];
    const text = readFileSync(handoff, "utf8");
    const { status, detail } = readStatus(text);
    const action = decide({
      alive: alive(run.pid),
      status,
      detail,
      runs: run.runs,
      maxRuns: MAX_RUNS,
      minutesSinceHandoff: Math.floor((Date.now() - statSync(handoff).mtimeMs) / 60_000),
      quietMinutes: QUIET_MINUTES,
    });
    if (action.kind === "none") return [];
    if (action.kind === "relaunch") {
      writeFileSync(handoff, withStatus(text, "building"));
      start(dir, run.runs + 1);
      return [];
    }
    const key = `${action.what}:${action.detail}`;
    if (run.reported === key) return [];
    // An ended run's pid is forgotten: the system gives it to another process, which `stop` must not end.
    const pid = alive(run.pid) ? run.pid : 0;
    writeFileSync(runFile(dir), `${JSON.stringify({ ...run, pid, reported: key } satisfies Run)}\n`);
    return [{ dir, n, action }];
  });
}

async function wait(): Promise<void> {
  const until = Date.now() + Number(values.minutes) * 60_000;
  for (;;) {
    const events = sweep();
    if (events.length > 0 || Date.now() >= until) {
      console.log(JSON.stringify({ events, running: running() }));
      return;
    }
    await new Promise((done) => setTimeout(done, Number(process.env.PLANNER_POLL_MS ?? 20_000)));
  }
}

function status(): void {
  for (const { dir, n } of worktrees()) {
    const run = readRun(dir);
    const handoff = join(dir, "HANDOFF.md");
    const { status: word, detail } = existsSync(handoff)
      ? readStatus(readFileSync(handoff, "utf8"))
      : { status: "unknown", detail: "" };
    let state = "never started";
    if (run !== undefined) state = alive(run.pid) ? "running" : "ended";
    console.log(`PR ${String(n)}: ${state}, run ${String(run?.runs ?? 0)}, Status ${word} ${detail}`.trim());
  }
}

function stop(target: string): void {
  const run = readRun(resolve(target));
  if (run !== undefined && alive(run.pid)) {
    // On Windows the pid is not Claude Code's own, and ending it alone would leave Claude Code working in the folder.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(run.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(run.pid);
  }
  console.log(JSON.stringify({ stopped: resolve(target) }));
}

const [command, target] = positionals;
if (command === "launch" && target !== undefined) launch(target);
else if (command === "wait") await wait();
else if (command === "status") status();
else if (command === "stop" && target !== undefined) stop(target);
else if (command === "run-in-shell") runInShell();
else throw new Error("usage: planner-workers.ts launch <worktree> | wait | status | stop <worktree>");
