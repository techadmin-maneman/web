// The planner's background workers (docs/planner/README.md, "One command"): starts `/pr` in a worktree as a headless
// Claude Code run, starts it again in a fresh session when it hands over, and says what needs a person. `/master`
// runs it; nothing here touches the code, git or GitHub.
//
//   node scripts/dev/planner-workers.ts launch ../web-pr-<n> [--max 2]
//   node scripts/dev/planner-workers.ts wait [--minutes 9]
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
import {
  decide,
  plannerWorktrees,
  readStatus,
  reportKey,
  withStatus,
  type WorkerAction,
} from "../lib/planner-workers.ts";

/** A worker's own record, beside its logs. */
interface Run {
  pid: number;
  /** When the process holding `pid` began, so a pid the system has since given to another process is not taken for it. */
  began: string;
  runs: number;
  reported: string;
  /** Ended by `stop`: nothing is reported or started until it is launched again. */
  stopped: boolean;
}

const MAX_RUNS = 8;
const QUIET_MINUTES = 60;
/** What an unattended run is refused outright, whatever the machine's own settings allow: merging, and production. */
const REFUSED = [
  "gh pr merge *",
  "gh pr ready *",
  "gh workflow run *",
  "npx wrangler deploy *",
  "npx wrangler secret *",
  "npx wrangler * --remote *",
  "wrangler deploy *",
  "wrangler secret *",
  "wrangler * --remote *",
].flatMap((command) => [`Bash(${command})`, `PowerShell(${command})`]);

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
  "--disallowedTools",
  REFUSED.join(","),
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

/** When a process began, as the system words it; empty when it has gone or cannot be read. */
function beganAt(pid: number): string {
  const [command, args] =
    process.platform === "win32"
      ? ["powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${String(pid)}).StartTime.Ticks`]]
      : ["ps", ["-o", "lstart=", "-p", String(pid)]];
  const { stdout } = spawnSync(command, args, { encoding: "utf8", windowsHide: true });
  return (stdout as string | null)?.trim() ?? "";
}

function alive({ pid, began }: Run): boolean {
  // 0 is a launch that failed or a run known to have ended, and signalling 0 reaches this process's own group.
  if (pid === 0) return false;
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const now = beganAt(pid);
  return began === "" || now === "" || now === began;
}

function worktrees(): { dir: string; n: number }[] {
  return plannerWorktrees(execFileSync("git", ["worktree", "list", "--porcelain"], { encoding: "utf8" }));
}

/** The worktrees that hold one of the worker places: a run going, or one that handed over and is about to go again. */
function busy(): string[] {
  return worktrees()
    .filter(({ dir }) => {
      const run = readRun(dir);
      if (run === undefined || run.stopped) return false;
      return alive(run) || (run.runs < MAX_RUNS && statusOf(dir).status === "handover");
    })
    .map(({ dir }) => resolve(dir));
}

function statusOf(dir: string): ReturnType<typeof readStatus> {
  const handoff = join(dir, "HANDOFF.md");
  return existsSync(handoff) ? readStatus(readFileSync(handoff, "utf8")) : { status: "unknown", detail: "" };
}

function writeRun(dir: string, run: Run): void {
  writeFileSync(runFile(dir), `${JSON.stringify(run)}\n`);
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
  const pid = child.pid ?? 0;
  writeRun(dir, { pid, began: pid === 0 ? "" : beganAt(pid), runs, reported: "", stopped: false });
}

/** The Windows half of `start`: Claude Code through the shell, in this folder, writing where this process writes. */
function runInShell(): void {
  const args = WORKER_ARGS.map((arg) => (arg.includes(" ") ? `"${arg}"` : arg)).join(" ");
  spawnSync(`"${CLAUDE}" ${args}`, { shell: true, stdio: "inherit", windowsHide: true });
}

function launch(target: string): void {
  const dir = resolve(target);
  const handoff = join(dir, "HANDOFF.md");
  if (!existsSync(handoff)) throw new Error(`${dir} has no HANDOFF.md: /pr start makes it first`);
  const run = readRun(dir);
  if (run !== undefined && alive(run)) throw new Error(`a worker is already running in ${dir}`);
  if (busy().filter((other) => other !== dir).length >= Number(values.max))
    throw new Error(`${values.max} workers are running already`);
  writeFileSync(handoff, withStatus(readFileSync(handoff, "utf8"), "building"));
  start(dir, (run?.runs ?? 0) + 1);
  console.log(JSON.stringify({ launched: dir }));
}

/** One pass over the workers: relaunches what handed over, and returns what needs a person. */
function sweep(): { dir: string; n: number; action: WorkerAction }[] {
  return worktrees().flatMap(({ dir, n }) => {
    const run = readRun(dir);
    const handoff = join(dir, "HANDOFF.md");
    if (run === undefined || run.stopped || !existsSync(handoff)) return [];
    const text = readFileSync(handoff, "utf8");
    const { status, detail } = readStatus(text);
    const going = alive(run);
    const moved = statSync(handoff).mtimeMs;
    const action = decide({
      alive: going,
      status,
      detail,
      runs: run.runs,
      maxRuns: MAX_RUNS,
      minutesSinceHandoff: Math.floor((Date.now() - moved) / 60_000),
      quietMinutes: QUIET_MINUTES,
    });
    if (action.kind === "none") return [];
    if (action.kind === "relaunch") {
      writeFileSync(handoff, withStatus(text, "building"));
      start(dir, run.runs + 1);
      return [];
    }
    const key = reportKey(action, moved);
    if (run.reported === key) return [];
    // An ended run's pid is forgotten: the system gives it to another process, which `stop` must not end.
    writeRun(dir, { ...run, pid: going ? run.pid : 0, reported: key });
    return [{ dir, n, action }];
  });
}

async function wait(): Promise<void> {
  const until = Date.now() + Number(values.minutes) * 60_000;
  for (;;) {
    const events = sweep();
    if (events.length > 0 || Date.now() >= until) {
      console.log(JSON.stringify({ events, running: busy().length }));
      return;
    }
    await new Promise((done) => setTimeout(done, Number(process.env.PLANNER_POLL_MS ?? 20_000)));
  }
}

function status(): void {
  for (const { dir, n } of worktrees()) {
    const run = readRun(dir);
    const { status: word, detail } = statusOf(dir);
    let state = "never started";
    if (run?.stopped) state = "stopped";
    else if (run !== undefined) state = alive(run) ? "running" : "ended";
    console.log(`PR ${String(n)}: ${state}, run ${String(run?.runs ?? 0)}, Status ${word} ${detail}`.trim());
  }
}

function stop(target: string): void {
  const dir = resolve(target);
  const run = readRun(dir);
  if (run !== undefined && alive(run)) {
    // On Windows the pid is not Claude Code's own, and ending it alone would leave Claude Code working in the folder.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(run.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(run.pid);
    writeRun(dir, { ...run, pid: 0, stopped: true });
  }
  console.log(JSON.stringify({ stopped: dir }));
}

const [command, target] = positionals;
if (command === "launch" && target !== undefined) launch(target);
else if (command === "wait") await wait();
else if (command === "status") status();
else if (command === "stop" && target !== undefined) stop(target);
else if (command === "run-in-shell") runInShell();
else throw new Error("usage: planner-workers.ts launch <worktree> | wait | status | stop <worktree>");
