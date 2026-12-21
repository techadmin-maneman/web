// The planner's background workers (docs/planner/README.md, "One command"): what a worker's HANDOFF.md says it is
// doing, which worktrees are the planner's, and what to do when a worker's run ends.

/** The word a worker writes on HANDOFF.md's Status line, as `/pr` says. */
export type WorkerStatus = "building" | "handover" | "question" | "stuck" | "pr-open" | "unknown";

const STATUSES: readonly WorkerStatus[] = ["building", "handover", "question", "stuck", "pr-open"];

/** The Status line of a HANDOFF.md: its word and the rest of the line; "unknown" when there is none. */
export function readStatus(handoff: string): { status: WorkerStatus; detail: string } {
  const match = /^Status: *([a-z-]+) *(.*)$/m.exec(handoff);
  const word = match?.[1] ?? "";
  const status = STATUSES.find((known) => known === word) ?? "unknown";
  return { status, detail: (match?.[2] ?? "").trim() };
}

/** HANDOFF.md with its Status line set, added after the title when it has none. */
export function withStatus(handoff: string, status: WorkerStatus, detail = ""): string {
  const line = `Status: ${status}${detail === "" ? "" : ` ${detail}`}`;
  if (/^Status: .*$/m.test(handoff)) return handoff.replace(/^Status: .*$/m, line);
  const lines = handoff.split("\n");
  return [lines[0] ?? "", "", line, ...lines.slice(1)].join("\n");
}

/** The planner's worktrees in `git worktree list --porcelain`: folders named web-pr-<n>, with their number. */
export function plannerWorktrees(porcelain: string): { dir: string; n: number }[] {
  return porcelain.split("\n").flatMap((line) => {
    const dir = /^worktree (.+)$/.exec(line)?.[1];
    const n = dir === undefined ? undefined : /[\\/]web-pr-([1-9]\d*)$/.exec(dir)?.[1];
    return dir === undefined || n === undefined ? [] : [{ dir, n: Number(n) }];
  });
}

/** What a worker's folder needs now. */
export type WorkerAction =
  | { kind: "none" }
  | { kind: "relaunch" }
  | { kind: "report"; what: "pr-open" | "question" | "stuck" | "quiet" | "ended"; detail: string };

/** What marks a report as made already. A quiet worker is told of once for as long as its HANDOFF.md stays unmoved. */
export function reportKey(action: Extract<WorkerAction, { kind: "report" }>, handoffMoved: number): string {
  return `${action.what}:${action.what === "quiet" ? String(handoffMoved) : action.detail}`;
}

/** Hand-overs in a row with no new commit that stop a worker as going in circles. */
export const IDLE_RUNS = 2;

/**
 * What to do with one worker: a run still going needs nothing, unless HANDOFF.md has not moved for `quietMinutes`; a run
 * that ended on a hand-over starts again in a fresh session, up to `maxRuns` runs and while it commits something at least
 * every other run (`idleRuns`: the runs in a row, this one included, that ended with the branch where it began); any
 * other end goes to a person.
 */
export function decide(worker: {
  alive: boolean;
  status: WorkerStatus;
  detail: string;
  runs: number;
  maxRuns: number;
  idleRuns: number;
  minutesSinceHandoff: number;
  quietMinutes: number;
}): WorkerAction {
  if (worker.alive) {
    return worker.minutesSinceHandoff >= worker.quietMinutes
      ? {
          kind: "report",
          what: "quiet",
          detail: `HANDOFF.md unchanged for ${String(worker.minutesSinceHandoff)} minutes`,
        }
      : { kind: "none" };
  }
  switch (worker.status) {
    case "handover":
      if (worker.idleRuns >= IDLE_RUNS)
        return {
          kind: "report",
          what: "stuck",
          detail: `${String(worker.idleRuns)} runs in a row handed over with nothing committed`,
        };
      return worker.runs < worker.maxRuns
        ? { kind: "relaunch" }
        : { kind: "report", what: "stuck", detail: `handed over ${String(worker.runs)} times without finishing` };
    case "pr-open":
    case "question":
    case "stuck":
      return { kind: "report", what: worker.status, detail: worker.detail };
    case "building":
    case "unknown":
      return { kind: "report", what: "ended", detail: `the run ended with Status ${worker.status}` };
  }
}

/** The context a worker's first ten runs may add to what a run holds when it starts, before it hands over. */
export const FIRST_BUDGET = 110_000;

/**
 * How much context run `runs` (counted from 1) may add before it hands over: the first budget for runs 1 to 10, half as
 * much again for 11 to 20, twice that for 21 to 30, and twice again from 31. A pull request that has needed many runs
 * pays its start-up cost less often; the largest stays inside Opus 5.5's 1M window with room to hand over.
 */
export function runBudget(runs: number): number {
  if (runs <= 10) return FIRST_BUDGET;
  if (runs <= 20) return FIRST_BUDGET * 1.5;
  if (runs <= 30) return FIRST_BUDGET * 3;
  return FIRST_BUDGET * 6;
}
