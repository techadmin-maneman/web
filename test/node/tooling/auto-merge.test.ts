// A ready pull request from a branch of this repository merges itself once a full CI run and the review have both
// passed on its current head, unless it waits for a review (scripts/lib/auto-merge.ts).

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEPENDENCIES_LABEL,
  HOLD_LABEL,
  mergeVerdict,
  REVIEWED_LABEL,
  SENSITIVE_PATHS,
  sensitiveFiles,
  type PullRequest,
  type Run,
} from "../../../scripts/lib/auto-merge.ts";

const PULL: PullRequest = {
  number: 7,
  state: "open",
  draft: false,
  headSha: "b",
  review: "success",
  headRepository: "o/r",
  baseRepository: "o/r",
  base: "main",
  author: { login: "o", association: "OWNER" },
  labels: [],
  files: ["scripts/lib/pr-size.ts", "test/node/tooling/pr-size.test.ts"],
};
const FULL: Run = {
  conclusion: "success",
  headSha: "b",
  jobs: [
    { name: "tests (unit, contract, coverage)", conclusion: "success" },
    { name: "full suite", conclusion: "success" },
  ],
};

describe("a pull request merging itself", () => {
  it("merges a ready pull request whose full run passed on its head", () => {
    expect(mergeVerdict(PULL, FULL)).toEqual({ merge: true });
  });

  // The repository is public: anyone can open a pull request from a fork.
  it("never merges a fork's pull request, even one whose run passed and that carries the reviewed label", () => {
    const fork = { merge: false, reason: "its branch is in a fork, not this repository" };
    expect(mergeVerdict({ ...PULL, headRepository: "someone/r" }, FULL)).toEqual(fork);
    expect(mergeVerdict({ ...PULL, headRepository: "someone/r", labels: [REVIEWED_LABEL] }, FULL)).toEqual(fork);
    expect(mergeVerdict({ ...PULL, headRepository: null }, FULL)).toEqual(fork);
  });

  it("waits on a run without the full suite, a failed run, a draft, an older head, a closed pull request, or the hold label", () => {
    const withoutSuite = { ...FULL, jobs: [{ name: "full suite", conclusion: "skipped" }] };
    expect(mergeVerdict(PULL, withoutSuite)).toEqual({ merge: false, reason: "the run did not pass the full suite" });
    expect(mergeVerdict(PULL, { ...FULL, conclusion: "failure" }).merge).toBe(false);
    expect(mergeVerdict(PULL, { ...FULL, conclusion: null })).toEqual({
      merge: false,
      reason: "its checks have not ended",
    });
    expect(mergeVerdict({ ...PULL, draft: true }, FULL).merge).toBe(false);
    expect(mergeVerdict({ ...PULL, headSha: "c" }, FULL)).toEqual({
      merge: false,
      reason: "the run was on an older head",
    });
    expect(mergeVerdict({ ...PULL, state: "closed" }, FULL).merge).toBe(false);
    expect(mergeVerdict({ ...PULL, labels: [HOLD_LABEL] }, FULL)).toEqual({
      merge: false,
      reason: `it carries ${HOLD_LABEL}`,
    });
  });
});

describe("a pull request touching money or personal data", () => {
  const refunds = { ...PULL, files: ["src/domain/money/refunds.ts", "test/worker/refunds.test.ts"] };

  // The audit's case: nobody added the hold label, and the pull request merged on green.
  it("waits for the reviewed label with no label of any kind on it", () => {
    expect(mergeVerdict(refunds, FULL)).toEqual({
      merge: false,
      reason: `it touches money, personal data, the merge rule, a workflow or how the shared parts look (src/domain/money/refunds.ts) and waits for the ${REVIEWED_LABEL} label`,
    });
  });

  it.each([
    "docs/fidelity/kit/app-buttons.png",
    "e2e/kit/pictures.kit.ts",
    "playwright.kit.config.ts",
    "scripts/ci/kit-pictures.ts",
    "scripts/lib/still.ts",
    "scripts/lib/static-server.ts",
    "e2e/holds.ts",
  ])("waits for the label where %s changes: a shared part's kept picture, or what judges it", (file) => {
    const pictures = { ...PULL, files: [file] };
    expect(mergeVerdict(pictures, FULL).merge).toBe(false);
    expect(mergeVerdict({ ...pictures, labels: [REVIEWED_LABEL] }, FULL)).toEqual({ merge: true });
  });

  it("merges once it carries the reviewed label", () => {
    expect(mergeVerdict({ ...refunds, labels: [REVIEWED_LABEL] }, FULL)).toEqual({ merge: true });
  });

  it("still waits on the hold label, reviewed or not", () => {
    const held = { ...refunds, labels: [REVIEWED_LABEL, HOLD_LABEL] };
    expect(mergeVerdict(held, FULL)).toEqual({ merge: false, reason: `it carries ${HOLD_LABEL}` });
  });

  it("still waits for a full run on its current head once reviewed", () => {
    const reviewed = { ...refunds, labels: [REVIEWED_LABEL] };
    expect(mergeVerdict(reviewed, { ...FULL, headSha: "a" }).merge).toBe(false);
  });

  it("counts a migration, a provider, a consent, an erasure, health data, whether a number is checked and the merge rule", () => {
    const files = [
      "migrations/0068_example.sql",
      "src/providers/payments/razorpay.ts",
      "src/providers/books/index.ts",
      "src/policy/consents.ts",
      "src/domain/privacy/erasure.ts",
      "src/domain/clients/hair-profiles.ts",
      "src/domain/money/discount-code-uses.ts",
      "src/domain/no-shows/no-show-disputes.ts",
      "src/routes/hooks/razorpay.ts",
      "src/domain/clients/number-checked.ts",
      "src/routes/schemas/number-checked.ts",
      "src/routes/ops/client-record.ts",
      "src/domain/leads/lead-list.ts",
      "scripts/lib/auto-merge.ts",
      "scripts/lib/already-checked.ts",
      "scripts/ci/auto-merge.ts",
      ".github/workflows/auto-merge.yml",
    ];
    expect(sensitiveFiles(files)).toEqual(files);
  });

  it("counts an add-on's rules, the visit it grows and which payments count as held", () => {
    const files = ["src/policy/add-ons.ts", "src/domain/visits/add-on-grows-visit.ts", "src/config/statuses.ts"];
    expect(sensitiveFiles(files)).toEqual(files);
  });

  it("leaves out tests, the apps' screens, scripts and documentation", () => {
    const files = [
      "test/worker/refunds.test.ts",
      "apps/ops/src/refunds.ts",
      "scripts/lib/pr-size.ts",
      "docs/decisions/0006-deployment-pipeline.md",
      "src/domain/booking/availability.ts",
    ];
    expect(sensitiveFiles(files)).toEqual([]);
  });

  // A file renamed away from a sensitive path is listed under its old path as well (scripts/ci/auto-merge.ts).
  it("counts a sensitive file renamed to a path outside the list", () => {
    const renamed = ["src/domain/money-back.ts", "src/domain/money/refunds.ts"];
    expect(sensitiveFiles(renamed)).toEqual(["src/domain/money/refunds.ts"]);
  });

  // A module that reaches the payments provider moves money, wherever it sits.
  it("covers every module that imports the payments provider", () => {
    const sources = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
      .split("\n")
      .filter((file) => file.endsWith(".ts"));
    const reaching = sources.filter((file) => readFileSync(file, "utf8").includes("providers/payments/"));
    expect(reaching.length).toBeGreaterThan(3);
    expect(reaching.filter((file) => sensitiveFiles([file]).length === 0)).toEqual([]);
  });

  // The job runs what it imports with a token that can merge and label: a file left out could change the rule unread.
  it("covers everything the merge job runs", () => {
    const running = new Set(["scripts/ci/auto-merge.ts"]);
    for (const file of running)
      for (const [, path = ""] of readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g))
        running.add(join(dirname(file), path).replaceAll("\\", "/"));
    expect(running.size).toBeGreaterThan(2);
    expect([...running].filter((file) => sensitiveFiles([file]).length === 0)).toEqual([]);
  });

  // A file renamed in the code would otherwise quietly fall out of the list.
  it("lists only paths that exist", () => {
    for (const path of SENSITIVE_PATHS) {
      if (path.endsWith("/")) {
        expect(existsSync(path), path).toBe(true);
        continue;
      }
      const folder = dirname(path);
      const matches = readdirSync(folder).filter((name) => join(folder, name).replaceAll("\\", "/").startsWith(path));
      expect(matches.length, path).toBeGreaterThan(0);
    }
  });
});

describe("a push after a review", () => {
  const workflow = readFileSync(".github/workflows/review-label.yml", "utf8");

  it("takes the reviewed label off on every push to a pull request that carries it", () => {
    expect(workflow).toMatch(/pull_request:\n\s+types: \[synchronize\]/);
    expect(workflow).toContain(`contains(github.event.pull_request.labels.*.name, '${REVIEWED_LABEL}')`);
    expect(workflow).toContain(`/labels/${REVIEWED_LABEL}"`);
  });

  // A later run of ci cancels an earlier one, which must never cancel the label coming off.
  it("is a workflow of its own, with no concurrency group to be cancelled by", () => {
    expect(workflow).not.toContain("concurrency");
  });
});

// A dependency update runs code nobody here wrote, as soon as it is installed and deployed.
describe("a dependency update", () => {
  const bump = { ...PULL, labels: [DEPENDENCIES_LABEL], files: ["package.json", "package-lock.json"] };

  it("waits for the reviewed label, however small", () => {
    expect(mergeVerdict(bump, FULL)).toEqual({
      merge: false,
      reason: `it updates dependencies and waits for the ${REVIEWED_LABEL} label`,
    });
    expect(mergeVerdict({ ...bump, labels: [DEPENDENCIES_LABEL, REVIEWED_LABEL] }, FULL)).toEqual({ merge: true });
  });

  // Only Renovate labels its own: a package added by hand, or by the planner's workers, carries no label.
  it("is known by the files it changes, in any folder, with no label", () => {
    const shrinkwraps = ["npm-shrinkwrap.json", "apps/ops/npm-shrinkwrap.json"];
    for (const file of ["package.json", "package-lock.json", "apps/ops/package.json", ...shrinkwraps]) {
      const unlabelled = { ...PULL, files: [...PULL.files, file] };
      expect(mergeVerdict(unlabelled, FULL), file).toEqual({
        merge: false,
        reason: `it updates dependencies and waits for the ${REVIEWED_LABEL} label`,
      });
      expect(mergeVerdict({ ...unlabelled, labels: [REVIEWED_LABEL] }, FULL), file).toEqual({ merge: true });
    }
    expect(mergeVerdict({ ...PULL, files: ["docs/package.json.md", "my-package.json"] }, FULL)).toEqual({
      merge: true,
    });
  });

  // A labels list in renovate.json replaces the one above it, so each must name the label that holds an update back:
  // a security fix labelled "security" alone would merge and deploy itself, at any hour and with no release age.
  it("carries the label that holds it back, wherever renovate.json gives its pull requests labels", () => {
    const lists: unknown[] = [];
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (typeof value === "object" && value !== null) {
        for (const [key, inner] of Object.entries(value)) {
          if (key === "labels") lists.push(inner);
          walk(inner);
        }
      }
    };
    walk(JSON.parse(readFileSync("renovate.json", "utf8")));
    expect(lists.length).toBeGreaterThan(1);
    expect(lists.filter((list) => !Array.isArray(list) || !list.includes(DEPENDENCIES_LABEL))).toEqual([]);
  });
});
