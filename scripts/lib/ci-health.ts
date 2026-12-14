// CI's health over some days, from GitHub's records of every run (scripts/ci/ci-health.ts): how long each workflow and
// each of ci's jobs takes, how often they end red, and which jobs failed and then passed on the same commit.
//
// Only runs of this repository's own branches count. Anyone can open a pull request from a fork that adds a workflow,
// and GitHub lists its run, under the name the fork chose, before anyone allows it to start.
//
// It imports nothing from node_modules: its job installs nothing.

import { field, type GitHubGet } from "./already-checked.ts";

/** The workflows whose jobs are read: ci on a pull request, and the staging deploy, which calls it on what merged. */
const WITH_JOBS = [".github/workflows/ci.yml", ".github/workflows/deploy-staging.yml"];
/** What GitHub puts before the name of a job of ci's that the staging deploy's job of that key called. */
const CALLED = /^checks \/ /;

const LAST_JOB = "checks";
/** The jobs that only wait: for the review, or for the other jobs. One fails with what it waits for, never by itself. */
export const WAITING_JOBS: readonly string[] = ["review / reviewed", "full suite", LAST_JOB];

const PER_PAGE = 100;

/**
 * Every item of a list GitHub gives in pages, and how many there are. It lists a thousand at most, and answers the page
 * after those with none, and with none in all: only the first page's count is the list's.
 */
async function listed(get: GitHubGet, path: string, key: string): Promise<{ items: unknown[]; total: number }> {
  const items: unknown[] = [];
  let total = 0;
  for (let page = 1; ; page += 1) {
    const answer = await get(`${path}&per_page=${String(PER_PAGE)}&page=${String(page)}`);
    const found = field(answer, key);
    if (!Array.isArray(found)) throw new Error(`GitHub's answer for ${path} has no ${key}`);
    if (page === 1) total = Number(field(answer, "total_count"));
    items.push(...(found as unknown[]));
    if (found.length < PER_PAGE) return { items, total };
  }
}

const text = (value: unknown, key: string) => String(field(value, key));
const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;

/** The smallest of the values that `share` of them do not pass; none where there are none. */
function reached(values: readonly number[], share: number): number | undefined {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(share * sorted.length) - 1];
}

/** A name in a table's cell, as text alone: a name can hold a link or an @mention. */
const cell = (name: string) => `\`${name.replace(/[`|\s]+/g, " ").trim()}\``;
const row = (name: string, counts: readonly number[], times: readonly number[]) =>
  `| ${[
    cell(name),
    ...counts.map(String),
    ...[reached(times, 0.5), reached(times, 0.9)].map((time) => time?.toFixed(1) ?? "-"),
  ].join(" | ")} |`;

const RED = ["failure", "timed_out", "startup_failure"];

function workflowRow([name, runs]: [string, unknown[]]): string {
  const ended = (...conclusions: string[]) => runs.filter((run) => conclusions.includes(text(run, "conclusion")));
  const again = (run: unknown) => Number(field(run, "run_attempt")) > 1;
  const passed = ended("success");
  // A run tried again is timed by GitHub from its last try alone.
  const times = passed
    .filter((run) => !again(run))
    .map((run) => minutes(text(run, "run_started_at"), text(run, "updated_at")));
  const counts = [runs, passed, ended(...RED), ended("cancelled"), runs.filter(again)];
  return row(
    name,
    counts.map((each) => each.length),
    times,
  );
}

interface Check {
  /** The minutes of each time it passed. */
  readonly times: number[];
  failed: number;
  /** The commits it failed on and then passed on. */
  readonly flakes: Set<string>;
}

/** Every job of those runs that passed or failed, by the check it is a part of. */
async function checksOf(repository: string, runs: readonly unknown[], get: GitHubGet): Promise<Map<string, Check>> {
  const checks = new Map<string, Check>();
  const seen = new Set<string>();
  const outcomes = new Map<string, Set<boolean>>();
  for (const run of runs) {
    const path = `/repos/${repository}/actions/runs/${text(run, "id")}/jobs?filter=all`;
    const jobs = (await listed(get, path, "jobs")).items.map((job) => ({
      name: text(job, "name").replace(CALLED, ""),
      conclusion: text(job, "conclusion"),
      attempt: text(job, "run_attempt"),
      from: text(job, "started_at"),
      to: text(job, "completed_at"),
    }));
    // GitHub calls a job that ran out of time cancelled. The last job still starts after it, and is cancelled with the
    // rest where the whole run was. A deploy cancelled after it may have been stopped by hand, and is left out.
    const lastStarted = new Map(
      jobs
        .filter(({ name, conclusion }) => name === LAST_JOB && !["cancelled", "skipped"].includes(conclusion))
        .map(({ attempt, from }) => [attempt, from]),
    );
    for (const { name, conclusion, attempt, from, to } of jobs) {
      const passed = conclusion === "success";
      const failed = RED.includes(conclusion) || (conclusion === "cancelled" && to <= (lastStarted.get(attempt) ?? ""));
      if (WAITING_JOBS.includes(name) || (!passed && !failed)) continue;
      // A later try lists the jobs it kept from the one before as they were.
      const once = `${text(run, "id")} ${name} ${from}`;
      if (seen.has(once)) continue;
      seen.add(once);

      // "unit tests (2 of 4)" is a part of "unit tests (part)".
      const whole = name.replace(/\(\d+ of \d+\)$/, "(part)");
      const check = checks.get(whole) ?? { times: [], failed: 0, flakes: new Set<string>() };
      checks.set(whole, check);
      if (passed) check.times.push(minutes(from, to));
      else check.failed += 1;

      const commit = text(run, "head_sha");
      const outcome = (outcomes.get(`${name} ${commit}`) ?? new Set<boolean>()).add(passed);
      outcomes.set(`${name} ${commit}`, outcome);
      if (outcome.size === 2) check.flakes.add(commit);
    }
  }
  return checks;
}

/** The report, in Markdown, on the runs made on those days (YYYY-MM-DD, in UTC, the first first). */
export async function ciHealth(repository: string, days: readonly string[], get: GitHubGet): Promise<string> {
  const cut: string[] = [];
  const found = new Map<string, unknown>();
  // A day at a time, since GitHub lists a thousand at most for each question.
  for (const day of days) {
    const { items, total } = await listed(get, `/repos/${repository}/actions/runs?created=${day}`, "workflow_runs");
    if (total > items.length)
      cut.push(`${day}: GitHub lists only the newest ${String(items.length)} of ${String(total)} runs.`);
    // A run that starts between two pages moves the list on, and one is listed twice.
    for (const run of items) found.set(text(run, "id"), run);
  }
  const runs = [...found.values()].filter(
    (run) =>
      field(run, "status") === "completed" &&
      field(run, "conclusion") !== "skipped" &&
      field(run, "head_repository", "full_name") === repository,
  );
  const workflows = new Map<string, unknown[]>();
  for (const run of runs) workflows.set(text(run, "name"), [...(workflows.get(text(run, "name")) ?? []), run]);
  const withJobs = runs.filter((run) => WITH_JOBS.includes(text(run, "path")));
  const checks = [...(await checksOf(repository, withJobs, get))];
  const slowness = ({ times }: Check) => reached(times, 0.5) ?? 0;

  return [
    `# CI's health since ${days[0] ?? ""}`,
    "",
    `Finished runs of this repository's own branches, without those that had nothing to do: ${String(runs.length)}. Times are in minutes, of what passed.`,
    ...cut,
    "",
    "| Workflow | Runs | Passed | Ended red | Cancelled or out of time | Run again | Median | p90 |",
    "|---|---|---|---|---|---|---|---|",
    ...[...workflows].map(workflowRow),
    "",
    "| Job of ci or the staging deploy | Passed | Failed | Commits it failed on, then passed | Median | p90 |",
    "|---|---|---|---|---|---|",
    ...checks
      .sort(([, a], [, b]) => slowness(b) - slowness(a))
      .map(([name, { times, failed, flakes }]) => row(name, [times.length, failed, flakes.size], times)),
    "",
    checks.some(([, { flakes }]) => flakes.size > 0)
      ? "A job that failed and then passed on the same commit is flaky: fix the test, or the race it found."
      : "None of these jobs failed and then passed on the same commit.",
    "",
  ].join("\n");
}
