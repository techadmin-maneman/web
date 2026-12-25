// What CI's own steps must keep to (.github/workflows/ci.yml), read as GitHub reads it and, where a step's script
// decides something, run with the commands it calls faked (./workflows.ts). A step that fails on a blip wastes a run;
// one that never fails checks nothing. actionlint, in the static job, checks the rest of the file's shape.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { allSteps, jobOf, needsOf, runStep, stepOf, workflow, WORKFLOW_FILES, type Job } from "./workflows.ts";

const CI = workflow("ci.yml");
const signatures = stepOf(jobOf(CI, "static"), "Registry signatures");
const FILTER = "Anything a build, a Worker or a browser can see, and any migration";
/** npm failing its first `fails` calls; sleep only recorded. */
const fakes = (fails: number) => ({
  npm: `n=$(wc -l < "$(dirname "$0")/../npm.calls"); [ "$n" -gt ${String(fails)} ]`,
  sleep: "true",
});

describe("the registry signatures step", () => {
  // npm now and then fails it with EMISSINGSIGNATUREKEY, a registry blip that a later try clears. On 28 September
  // 2026 a second try 15 seconds on failed three runs in a row.
  it("passes on the first try that verifies, half a minute after the one before", () => {
    const ran = runStep(signatures, fakes(2));
    expect(ran.status).toBe(0);
    expect(ran.calls.npm).toEqual(["audit signatures", "audit signatures", "audit signatures"]);
    expect(ran.calls.sleep).toEqual(["30", "30"]);
  });

  it("fails the step once four tries have failed, waiting after none but the first three", () => {
    const ran = runStep(signatures, fakes(4));
    expect(ran.status).toBe(1);
    expect(ran.calls.npm).toHaveLength(4);
    expect(ran.calls.sleep).toEqual(["30", "30", "30"]);
    expect(signatures["continue-on-error"]).toBeUndefined();
  });

  // npm's signature check fails for days at a time, so it runs only where a package comes in: a signature is
  // verified when a lockfile brings the package in, and the lockfile's integrity hash holds every later install to
  // those bytes.
  it("runs when a pull request changes a package.json, the lockfile or the audit, and only then", () => {
    expect(signatures.if).toBe("needs.changes.outputs.dependencies == 'true'");
    expect(jobOf(CI, "changes").outputs?.dependencies).toBe("${{ steps.filter.outputs.dependencies }}");
    const filter = stepOf(jobOf(CI, "changes"), FILTER);
    expect(filter.id).toBe("filter");
    const changed = (files: string[]) =>
      runStep(filter, { git: `printf '%s\\n' ${files.map((file) => `'${file}'`).join(" ")}` }, { BASE: "origin/main" })
        .outputs.dependencies;
    expect(changed(["src/app.ts", "apps/app/package.json"])).toBe("true");
    expect(changed(["package-lock.json"])).toBe("true");
    expect(changed(["scripts/ci/audit.ts"])).toBe("true");
    expect(changed(["scripts/lib/audit.ts"])).toBe("true");
    expect(changed(["src/app.ts", "docs/runbook.md", "scripts/lib/audit-log.ts"])).not.toBe("true");
  });
});

describe("what a pull request changed", () => {
  it("runs the browser's checks for a change to the library page's pictures alone, and not for other reading", () => {
    const filter = stepOf(jobOf(CI, "changes"), FILTER);
    const code = (files: readonly string[]) =>
      runStep(filter, { git: `printf '%s\\n' ${files.map((file) => `'${file}'`).join(" ")}` }, { BASE: "origin/main" })
        .outputs.code;
    expect(code(["docs/fidelity/kit/app-buttons.png"])).toBe("true");
    expect(code(["docs/runbook.md", "docs/fidelity/kit/app-buttons.png"])).toBe("true");
    expect(code(["docs/runbook.md", "docs/fidelity/README.md"])).toBe("false");
  });
});

describe("the migrated local D1, kept between runs", () => {
  const ACTION = "./.github/actions/local-d1";
  const action = parse(readFileSync(`${ACTION}/action.yml`, "utf8")) as { runs: Job };
  const steps = action.runs.steps ?? [];
  const cached = (kind: string) => steps.findIndex((step) => step.uses?.startsWith(`actions/cache/${kind}@`) === true);

  // Saved at a job's end, the database would hold what the job's tests wrote, and every later run would start from it.
  it("is saved as soon as it is migrated, before any test writes to it", () => {
    const migrate = steps.findIndex((step) => step.run?.startsWith("node scripts/ci/local-database.ts && ") === true);
    expect(cached("restore")).toBeGreaterThan(-1);
    expect(migrate).toBe(cached("restore") + 1);
    expect(cached("save")).toBe(migrate + 1);
    expect(steps.filter((step) => step.uses?.startsWith("actions/cache@") === true)).toEqual([]);
    for (const place of [migrate, cached("save")]) {
      expect(steps[place]?.if).toBe("steps.d1.outputs.cache-hit != 'true'");
    }
  });

  it("is found under the hash of all that makes it, and under nothing else", () => {
    const restore = steps[cached("restore")];
    const makers = [
      "migrations/**",
      ".github/actions/local-d1/action.yml",
      "scripts/ci/local-database.ts",
      "scripts/lib/local-database.ts",
      "scripts/lib/jsonc.ts",
      "scripts/release/mark-database.ts",
      "src/config/environments.ts",
      "wrangler.jsonc",
      "package.json",
      "package-lock.json",
    ];
    for (const file of makers) expect(restore?.with?.key).toContain(`'${file}'`);
    expect(restore?.with?.["restore-keys"]).toBeUndefined();
    expect(steps[cached("save")]?.with).toEqual({
      path: restore?.with?.path,
      key: "${{ steps.d1.outputs.cache-primary-key }}",
    });
  });

  // The hash of the files is the same for a migration only given another number, and the database is not.
  it("is not found once a migration has another name", () => {
    const key = String(steps[cached("restore")]?.with?.key);
    expect(key).toContain("${{ steps.names.outputs.hash }}");
    const names = steps.find((step) => step.id === "names");
    const hashOf = (...files: string[]) =>
      runStep({ run: `mkdir migrations && touch ${files.join(" ")}\n${names?.run ?? ""}` }, {}).outputs.hash;
    const before = hashOf("migrations/0001_people.sql", "migrations/0091_words.sql");
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOf("migrations/0001_people.sql", "migrations/0091_words.sql")).toBe(before);
    expect(hashOf("migrations/0001_people.sql", "migrations/0092_words.sql")).not.toBe(before);
  });

  // A pull request's run reads main's cache as well as its own. The nightly run is what always fills main's: a staging
  // deploy runs these jobs only where no pull request passed them on the same files.
  it("is how every browser job gets its database, the nightly run on main among them", () => {
    const users = WORKFLOW_FILES.flatMap((file) =>
      allSteps(workflow(file)).flatMap(({ job, step }) => (step.uses === ACTION ? [`${file} ${job}`] : [])),
    );
    expect(users).toEqual(["ci.yml browser", "nightly-browser.yml browser"]);
    const byHand = WORKFLOW_FILES.flatMap((file) => allSteps(workflow(file))).filter(
      ({ step }) => step.run?.includes("db:local") === true,
    );
    expect(byHand).toEqual([]);
  });

  // The browser tests' database is not made by the command production is migrated with, so one job always runs that
  // command, on an empty database, and compares the two before anything writes to it.
  it("is held to what a release's own command leaves, in the smoke job", () => {
    const steps = jobOf(CI, "smoke").steps ?? [];
    const place = (part: string) => steps.findIndex((step) => step.run?.includes(part) === true);
    const release = allSteps(workflow("deploy-production.yml")).map(({ step }) => step.run ?? "");
    const command = "node node_modules/wrangler/bin/wrangler.js d1 migrations apply";
    expect(release.some((run) => run.includes(command))).toBe(true);
    const apply = place(`${command} DB --local`);
    expect(apply).toBeGreaterThan(-1);
    expect(place("scripts/ci/local-database.ts --check")).toBe(apply + 1);
    expect(place("mark-database.ts")).toBe(apply + 2);
    for (const step of steps.slice(0, apply + 2)) {
      expect(step.if).toBeUndefined();
      expect(step["continue-on-error"]).toBeUndefined();
      expect(step.uses ?? "").not.toContain("cache");
    }
  });
});

describe("the review gate", () => {
  const gate = stepOf(jobOf(workflow("review-gate.yml"), "review"), "The head commit's review status");
  /** GitHub answering each state in turn, the last one from then on; each look at the clock is a minute later. */
  const look = (states: string[], event = "pull_request") =>
    runStep(
      gate,
      {
        gh: `n=$(wc -l < "$(dirname "$0")/../gh.calls"); states=(${states.join(" ")})
state=\${states[$((n - 1))]:-${states.at(-1) ?? ""}}; [ "$state" = down ] && exit 1; echo "$state"`,
        date: `echo $(( 60 * $(wc -l < "$(dirname "$0")/../date.calls") ))`,
        sleep: "true",
      },
      { EVENT: event, SHA: "abc", REPO: "o/r", CONTEXT: "claude-review", WAIT: "3", GITHUB_RUN_ID: "7" },
    );

  it("passes a head its review passed, also one whose status comes a moment after the push", () => {
    expect(look(["success"]).status).toBe(0);
    const late = look(["missing", "missing", "success"]);
    expect(late.status).toBe(0);
    expect(late.calls.gh).toHaveLength(3);
    // GitHub answers with the newest first; the claude-review ones alone are read, and the newest of them counts.
    expect(late.calls.gh?.[0]).toBe(
      'api repos/o/r/commits/abc/statuses --jq [.[] | select(.context == "claude-review")][0].state // "missing"',
    );
  });

  it("asks again when GitHub drops the read", () => {
    expect(look(["down", "success"]).status).toBe(0);
    expect(look(["down"]).status).toBe(1);
  });

  // A status starts no run of its own, so one posted after the wait needs the failed run run again.
  it("fails a head whose review failed, at once, and one with no review once the wait is over, saying how to go on", () => {
    const failed = look(["failure"]);
    expect(failed.status).toBe(1);
    expect(failed.calls.gh).toHaveLength(1);
    const never = look(["missing"]);
    expect(never.status).toBe(1);
    expect(never.calls.gh).toHaveLength(3);
    expect(never.output).toContain("run /review");
    expect(never.output).toContain("gh run rerun 7 --failed");
  });

  it("passes a run with no pull request, as a staging deploy's, without asking", () => {
    const deploy = look(["missing"], "workflow_dispatch");
    expect(deploy.status).toBe(0);
    expect(deploy.calls.gh).toEqual([]);
  });

  // GitHub skips every job behind a skipped one, however far behind, so a review skipped on a staging deploy would
  // skip all of its checks, which the gates read as nothing to check.
  it("is ahead of every job in ci.yml, and is never itself skipped", () => {
    expect(jobOf(CI, "review").if).toBeUndefined();
    expect(needsOf(jobOf(CI, "changes"))).toEqual(["review"]);
    expect(jobOf(CI, "changes").if).toBeUndefined();
    const others = Object.entries(CI.jobs).filter(([key]) => key !== "review" && key !== "changes");
    for (const [key, job] of others) expect(needsOf(job), key).toContain("changes");
  });

  // main's branch rules require the full suite alone of CI's jobs: one it did not wait on could fail and still merge.
  it("holds the full suite, the check a merge needs, to every other job in ci.yml", () => {
    const full = jobOf(CI, "full-suite");
    const others = Object.keys(CI.jobs).filter((key) => key !== "full-suite" && key !== "checks");
    expect(needsOf(full).sort()).toEqual(others.sort());
    const read = (full.steps ?? []).flatMap((step) => Object.values(step.env ?? {})).join("\n");
    for (const key of others) expect(read, key).toContain(`\${{ needs.${key}.result }}`);
  });

  it("fails the full suite when the review or `what changed` did not pass", () => {
    const full = jobOf(CI, "full-suite");
    // A skipped job reads as a pass to the branch rules, so it runs whatever became of the others, or of the run.
    expect(full.if).toBe("${{ always() }}");
    const step = stepOf(full, "The review passed, and what changed was read");
    expect(step.env).toEqual({
      REVIEW: "${{ needs.review.result }}",
      CHANGES: "${{ needs.changes.result }}",
    });
    const answer = (REVIEW: string, CHANGES: string) => runStep(step, {}, { REVIEW, CHANGES }).status;
    expect(answer("success", "success")).toBe(0);
    expect(answer("failure", "skipped")).toBe(1);
    expect(answer("skipped", "success")).toBe(1);
    expect(answer("success", "failure")).toBe(1);
    expect(answer("cancelled", "cancelled")).toBe(1);
  });
});

// GitHub refuses to start a workflow that calls another whose job asks for a permission the calling job does not hold,
// and a deploy that cannot start is found only by deploying.
describe("a workflow that calls another", () => {
  const LOCAL = "./.github/workflows/";
  const RANK = { none: 0, read: 1, write: 2 } as Record<string, number>;
  type Permissions = Job["permissions"];
  const asks = (permissions: Permissions) => (typeof permissions === "object" ? Object.entries(permissions) : []);

  /** Each permission a job the workflow runs, or one it calls in turn, asks for beyond what its caller holds. */
  function beyond(file: string, held: Permissions): string[] {
    const flow = workflow(file);
    return Object.entries(flow.jobs).flatMap(([key, job]) => {
      const wanted = job.permissions ?? flow.permissions;
      const over = asks(wanted).filter(([scope, level]) => {
        const has = typeof held === "object" ? held[scope] : undefined;
        return (RANK[level] ?? 0) > (RANK[has ?? "none"] ?? 0);
      });
      const called = job.uses?.startsWith(LOCAL) === true ? beyond(job.uses.slice(LOCAL.length), wanted) : [];
      return [...over.map(([scope, level]) => `${file} ${key}: ${scope} ${level}`), ...called];
    });
  }

  const calls = WORKFLOW_FILES.flatMap((file) => {
    const flow = workflow(file);
    return Object.entries(flow.jobs).flatMap(([key, job]) =>
      job.uses?.startsWith(LOCAL) === true
        ? [{ file, key, called: job.uses.slice(LOCAL.length), held: job.permissions ?? flow.permissions }]
        : [],
    );
  });

  it("is found, the staging deploy's call of ci.yml among them", () => {
    expect(calls).toContainEqual(expect.objectContaining({ file: "deploy-staging.yml", called: "ci.yml" }));
  });

  it.each(calls)("holds in $file's $key job every permission $called asks for", ({ called, held }) => {
    expect(beyond(called, held)).toEqual([]);
  });
});

// A part left out of the matrix, or a count that is not its length, would leave some of the tests unrun.
describe("the unit tests", () => {
  it("run in as many parts as the matrix has, each part by its own number", () => {
    const job = jobOf(CI, "unit");
    const parts = job.strategy?.matrix?.shard as number[];
    expect(parts).toEqual(parts.map((_, place) => place + 1));
    const count = String(parts.length);
    expect(job.name).toBe(`unit tests (\${{ matrix.shard }} of ${count})`);
    const step = stepOf(job, "Unit and contract tests, this part, its coverage kept for the merge");
    expect(step.run).toBe(`npx vitest run --coverage --shard=\${{ matrix.shard }}/${count}`);
  });
});

describe("the deployed code's tests on a branch's migrations", () => {
  const PART = "The base branch's Worker tests, on this branch's migrations";

  it("run in as many parts as the matrix has, each part by its own number", () => {
    const job = jobOf(CI, "old-code-on-new-schema");
    const parts = job.strategy?.matrix?.shard as number[];
    expect(parts).toEqual(parts.map((_, place) => place + 1));
    const step = stepOf(job, PART);
    expect(step.env?.SHARD).toBe(`\${{ matrix.shard }}/${String(parts.length)}`);
    const ran = runStep(step, { node: "true" }, { BASE: "origin/main", SHARD: "2/3" });
    expect(ran.calls.node).toEqual(["scripts/ci/old-code-on-new-schema.ts --base origin/main --shard 2/3"]);
  });

  // vitest cuts the list of files by place, so a part that read a later main than another could leave a file to neither.
  it("all test the same commit of the base branch, read once", () => {
    expect(stepOf(jobOf(CI, "old-code-on-new-schema"), PART).env?.BASE).toBe("${{ needs.changes.outputs.base }}");
    const filter = stepOf(jobOf(CI, "changes"), FILTER);
    const git = `case "$*" in "rev-parse origin/main") echo 0a1b2c ;; esac`;
    expect(runStep(filter, { git }, { BASE: "origin/main" }).outputs.base).toBe("0a1b2c");
  });
});

// The repository is public: a self-hosted runner would run a fork's pull request on the machine it lives on.
describe("where every workflow runs", () => {
  it.each(WORKFLOW_FILES)(
    "is GitHub's own runners in %s, named in each job, with no variable that could move it",
    (file) => {
      const jobs = Object.values(workflow(file).jobs);
      expect(jobs.length).toBeGreaterThan(0);
      for (const job of jobs) {
        // A job that calls a reusable workflow runs where that workflow's own jobs say. A job may name an Ubuntu
        // release when ubuntu-latest moves on before a tool it runs does.
        if (job.uses === undefined) expect(job["runs-on"]).toMatch(/^ubuntu-(latest|\d{2}\.04)$/);
      }
    },
  );
});
