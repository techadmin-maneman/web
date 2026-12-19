// The planner's background workers (scripts/lib/planner-workers.ts, scripts/dev/planner-workers.ts): the Status line a
// worker writes, which worktrees are the planner's, what each end of a run leads to, and the script run end to end with
// a stand-in for Claude Code that hands over once and then opens its pull request.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { decide, plannerWorktrees, readStatus, withStatus } from "../../../scripts/lib/planner-workers.ts";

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

describe("what a worker needs", () => {
  const worker = {
    alive: false,
    status: "handover" as const,
    detail: "",
    runs: 1,
    maxRuns: 3,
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
});

describe("the workers script", () => {
  const root = mkdtempSync(join(tmpdir(), "planner workers-"));
  const main = join(root, "Web");
  const tree = join(root, "web-pr-1");
  const stand = join(root, "claude-stand-in.mjs");
  // Windows runs the stand-in through a .cmd, as npm installs Claude Code there.
  const command = process.platform === "win32" ? join(root, "claude-stand-in.cmd") : stand;
  const script = resolve("scripts/dev/planner-workers.ts");
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const git = (...args: string[]) => execFileSync("git", args, { cwd: main, encoding: "utf8" });
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [script, ...args], {
      cwd: main,
      encoding: "utf8",
      env: { ...process.env, PLANNER_CLAUDE: command, PLANNER_POLL_MS: "200" },
    });

  const standIn = (lines: string[]) => {
    writeFileSync(stand, ["#!/usr/bin/env node", ...lines].join("\n"));
    chmodSync(stand, 0o755);
    if (command !== stand) writeFileSync(command, `@"${process.execPath}" "${stand}" %*\r\n`);
  };

  it("hands over once, starts a fresh run, and reports the pull request it opens", () => {
    execFileSync("git", ["init", "-q", main]);
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "start");
    git("worktree", "add", "-q", tree);
    writeFileSync(join(tree, "HANDOFF.md"), "# PR 1: a change\n\nBranch: plan/1-a.\n");
    // The stand-in hands over on its first run and opens a pull request on its second, as /pr writes them.
    standIn([
      'import { readFileSync, writeFileSync } from "node:fs";',
      'const text = readFileSync("HANDOFF.md", "utf8");',
      'const runs = text.includes("first run done") ? 2 : 1;',
      'const status = runs === 1 ? "Status: handover\\nfirst run done" : "Status: pr-open https://example.invalid/pull/1";',
      'writeFileSync("HANDOFF.md", text.replace(/^Status: .*$/m, status));',
      'console.log("run", runs);',
      'if (process.env.PLANNER_HEADLESS !== "1" || process.argv[2] !== "-p") process.exit(1);',
    ]);

    expect(JSON.parse(run("launch", tree))).toEqual({ launched: tree });
    expect(() => run("launch", tree, "--max", "0")).toThrow();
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
    expect(JSON.parse(readFileSync(join(tree, ".handoff-logs", "worker.json"), "utf8"))).toMatchObject({ pid: 0 });
    expect(readFileSync(join(tree, ".handoff-logs", "worker-1.log"), "utf8")).toContain("run 1");
    expect(readFileSync(join(tree, ".handoff-logs", "worker-2.log"), "utf8")).toContain("run 2");
  });

  it("stops the worker itself, not only the process that started it", async () => {
    const beats = join(tree, "beats.txt");
    const count = () => (existsSync(beats) ? readFileSync(beats, "utf8").length : 0);
    standIn([
      'import { appendFileSync } from "node:fs";',
      'setInterval(() => appendFileSync("beats.txt", "."), 50);',
      "setTimeout(() => process.exit(0), 20_000);",
    ]);
    run("launch", tree);
    await vi.waitUntil(() => count() > 0, { timeout: 10_000 });
    run("stop", tree);
    const stopped = count();
    await new Promise((done) => setTimeout(done, 500));
    expect(count() - stopped).toBeLessThanOrEqual(1);
    expect(run("status")).toContain("PR 1: ended, run 3, Status building");
  }, 20_000);
});
