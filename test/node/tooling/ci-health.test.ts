// The weekly report on CI (scripts/lib/ci-health.ts) from GitHub's answers, and the workflow that keeps it in one issue
// (.github/workflows/ci-health.yml), its step run with the commands it calls faked (./workflows.ts).

import { describe, expect, it } from "vitest";
import { ciHealth, WAITING_JOBS } from "../../../scripts/lib/ci-health.ts";
import { jobOf, runStep, stepOf, workflow } from "./workflows.ts";

const REPOSITORY = "o/r";
const DAYS = ["2026-12-07", "2026-12-08"];
const at = (minute: number) => new Date(Date.UTC(2026, 11, 7, 4, minute)).toISOString();

const aJob = (name: string, conclusion: string, from = 0, to = from, attempt = 1) => ({
  name,
  conclusion,
  run_attempt: attempt,
  started_at: at(from),
  completed_at: at(to),
});

const aRun = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  name: "ci",
  path: ".github/workflows/ci.yml",
  status: "completed",
  conclusion: "success",
  run_attempt: 1,
  created_at: at(0),
  run_started_at: at(0),
  updated_at: at(10),
  head_sha: `commit-${String(id)}`,
  head_repository: { full_name: REPOSITORY },
  ...over,
});

/**
 * The report on those runs, each with the jobs listed for its id, and the paths it asked. The answers are as GitHub
 * gives them: a hundred to a page, a thousand at most, and past those a page with none and a count of none.
 */
async function reportOn(runs: { created_at: string }[], jobs: Record<number, object[]> = {}) {
  const asked: string[] = [];
  const report = await ciHealth(REPOSITORY, DAYS, (path) => {
    asked.push(path);
    const page = Number(/&page=(\d+)/.exec(path)?.[1]);
    const of = /\/runs\/(\d+)\/jobs/.exec(path)?.[1];
    const day = /created=([\d-]+)/.exec(path)?.[1] ?? "no day";
    const all = of === undefined ? runs.filter((run) => run.created_at.startsWith(day)) : (jobs[Number(of)] ?? []);
    return Promise.resolve({
      total_count: page > 10 ? 0 : all.length,
      [of === undefined ? "workflow_runs" : "jobs"]: page > 10 ? [] : all.slice((page - 1) * 100, page * 100),
    });
  });
  const row = (name: string) =>
    report
      .split("\n")
      .find((line) => line.startsWith(`| \`${name}\` |`))
      ?.split(" | ")
      .slice(1)
      .map((figure) => figure.replace(" |", ""));
  return { report, asked, row };
}

describe("the report on CI's health", () => {
  it("counts every run of each day, however many pages GitHub gives them in, and reads each one's jobs", async () => {
    const next = { created_at: "2026-12-08T04:00:00Z" };
    const runs = Array.from({ length: 230 }, (_, place) => aRun(place + 1, place < 110 ? {} : next));
    const jobs = Object.fromEntries(runs.map(({ id }) => [id, [aJob("build", "success", 0, 3)]]));
    const { report, row } = await reportOn(runs, jobs);
    expect(report).toContain("# CI's health since 2026-12-07\n");
    expect(report).toContain("had nothing to do: 230.");
    expect(row("ci")?.[0]).toBe("230");
    expect(row("build")).toEqual(["230", "0", "0", "3.0", "3.0"]);
    expect(report).not.toContain("GitHub lists only");
  });

  it("says which day had more runs than GitHub lists", async () => {
    const many = Array.from({ length: 1030 }, (_, place) => aRun(place + 1, { path: "another.yml" }));
    const { report, row } = await reportOn([...many, aRun(2000, { created_at: "2026-12-08T04:00:00Z" })]);
    expect(report).toContain("\n2026-12-07: GitHub lists only the newest 1000 of 1030 runs.\n");
    expect(report).not.toContain("2026-12-08: ");
    expect(row("ci")?.[0]).toBe("1001");
  });

  it("counts a run listed twice once, and one still going or with nothing to do not at all", async () => {
    const { report, row } = await reportOn([
      aRun(1),
      aRun(1),
      aRun(2, { status: "in_progress", conclusion: null }),
      aRun(3, { conclusion: "skipped" }),
    ]);
    expect(report).toContain("had nothing to do: 1.");
    expect(row("ci")?.[0]).toBe("1");
  });

  it("gives how each workflow's runs ended, and the time of those that passed on their first try", async () => {
    const { row } = await reportOn([
      aRun(1, { updated_at: at(10) }),
      aRun(2, { updated_at: at(20) }),
      aRun(3, { updated_at: at(30) }),
      aRun(4, { updated_at: at(1), run_attempt: 2 }),
      aRun(5, { updated_at: at(2), conclusion: "failure" }),
      aRun(6, { updated_at: at(2), conclusion: "timed_out" }),
      aRun(7, { updated_at: at(2), conclusion: "cancelled" }),
    ]);
    expect(row("ci")).toEqual(["7", "4", "2", "1", "1", "20.0", "30.0"]);
  });

  // Anyone can open a pull request from a fork that adds a workflow, under any name.
  it("leaves out a fork's runs, and one whose fork is gone", async () => {
    const { report, asked } = await reportOn([
      aRun(1),
      aRun(2, { name: "[free](https://example.com) @someone", head_repository: { full_name: "stranger/r" } }),
      aRun(3, { name: "gone", head_repository: null }),
    ]);
    expect(report).toContain("had nothing to do: 1.");
    expect(report).not.toMatch(/someone|example\.com|gone/);
    expect(asked.filter((path) => path.includes("/jobs"))).toHaveLength(1);
  });

  it("writes a name as text alone, and takes one that every object has", async () => {
    const { report, row } = await reportOn([
      aRun(1, { name: "constructor" }),
      aRun(2, { name: "a `@someone` | [link](https://example.com)\nline" }),
    ]);
    expect(row("constructor")?.[0]).toBe("1");
    expect(report).toContain("| `a @someone [link](https://example.com) line` | 1 |");
  });

  it("puts the parts of a check together, the slowest check first and one that never passed last", async () => {
    const { report, row } = await reportOn([aRun(1)], {
      1: [
        aJob("smoke (local)", "failure", 0, 9),
        aJob("build", "success", 0, 2),
        aJob("unit tests (1 of 2)", "success", 0, 4),
        aJob("unit tests (2 of 2)", "success", 0, 8),
        aJob("deployed code (${{ matrix.shard }} of 3)", "skipped"),
      ],
    });
    expect(row("unit tests (part)")).toEqual(["2", "0", "0", "4.0", "8.0"]);
    expect(row("smoke (local)")).toEqual(["0", "1", "0", "-", "-"]);
    const places = ["unit tests", "build", "smoke"].map((name) => report.indexOf(name));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(report).not.toContain("matrix");
  });

  it("counts the commits a job failed and then passed on, and once a job that a later try kept", async () => {
    const { report, row } = await reportOn([aRun(1, { run_attempt: 2 }), aRun(2, { conclusion: "failure" })], {
      1: [
        aJob("build", "success", 0, 2),
        aJob("browser tests (1 of 2)", "failure", 0, 5),
        aJob("browser tests (2 of 2)", "failure", 0, 5),
        aJob("build", "success", 0, 2, 2),
        aJob("browser tests (1 of 2)", "success", 20, 26, 2),
        aJob("browser tests (2 of 2)", "success", 20, 26, 2),
      ],
      2: [aJob("build", "failure", 0, 1), aJob("browser tests (2 of 2)", "success", 0, 6)],
    });
    expect(row("browser tests (part)")).toEqual(["3", "2", "1", "6.0", "6.0"]);
    expect(row("build")).toEqual(["1", "1", "0", "2.0", "2.0"]);
    expect(report).toContain("is flaky: fix the test, or the race it found.");
  });

  // GitHub calls both cancelled: the job that ran out of time, and one whose run a newer push stopped.
  it("counts a job that ran out of time as failed, and not one whose run was cancelled", async () => {
    const { row } = await reportOn([aRun(1), aRun(2, { run_attempt: 2 })], {
      1: [aJob("build", "cancelled", 0, 15), aJob("checks", "failure", 15)],
      2: [
        aJob("build", "cancelled", 0, 1),
        aJob("checks", "cancelled", 1),
        aJob("build", "success", 20, 22, 2),
        aJob("checks", "success", 22, 22, 2),
      ],
    });
    expect(row("build")).toEqual(["1", "1", "0", "2.0", "2.0"]);
  });

  it("counts a staging deploy stopped by hand, after ci passed, as no failure", async () => {
    const { row } = await reportOn([aRun(1, { path: ".github/workflows/deploy-staging.yml", run_attempt: 2 })], {
      1: [
        aJob("checks / checks", "success", 9, 10),
        aJob("deploy staging", "cancelled", 10, 11),
        aJob("deploy staging", "success", 20, 23, 2),
      ],
    });
    expect(row("deploy staging")).toEqual(["1", "0", "0", "3.0", "3.0"]);
  });

  it("reads the staging deploy's jobs too, ci's under the names ci gives them, and no other workflow's", async () => {
    const { asked, row } = await reportOn(
      [
        aRun(1),
        aRun(2, { name: "deploy-staging", path: ".github/workflows/deploy-staging.yml" }),
        aRun(3, { name: "audit", path: ".github/workflows/audit.yml" }),
      ],
      {
        1: [aJob("build", "success", 0, 2)],
        2: [aJob("checks / build", "success", 0, 4), aJob("deploy staging", "success", 5, 8)],
      },
    );
    expect(row("build")).toEqual(["2", "0", "0", "2.0", "4.0"]);
    expect(row("deploy staging")).toEqual(["1", "0", "0", "3.0", "3.0"]);
    expect(asked.filter((path) => path.includes("/jobs"))).toHaveLength(2);
    const calls = jobOf(workflow("deploy-staging.yml"), "checks");
    expect([calls.uses, calls.name]).toEqual(["./.github/workflows/ci.yml", undefined]);
  });

  // A review that comes after its wait is run again by hand, as every one of Renovate's is, and fails nothing else.
  it("never names a job flaky that only waits, and knows each by the name ci gives it", async () => {
    const waited = WAITING_JOBS.flatMap((name) => [aJob(name, "failure", 0, 1), aJob(name, "success", 20, 21)]);
    const { report } = await reportOn([aRun(1, { run_attempt: 2 })], { 1: waited });
    expect(report).toContain("None of these jobs failed and then passed on the same commit.");

    const ci = workflow("ci.yml");
    const gate = jobOf(workflow("review-gate.yml"), "review").name ?? "";
    const names = [`review / ${gate}`, jobOf(ci, "full-suite").name, jobOf(ci, "checks").name];
    expect(jobOf(ci, "review").uses).toBe("./.github/workflows/review-gate.yml");
    expect(WAITING_JOBS).toEqual(names);
  });

  it("says a week with no runs had none", async () => {
    const { report, row } = await reportOn([]);
    expect(report).toContain("had nothing to do: 0.");
    expect(report).toContain("None of these jobs failed and then passed on the same commit.");
    expect(row("ci")).toBeUndefined();
  });

  it("makes no report of an answer that is not a list", async () => {
    await expect(ciHealth(REPOSITORY, DAYS, () => Promise.resolve({ message: "Not Found" }))).rejects.toThrow(
      "has no workflow_runs",
    );
  });
});

describe("the workflow that keeps it in one issue", () => {
  const flow = workflow("ci-health.yml");
  const step = stepOf(jobOf(flow, "report"), "The report, in the run's summary and the one issue");
  const run = (open: string, node = "echo report") =>
    runStep(
      step,
      { node, gh: `[ "$2" = list ] && echo "${open}" || true` },
      { TITLE: "CI health", GITHUB_REPOSITORY: REPOSITORY, GITHUB_STEP_SUMMARY: "summary.md" },
    );

  it("replaces the one open issue, and opens it where there is none", () => {
    expect(run("12").calls.node).toEqual(["scripts/ci/ci-health.ts --repository o/r --days 7"]);
    expect(run("12").calls.gh?.[1]).toBe("issue edit 12 --repo o/r --body-file report.md");
    expect(run("").calls.gh?.[1]).toBe("issue create --repo o/r --title CI health --body-file report.md");
  });

  // The repository is public: anyone can open an issue by the report's title, and whoever opened it can rewrite it.
  it("looks only among the issues a workflow opened", () => {
    expect(run("12").calls.gh?.[0]).toContain("issue list --repo o/r --state open --app github-actions ");
  });

  it("leaves last week's report up when this week's could not be made", () => {
    const failed = run("12", "exit 1");
    expect(failed.status).not.toBe(0);
    expect(failed.calls.gh).toEqual([]);
  });
});
