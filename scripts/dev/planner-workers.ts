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
  runBudget,
  withStatus,
  type WorkerAction,
} from "../lib/planner-workers.ts";

/** A worker's own record, beside its logs. */
interface Run {
  pid: number;
  /** When the process holding `pid` began, so a pid the system has since given to another process is not taken for it. */
  began: number;
  runs: number;
  reported: string;
  /** Ended by `stop`: nothing is reported or started until it is launched again. */
  stopped: boolean;
  /** The branch's commit when the run began, "" when git could not say; absent in a record from before it was kept. */
  head?: string;
  /** Runs in a row before this one that handed over with nothing committed. */
  idle?: number;
}

/** Runs a worker may take before the master hands it to a person: the budgets grow to 660k from run 31 (`runBudget`). */
const MAX_RUNS = 40;
const QUIET_MINUTES = 60;
/**
 * What an unattended run is refused outright, whatever the machine's own settings allow: merging, pushing to main, the
 * labels a person gives, through the API as well, and production. It catches the usual ways of writing each; `/pr`'s
 * own rules cover the rest.
 */
const REFUSED = [
  "gh pr merge *",
  "gh pr create *--label*",
  "gh pr create * -l*",
  "gh pr edit *--add-label*",
  "gh pr edit *--remove-label*",
  "gh issue edit *label*",
  "gh api *labels*",
  // auto-merge trusts the reviewed label by its presence, and the API can give it, merge or turn auto-merge on.
  "gh api *abel*",
  "gh api *pulls/*/merge*",
  "gh api *mergePullRequest*",
  "gh api graphql *",
  ...["* main", "* main *", "*:main", "*:main *", "*refs/heads/main*"].map((to) => `git push ${to}`),
  // Without the endings that go on past main, which a commit message can hold.
  ...["* main", "*:main", "*refs/heads/main*"].map((to) => `git * push ${to}`),
  "gh workflow run *",
  ...[
    "deploy*",
    "* deploy*",
    "rollback*",
    "versions *",
    "triggers *",
    "pages *",
    "secret *",
    "delete*",
    "* delete*",
    "* restore*",
    "*--remote*",
  ].flatMap((rest) => [`npx wrangler ${rest}`, `wrangler ${rest}`]),
  // A Claude Code started from the shell would load the MCP servers this run is kept from (`WORKER_ARGS`). This
  // catches the usual spelling only: a full path, npx or another shell still gets through.
  "claude *",
].flatMap((command) => [`Bash(${command})`, `PowerShell(${command})`]);

/**
 * Opus 5.5 (a 1M window): a worker hands over when it has added its run's budget (`runBudget`, passed as
 * PLANNER_BUDGET), measured by `~/.claude/scripts/context-used.mjs`. The run loads no MCP server: none from settings
 * (`--strict-mcp-config`), none of claude.ai's connectors (ENABLE_CLAUDEAI_MCP_SERVERS in `start`), and it is
 * refused a cloud task (RemoteTrigger) and `claude` typed in the shell, the usual ways to start a session that
 * would (`REFUSED` says what that does not catch). A worker needs none;
 * each adds to every run's start, and some reach production (Razorpay, Books).
 */
const WORKER_ARGS = [
  "-p",
  "/pr",
  "--model",
  "claude-opus-5-5",
  "--strict-mcp-config",
  "--permission-mode",
  "auto",
  "--permission-prompts",
  "none",
  "--output-format",
  "text",
  "--disallowedTools",
  [...REFUSED, "RemoteTrigger"].join(","),
];

const CLAUDE = process.env.PLANNER_CLAUDE ?? "claude";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { max: { type: "string", default: "2" }, minutes: { type: "string", default: "9" } },
});

const runFile = (dir: string) => join(dir, ".handoff-logs", "worker.json");

/**
 * A hand-over already reported stuck waits for a person: it is never started again by the sweep, nor holds a place,
 * until `launch` gives it a fresh record. Kept in the record, so a later look (a git read that fails, a commit made
 * while someone looks into it) cannot undo it.
 */
const heldStuck = (run: Run, status: string) => status === "handover" && run.reported.startsWith("stuck:");

function readRun(dir: string): Run | undefined {
  return existsSync(runFile(dir)) ? (JSON.parse(readFileSync(runFile(dir), "utf8")) as Run) : undefined;
}

/** When a process began, in milliseconds; 0 when it has gone or cannot be read. */
function beganAt(pid: number): number {
  if (pid === 0) return 0;
  if (process.platform === "win32") {
    const read = `([DateTimeOffset](Get-Process -Id ${String(pid)}).StartTime).ToUnixTimeMilliseconds()`;
    const { stdout } = spawnSync("powershell", ["-NoProfile", "-Command", read], {
      encoding: "utf8",
      windowsHide: true,
    });
    return Number(stdout) || 0;
  }
  const { stdout } = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], {
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  return Date.parse(`${(stdout as string | null)?.trim() ?? ""} UTC`) || 0;
}

function exists(pid: number): boolean {
  // 0 is a launch that failed or a run known to have ended, and signalling 0 reaches this process's own group.
  if (pid === 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the process holding the run's pid is the run: "unsure" when either start time could not be read. `ps` words
 * the time to the second, and moves it by one when the clock is corrected.
 */
function holds({ pid, began }: Run): "yes" | "no" | "unsure" {
  if (!exists(pid)) return "no";
  const now = beganAt(pid);
  if (began === 0 || now === 0) return "unsure";
  return Math.abs(now - began) <= 2000 ? "yes" : "no";
}

/** An unsure run counts as going, so a failed read never starts a second worker beside it. */
const alive = (run: Run): boolean => holds(run) !== "no";

function worktrees(): { dir: string; n: number }[] {
  return plannerWorktrees(execFileSync("git", ["worktree", "list", "--porcelain"], { encoding: "utf8" }));
}

/**
 * The worktrees that hold one of the worker places: a run going, or one that handed over and is about to go again.
 * A run that has just ended on its second idle hand-over holds its place until the next `wait` reports it stuck.
 */
function busy(): string[] {
  return worktrees()
    .filter(({ dir }) => {
      const run = readRun(dir);
      if (run === undefined) return false;
      if (alive(run)) return true;
      const { status } = statusOf(dir);
      return !run.stopped && run.runs < MAX_RUNS && status === "handover" && !heldStuck(run, status);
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

/** The worktree's commit, or "" when git cannot say (Windows refuses a process now and then). */
function headOf(dir: string): string {
  const { stdout, status } = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8", windowsHide: true });
  return status === 0 ? stdout.trim() : "";
}

function start(dir: string, runs: number, idle = 0): void {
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
    // A run that ends its turn to wait for its reviewers is closed on them past this ceiling: half an hour outlasts one.
    env: {
      ...process.env,
      PLANNER_HEADLESS: "1",
      PLANNER_BUDGET: String(runBudget(runs)),
      ENABLE_CLAUDEAI_MCP_SERVERS: "false",
      CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "1800000",
    },
    windowsHide: true,
  });
  child.unref();
  const pid = child.pid ?? 0;
  const run: Run = { pid, began: 0, runs, reported: "", stopped: false, head: headOf(dir), idle };
  // Recorded at once, as reading the start time takes a moment in which a `stop` or a `launch` may look.
  writeRun(dir, run);
  const began = beganAt(pid);
  writeRun(dir, { ...run, pid: exists(pid) ? pid : 0, began });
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
    if (!going && heldStuck(run, status)) return [];
    // A run counts as idle only when both ends of it are known and the branch has not moved.
    const handedOver = !going && status === "handover";
    const now = handedOver ? headOf(dir) : "";
    const idleRuns = handedOver && run.head && now && now === run.head ? (run.idle ?? 0) + 1 : 0;
    const action = decide({
      alive: going,
      status,
      detail,
      runs: run.runs,
      maxRuns: MAX_RUNS,
      idleRuns,
      minutesSinceHandoff: Math.floor((Date.now() - moved) / 60_000),
      quietMinutes: QUIET_MINUTES,
    });
    // Read again: a `stop` may have come since.
    if (action.kind === "none" || readRun(dir)?.stopped) return [];
    if (action.kind === "relaunch") {
      writeFileSync(handoff, withStatus(text, "building"));
      start(dir, run.runs + 1, idleRuns);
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
    if (run !== undefined && alive(run)) state = "running";
    else if (run?.stopped === true) state = "stopped";
    else if (run !== undefined) state = heldStuck(run, word) ? "stuck" : "ended";
    console.log(`PR ${String(n)}: ${state}, run ${String(run?.runs ?? 0)}, Status ${word} ${detail}`.trim());
  }
}

async function stop(target: string): Promise<void> {
  const dir = resolve(target);
  const run = readRun(dir);
  const held = run === undefined ? "no" : holds(run);
  if (run === undefined || (held === "no" && statusOf(dir).status !== "handover")) {
    console.log(JSON.stringify({ notRunning: dir }));
    return;
  }
  if (held === "unsure")
    throw new Error(`process ${String(run.pid)} may not be the worker in ${dir}: look at it, and end it by hand`);
  // Before the run ends, so a `wait` under way does not start it again.
  writeRun(dir, { ...run, stopped: true });
  if (held === "yes") {
    // The whole tree: on Windows the pid is not Claude Code's own, and its servers and tests would go on elsewhere.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(run.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-run.pid);
    const until = Date.now() + 10_000;
    while (exists(run.pid)) {
      if (Date.now() > until) throw new Error(`the worker in ${dir} did not end: process ${String(run.pid)}`);
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  writeRun(dir, { ...run, pid: 0, stopped: true });
  console.log(JSON.stringify({ stopped: dir }));
}

const [command, target] = positionals;
if (command === "launch" && target !== undefined) launch(target);
else if (command === "wait") await wait();
else if (command === "status") status();
else if (command === "stop" && target !== undefined) await stop(target);
else if (command === "run-in-shell") runInShell();
else throw new Error("usage: planner-workers.ts launch <worktree> | wait | status | stop <worktree>");
