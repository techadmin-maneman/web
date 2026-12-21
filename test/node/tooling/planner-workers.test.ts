// The planner's background workers (scripts/lib/planner-workers.ts, scripts/dev/planner-workers.ts): the Status line a
// worker writes, which worktrees are the planner's, what each end of a run leads to, and the script run end to end with
// a stand-in for Claude Code that hands over once and then opens its pull request.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  decide,
  plannerWorktrees,
  readStatus,
  reportKey,
  runBudget,
  withStatus,
} from "../../../scripts/lib/planner-workers.ts";

describe("a worker's Status line", () => {
  it("reads its word and the rest of the line, and unknown when there is none or the word is not ours", () => {
    expect(readStatus("# PR 3\n\nStatus: pr-open https://github.com/o/r/pull/9\n")).toEqual({
      status: "pr-open",
      detail: "https://github.com/o/r/pull/9",
    });
    expect(readStatus("# PR 3\n")).toEqual({ status: "unknown", detail: "" });
    expect(readStatus("Status: finished\n").status).toBe("unknown");
  });

  it("is set in place, or added after the title", () => {
    expect(withStatus("# PR 3\n\nStatus: building\nBranch: b", "question", "which list?")).toBe(
      "# PR 3\n\nStatus: question which list?\nBranch: b",
    );
    expect(withStatus("# PR 3\nBranch: b", "building")).toBe("# PR 3\n\nStatus: building\nBranch: b");
  });
});

describe("the planner's worktrees", () => {
  it("are the folders named web-pr-<n>, on either kind of path", () => {
    const porcelain = [
      "worktree /home/a/Web",
      "HEAD 1",
      "",
      "worktree /home/a/web-pr-3",
      "",
      "worktree C:\\Users\\a\\web-pr-12",
      "",
      "worktree /home/a/web-pr-0",
      "worktree /home/a/web-pr-4-old",
    ].join("\n");
    expect(plannerWorktrees(porcelain)).toEqual([
      { dir: "/home/a/web-pr-3", n: 3 },
      { dir: "C:\\Users\\a\\web-pr-12", n: 12 },
    ]);
  });
});

describe("a run's context budget", () => {
  it("grows by half after ten runs, doubles after twenty and again after thirty", () => {
    expect([1, 10, 11, 20, 21, 30, 31, 44].map(runBudget)).toEqual([
      110_000, 110_000, 165_000, 165_000, 330_000, 330_000, 660_000, 660_000,
    ]);
  });
});

describe("what a worker needs", () => {
  const worker = {
    alive: false,
    status: "handover" as const,
    detail: "",
    runs: 1,
    maxRuns: 3,
    idleRuns: 0,
    minutesSinceHandoff: 0,
    quietMinutes: 60,
  };

  it("starts again after a hand-over, until it has run too often", () => {
    expect(decide(worker)).toEqual({ kind: "relaunch" });
    expect(decide({ ...worker, runs: 3 })).toEqual({
      kind: "report",
      what: "stuck",
      detail: "handed over 3 times without finishing",
    });
  });

  it("stops one that hands over twice running with nothing committed, as going in circles", () => {
    expect(decide({ ...worker, idleRuns: 1 })).toEqual({ kind: "relaunch" });
    expect(decide({ ...worker, idleRuns: 2 })).toEqual({
      kind: "report",
      what: "stuck",
      detail: "2 runs in a row handed over with nothing committed",
    });
  });

  it("goes to a person on an open pull request, a question, a stuck worker or a run that ended unannounced", () => {
    expect(decide({ ...worker, status: "pr-open", detail: "url" })).toEqual({
      kind: "report",
      what: "pr-open",
      detail: "url",
    });
    expect(decide({ ...worker, status: "question", detail: "q" }).kind).toBe("report");
    expect(decide({ ...worker, status: "stuck", detail: "denied" }).kind).toBe("report");
    expect(decide({ ...worker, status: "building" })).toEqual({
      kind: "report",
      what: "ended",
      detail: "the run ended with Status building",
    });
  });

  it("needs nothing while it runs, unless HANDOFF.md has been quiet too long", () => {
    expect(decide({ ...worker, alive: true })).toEqual({ kind: "none" });
    expect(decide({ ...worker, alive: true, minutesSinceHandoff: 61 }).kind).toBe("report");
  });

  it("is told of once while it stays quiet, and again when it moves and goes quiet again", () => {
    const quiet = (minutesSinceHandoff: number, moved: number) => {
      const action = decide({ ...worker, alive: true, minutesSinceHandoff });
      return action.kind === "report" ? reportKey(action, moved) : "";
    };
    expect(quiet(60, 1000)).toBe(quiet(61, 1000));
    expect(quiet(60, 1000)).not.toBe(quiet(60, 2000));
  });
});

describe("the workers script", () => {
  const root = mkdtempSync(join(tmpdir(), "planner workers-"));
  const main = join(root, "Web");
  const tree = join(root, "web-pr-1");
  const stand = join(root, "claude-stand-in.mjs");
  // Windows runs the stand-in through a .cmd, as npm installs Claude Code there.
  const command = process.platform === "win32" ? join(root, "claude-stand-in.cmd") : stand;
  const other = join(root, "web-pr-2");
  const record = join(tree, ".handoff-logs", "worker.json");
  const script = resolve("scripts/dev/planner-workers.ts");
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const git = (...args: string[]) => execFileSync("git", args, { cwd: main, encoding: "utf8" });
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [script, ...args], {
      cwd: main,
      encoding: "utf8",
      // What the script sets for its runs is cleared first: a worker running these tests has them already.
      env: {
        ...process.env,
        PLANNER_BUDGET: undefined,
        ENABLE_CLAUDEAI_MCP_SERVERS: undefined,
        PLANNER_HEADLESS: undefined,
        PLANNER_CLAUDE: command,
        PLANNER_POLL_MS: "200",
      },
    });

  const standIn = (lines: string[]) => {
    writeFileSync(stand, ["#!/usr/bin/env node", ...lines].join("\n"));
    chmodSync(stand, 0o755);
    if (command !== stand) writeFileSync(command, `@"${process.execPath}" "${stand}" %*\r\n`);
  };

  // Each stand-in is a process or two to start, slow on a busy machine.
  const LIMIT = 60_000;
  const BEATS = [
    'import { appendFileSync } from "node:fs";',
    'setInterval(() => appendFileSync("beats.txt", "."), 50);',
    "setTimeout(() => process.exit(0), 30_000);",
  ];
  const beats = () => (existsSync(join(tree, "beats.txt")) ? readFileSync(join(tree, "beats.txt"), "utf8").length : 0);

  it(
    "hands over once, starts a fresh run, and reports the pull request it opens",
    () => {
      execFileSync("git", ["init", "-q", main]);
      git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "start");
      git("worktree", "add", "-q", tree);
      git("worktree", "add", "-q", other);
      expect(() => run("launch", tree)).toThrow("has no HANDOFF.md");
      writeFileSync(join(tree, "HANDOFF.md"), "# PR 1: a change\n\nBranch: plan/1-a.\n");
      // The stand-in hands over on its first run and opens a pull request on its second, as /pr writes them.
      standIn([
        'import { readFileSync, writeFileSync } from "node:fs";',
        'const text = readFileSync("HANDOFF.md", "utf8");',
        'const runs = text.includes("first run done") ? 2 : 1;',
        'const status = runs === 1 ? "Status: handover\\nfirst run done" : "Status: pr-open https://example.invalid/pull/1";',
        'writeFileSync("HANDOFF.md", text.replace(/^Status: .*$/m, status));',
        'console.log("run", runs, process.argv.at(-1));',
        'console.log("waits", process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS);',
        'console.log("budget", process.env.PLANNER_BUDGET, "connectors", process.env.ENABLE_CLAUDEAI_MCP_SERVERS);',
        'console.log("strict", process.argv.includes("--strict-mcp-config"));',
        'if (process.env.PLANNER_HEADLESS !== "1" || process.argv[2] !== "-p") process.exit(1);',
      ]);

      expect(JSON.parse(run("launch", tree))).toEqual({ launched: tree });
      const waited = JSON.parse(run("wait", "--minutes", "0.5")) as {
        events: { n: number; action: { what: string; detail: string } }[];
      };
      expect(waited.events).toEqual([
        expect.objectContaining({
          n: 1,
          action: { kind: "report", what: "pr-open", detail: "https://example.invalid/pull/1" },
        }),
      ]);
      expect(readFileSync(join(tree, "HANDOFF.md"), "utf8")).toContain("first run done");
      expect(run("status")).toContain("PR 1: ended, run 2, Status pr-open https://example.invalid/pull/1");
      // A report is made once: the next wait has nothing to say.
      expect(JSON.parse(run("wait", "--minutes", "0.01"))).toEqual({ events: [], running: 0 });
      // Its pid is forgotten once it has ended, so a later stop cannot reach whatever holds that pid by then.
      expect(JSON.parse(readFileSync(record, "utf8"))).toMatchObject({ pid: 0 });
      // What it is refused reaches it as one argument, through the shell as well.
      expect(readFileSync(join(tree, ".handoff-logs", "worker-1.log"), "utf8")).toContain("run 1 Bash(gh pr merge *),");
      const log = readFileSync(join(tree, ".handoff-logs", "worker-1.log"), "utf8");
      const api = ["*abel*", "*pulls/*/merge*", "*mergePullRequest*", "graphql *"].map((rest) => `gh api ${rest}`);
      // Long enough for a run to end its turn and be woken by its reviewers.
      expect(log).toContain("waits 1800000");
      for (const command of ["git push *:main", "git push *refs/heads/main*", ...api])
        expect(log).toContain(`,Bash(${command}),PowerShell(${command}),`);
      // Each run, the first and the one `wait` starts again, gets its budget and no MCP server.
      const second = readFileSync(join(tree, ".handoff-logs", "worker-2.log"), "utf8");
      expect(second).toContain("run 2");
      for (const each of [log, second]) {
        expect(each).toContain("budget 110000 connectors false");
        expect(each).toContain("strict true");
      }
      expect(log).toContain(",Bash(claude *),PowerShell(claude *),");
      expect(log).toContain(",RemoteTrigger");
    },
    LIMIT,
  );

  it(
    "refuses a second worker in a folder, and one past the limit",
    async () => {
      standIn(BEATS);
      run("launch", tree);
      await vi.waitUntil(() => beats() > 0, { timeout: 20_000 });
      writeFileSync(join(other, "HANDOFF.md"), "# PR 2: another\n");
      expect(() => run("launch", tree)).toThrow("a worker is already running");
      expect(() => run("launch", other, "--max", "1")).toThrow("1 workers are running already");
    },
    LIMIT,
  );

  it(
    "stops the worker itself, not only the process that started it, and leaves it stopped",
    async () => {
      run("stop", tree);
      const stopped = beats();
      await new Promise((done) => setTimeout(done, 500));
      expect(beats() - stopped).toBeLessThanOrEqual(1);
      expect(JSON.parse(readFileSync(record, "utf8"))).toMatchObject({ pid: 0, stopped: true });
      expect(run("status")).toContain("PR 1: stopped, run 3, Status building");
      expect(JSON.parse(run("wait", "--minutes", "0.01"))).toEqual({ events: [], running: 0 });
    },
    LIMIT,
  );

  it(
    "holds a handed-over worker's place until it goes again",
    () => {
      const handoff = join(tree, "HANDOFF.md");
      writeFileSync(handoff, withStatus(readFileSync(handoff, "utf8"), "handover"));
      writeFileSync(record, JSON.stringify({ pid: 0, began: 0, runs: 1, reported: "", stopped: false }));
      expect(() => run("launch", other, "--max", "1")).toThrow("1 workers are running already");
    },
    LIMIT,
  );

  it(
    "stops a worker that has handed over, so it does not go again",
    () => {
      expect(JSON.parse(run("stop", tree))).toEqual({ stopped: tree });
      expect(run("status")).toContain("PR 1: stopped, run 1, Status handover");
      expect(JSON.parse(run("wait", "--minutes", "0.01"))).toEqual({ events: [], running: 0 });
      expect(run("status")).toContain("PR 1: stopped, run 1, Status handover");
    },
    LIMIT,
  );

  it(
    "never takes another process for a worker whose pid the system gave away",
    () => {
      const handoff = join(tree, "HANDOFF.md");
      writeFileSync(handoff, withStatus(readFileSync(handoff, "utf8"), "building"));
      // This test's own process: a stop that trusted the pid alone would end it.
      const mine = { pid: process.pid, began: 1, runs: 1, reported: "", stopped: false };
      writeFileSync(record, JSON.stringify(mine));
      expect(run("status")).toContain("PR 1: ended, run 1");
      expect(JSON.parse(run("stop", tree))).toEqual({ notRunning: tree });
      // With no start time to go by, it counts as running, and is never ended on a guess.
      writeFileSync(record, JSON.stringify({ ...mine, began: 0 }));
      expect(run("status")).toContain("PR 1: running, run 1");
      expect(() => run("stop", tree)).toThrow("may not be the worker");
    },
    LIMIT,
  );

  // Each run's record before the sweep looks at it: ended, handed over, from the branch's commit (or none known).
  const handedOver = (runs: number, head: string) => {
    const handoff = join(tree, "HANDOFF.md");
    writeFileSync(handoff, withStatus(readFileSync(handoff, "utf8"), "handover"));
    writeFileSync(record, JSON.stringify({ pid: 0, began: 0, runs, reported: "", stopped: false, head, idle: 0 }));
  };
  const headOfTree = () => execFileSync("git", ["rev-parse", "HEAD"], { cwd: tree, encoding: "utf8" }).trim();

  it(
    "stops a worker whose runs hand over twice running with nothing committed",
    () => {
      standIn([
        'import { readFileSync, writeFileSync } from "node:fs";',
        'writeFileSync("HANDOFF.md", readFileSync("HANDOFF.md", "utf8").replace(/^Status: .*$/m, "Status: handover"));',
      ]);
      handedOver(1, headOfTree());
      const waited = JSON.parse(run("wait", "--minutes", "0.5")) as { events: { action: unknown }[] };
      expect(waited.events.map(({ action }) => action)).toEqual([
        { kind: "report", what: "stuck", detail: "2 runs in a row handed over with nothing committed" },
      ]);
      // The first idle run was started again once (run 2); the second was not.
      expect(JSON.parse(readFileSync(record, "utf8"))).toMatchObject({ runs: 2, idle: 1 });
      expect(run("status")).toContain("PR 1: stuck, run 2, Status handover");
      // It stays stuck when a later look would count it otherwise: a git read that fails, or a commit made meanwhile.
      const kept = JSON.parse(readFileSync(record, "utf8")) as Record<string, unknown>;
      writeFileSync(record, JSON.stringify({ ...kept, head: "" }));
      expect(JSON.parse(run("wait", "--minutes", "0.01"))).toEqual({ events: [], running: 0 });
      expect(JSON.parse(readFileSync(record, "utf8"))).toMatchObject({ runs: 2 });
      // It holds no place, so the next pull request can start; a launch by hand starts it afresh.
      expect(JSON.parse(run("launch", other, "--max", "1"))).toEqual({ launched: other });
      run("stop", other);
      run("launch", tree);
      expect(JSON.parse(readFileSync(record, "utf8"))).toMatchObject({ runs: 3, idle: 0 });
      run("stop", tree);
    },
    LIMIT,
  );

  it(
    "gives run 11 the larger budget when the sweep starts it",
    () => {
      standIn([
        'import { readFileSync, writeFileSync } from "node:fs";',
        'console.log("budget", process.env.PLANNER_BUDGET);',
        'const text = readFileSync("HANDOFF.md", "utf8");',
        'writeFileSync("HANDOFF.md", text.replace(/^Status: .*$/m, "Status: pr-open https://example.invalid/pull/11"));',
      ]);
      handedOver(10, "");
      const waited = JSON.parse(run("wait", "--minutes", "0.5")) as { events: { action: { what: string } }[] };
      expect(waited.events.map(({ action }) => action.what)).toEqual(["pr-open"]);
      expect(readFileSync(join(tree, ".handoff-logs", "worker-11.log"), "utf8")).toContain("budget 165000");
    },
    LIMIT,
  );
});
