// The checks, the review and the label come in any order, and the last of them merges the pull request
// (.github/workflows/auto-merge.yml, scripts/ci/auto-merge.ts). Each test sends the workflow the events GitHub would,
// asks the workflow's own condition whether its job starts, and runs the job's own script against a GitHub made here,
// which merges whatever it is asked to: what holds a merge back is the script alone, never the branch rules.

import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { FULL_SUITE_JOB } from "../../../scripts/lib/already-checked.ts";
import { jobOf, stepOf, workflow } from "./workflows.ts";

const REPOSITORY = "o/r";
const JOB = jobOf(workflow("auto-merge.yml"), "merge");
const HEARD = jobOf(workflow("label-heard.yml"), "heard");
const STEP = stepOf(JOB, "Merge the pull request if it should merge itself, and deploy the merge to staging");

interface Run {
  id: number;
  sha: string;
  conclusion: string | null;
  /** The full suite's own conclusion. */
  suite: string | null;
  repository: string;
  /** The pull requests GitHub names on it, and where each would merge. */
  pulls: { number: number; into: string; repository: string }[];
}
type Payload = Record<string, unknown>;

/** What GitHub holds: one pull request, #7, of head "a" unless a test says otherwise. */
const fresh = () => ({
  head: "a",
  headRepository: REPOSITORY,
  base: "main",
  author: { login: "o", association: "OWNER" },
  state: "open",
  labels: [] as string[],
  files: ["src/domain/booking/availability.ts"],
  runs: [] as Run[],
  /** Each status posted, the newest last. */
  statuses: [] as { sha: string; context: string; state: string }[],
  merged: [] as string[],
  deploys: 0,
  /** Run as the script asks for the merge, as a push at that moment would. */
  beforeMerge: undefined as (() => void) | undefined,
});
let hub = fresh();
let server: Server | undefined;

function answer(method: string, url: URL, body: string): { status: number; json?: unknown } {
  const path = url.pathname.replace(`/repos/${REPOSITORY}`, "");
  const run = (each: Run) => ({
    id: each.id,
    conclusion: each.conclusion,
    head_sha: each.sha,
    head_repository: { full_name: each.repository },
    // GitHub names no pull request on a fork's run.
    pull_requests: (each.repository === REPOSITORY ? each.pulls : []).map(({ number, into, repository }) => ({
      number,
      base: { ref: into, repo: { url: `http://${url.host}/repos/${repository}` } },
    })),
  });
  const [, id, jobs] = /^\/actions\/runs\/(\d+)(\/jobs)?$/.exec(path) ?? [];
  const found = hub.runs.find((each) => String(each.id) === id);
  if (found !== undefined) {
    const suite = { name: FULL_SUITE_JOB, conclusion: found.suite };
    return { status: 200, json: jobs === undefined ? run(found) : { jobs: [suite] } };
  }
  const [, sha] = /^\/commits\/(\w+)\/status$/.exec(path) ?? [];
  if (sha !== undefined) {
    const newest = new Map(hub.statuses.filter((each) => each.sha === sha).map((each) => [each.context, each]));
    return { status: 200, json: { statuses: [...newest.values()] } };
  }
  switch (`${method} ${path}`) {
    case "GET /actions/workflows/ci.yml/runs": {
      // The newest first, a page at a time, as GitHub gives them.
      const [long, page] = ["per_page", "page"].map((name) => Number(url.searchParams.get(name) ?? 1));
      const all = hub.runs.filter((each) => each.sha === url.searchParams.get("head_sha")).toReversed();
      const from = ((page ?? 1) - 1) * (long ?? 1);
      return { status: 200, json: { workflow_runs: all.slice(from, from + (long ?? 1)).map(run) } };
    }
    case "GET /pulls/7":
      return {
        status: 200,
        json: {
          number: 7,
          title: "ops: a change",
          state: hub.state,
          draft: false,
          head: { sha: hub.head, repo: { full_name: hub.headRepository } },
          base: { ref: hub.base, repo: { full_name: REPOSITORY } },
          user: { login: hub.author.login },
          author_association: hub.author.association,
          labels: hub.labels.map((name) => ({ name })),
        },
      };
    case "GET /pulls/7/files":
      return { status: 200, json: hub.files.map((filename) => ({ filename })) };
    case "PUT /pulls/7/merge": {
      hub.beforeMerge?.();
      if (hub.state !== "open") return { status: 405, json: {} };
      const { sha: asked } = JSON.parse(body) as { sha: string };
      if (asked !== hub.head) return { status: 409, json: {} };
      hub.state = "closed";
      hub.merged.push(asked);
      return { status: 200, json: {} };
    }
    case "POST /actions/workflows/deploy-staging.yml/dispatches":
      hub.deploys += 1;
      return { status: 204 };
    default:
      return { status: 404, json: {} };
  }
}

async function address(): Promise<string> {
  server ??= createServer((request, response) => {
    let body = "";
    request.on("data", (part: Buffer) => (body += part.toString()));
    request.on("end", () => {
      const { status, json } = answer(
        request.method ?? "",
        new URL(request.url ?? "", `http://${request.headers.host ?? ""}`),
        body,
      );
      response.writeHead(status, { "content-type": "application/json" });
      response.end(json === undefined ? undefined : JSON.stringify(json));
    });
  }).listen(0, "127.0.0.1");
  if (!server.listening) await new Promise((resolve) => server?.once("listening", resolve));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

afterEach(() => {
  server?.close();
  server = undefined;
  hub = fresh();
});

/** What a name or a quoted text in one of the workflow's expressions stands for, "" where the event has none. */
function valueOf(term: string, github: Payload): string {
  const text = term.trim();
  if (text.startsWith("'")) return text.slice(1, -1);
  let value: unknown = { github };
  for (const key of text.split(".")) value = (value as Payload | undefined)?.[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}
const isSame = (test: string, github: Payload): boolean => {
  const [left = "", right = ""] = test.split("==");
  return valueOf(left, github) === valueOf(right, github);
};
/** The first of `a || b == c && d` that is something, in each `${{ }}` of a text. */
const filled = (text: string, github: Payload) =>
  text.replace(/\$\{\{(.+?)\}\}/g, (_, inner: string) => {
    const each = inner.split("||").map((term) => {
      const tests = term.split("&&");
      const value = tests.pop() ?? "";
      return tests.every((test) => isSame(test, github)) ? valueOf(value, github) : "";
    });
    return each.find((value) => value !== "") ?? "";
  });

/** Whether the job starts for the event: its condition is `(a == b && …) || (…)`. */
const starts = (github: Payload, job = JOB) =>
  (job.if ?? "").split("||").some((group) =>
    group
      .replace(/[()]/g, "")
      .split("&&")
      .every((test) => isSame(test, github)),
  );

/** Sends the workflow an event: what its job said, or null where it never started. */
async function send(name: string, event: Payload): Promise<string | null> {
  const github = { event_name: name, repository: REPOSITORY, token: "t", event };
  if (!starts(github)) return null;
  const env = Object.fromEntries(Object.entries(STEP.env ?? {}).map(([key, value]) => [key, filled(value, github)]));
  expect(STEP.run).toBe(
    'node scripts/ci/auto-merge.ts --repository "$GITHUB_REPOSITORY" --run "$RUN_ID" --commit "$COMMIT"',
  );
  const { RUN_ID = "", COMMIT = "" } = env;
  const args = ["scripts/ci/auto-merge.ts", "--repository", REPOSITORY, "--run", RUN_ID, "--commit", COMMIT];
  const ran = await promisify(execFile)(process.execPath, args, {
    env: { ...process.env, ...env, GITHUB_API_URL: await address() },
  });
  return ran.stdout;
}

/** A run of ci begins on the commit, the newest there is; it is still going until `ends`. */
function begins(sha = hub.head, repository = REPOSITORY): Run {
  const pulls = [{ number: 7, into: hub.base, repository: REPOSITORY }];
  const run: Run = { id: 100 + hub.runs.length, sha, conclusion: null, suite: null, repository, pulls };
  hub.runs.push(run);
  return run;
}
function ends(run: Run, conclusion = "success"): Promise<string | null> {
  run.conclusion = conclusion;
  run.suite = conclusion;
  return send("workflow_run", {
    workflow_run: {
      id: run.id,
      name: "ci",
      event: "pull_request",
      conclusion,
      head_sha: run.sha,
      head_repository: { full_name: run.repository },
    },
  });
}
function status(state = "success", context = "claude-review", sha = hub.head): Promise<string | null> {
  hub.statuses.push({ sha, context, state });
  return send("status", { sha, context, state });
}
function label(name = "reviewed"): Promise<string | null> {
  hub.labels.push(name);
  const event = { label: { name }, pull_request: { head: { sha: hub.head, repo: { full_name: hub.headRepository } } } };
  // GitHub ends a run whose only job never started as skipped.
  const conclusion = starts({ event_name: "pull_request", repository: REPOSITORY, event }, HEARD)
    ? "success"
    : "skipped";
  return send("workflow_run", {
    workflow_run: {
      ...{ id: 900, name: "label-heard", event: "pull_request", conclusion },
      ...{ head_sha: hub.head, head_repository: { full_name: hub.headRepository } },
    },
  });
}

const EVENTS = { checks: () => ends(hub.runs[0] ?? begins()), review: () => status(), label: () => label() };
type Name = keyof typeof EVENTS;
const orders = (names: readonly Name[]): Name[][] =>
  names.length < 2
    ? [[...names]]
    : names.flatMap((first) => orders(names.filter((each) => each !== first)).map((rest) => [first, ...rest]));
const MONEY = ["src/domain/money/refunds.ts"];

it("finds our run behind more of a fork's on the same commit than a page holds", async () => {
  await ends(begins());
  for (let nth = 0; nth < 100; nth += 1) begins(hub.head, "stranger/web");
  await status();
  expect(hub.merged).toEqual([hub.head]);
});

it.each([
  ["into another branch", { number: 6, into: "plan/other", repository: REPOSITORY }],
  ["into a fork's main", { number: 6, into: "main", repository: "stranger/r" }],
])("takes ours into main where the run names one %s first", async (_what, other) => {
  const run = begins();
  run.pulls.unshift(other);
  await status();
  await ends(run);
  expect(hub.merged).toEqual([hub.head]);
});

it("merges nothing where a run names a fork's alone", async () => {
  const run = begins();
  run.pulls = [{ number: 7, into: "main", repository: "stranger/r" }];
  await status();
  expect(await ends(run)).toContain("no run of ci on a pull request");
  expect(hub.merged).toEqual([]);
});

describe("the last of the checks, the review and the label", () => {
  it.each(orders(["checks", "review"]))("merges where no label is needed: %s, then %s", async (...order) => {
    begins();
    for (const name of order) {
      expect(hub.merged, name).toEqual([]);
      await EVENTS[name]();
    }
    expect([hub.merged, hub.deploys]).toEqual([["a"], 1]);
  });

  it.each(orders(["checks", "review", "label"]))("merges what needs one: %s, %s, then %s", async (...order) => {
    hub.files = MONEY;
    begins();
    for (const name of order) {
      expect(hub.merged, name).toEqual([]);
      await EVENTS[name]();
    }
    expect([hub.merged, hub.deploys]).toEqual([["a"], 1]);
    // One more of any of them finds it merged.
    for (const name of order) await EVENTS[name]();
    expect([hub.merged, hub.deploys]).toEqual([["a"], 1]);
  });

  it("says what each of the others still waits for", async () => {
    hub.files = MONEY;
    const run = begins();
    expect(await status()).toContain("its checks have not ended");
    expect(await ends(run)).toContain("waits for the reviewed label");
    expect(await label()).toContain("#7 merged, and the staging deploy started");
  });
});

describe("two that come at once", () => {
  it("wait in one queue for each commit, whichever they are, and an event that starts nothing never joins it", () => {
    const { group = "", "cancel-in-progress": cancels } = JOB.concurrency ?? {};
    const events = [{ workflow_run: { head_sha: "a" } }, { sha: "a" }];
    for (const event of events) expect(filled(group, { event })).toBe("auto-merge-a");
    expect(filled(group, { event: { sha: "b" } })).toBe("auto-merge-b");
    expect(cancels).toBe(false);
    expect(workflow("auto-merge.yml")).not.toHaveProperty("concurrency");
  });

  it("merge it once, even side by side", async () => {
    const run = begins();
    run.conclusion = run.suite = "success";
    hub.statuses.push({ sha: "a", context: "claude-review", state: "success" });
    await Promise.all([ends(run), status()]);
    expect([hub.merged, hub.deploys]).toEqual([["a"], 1]);
  });
});

describe("a pull request that stays open", () => {
  it("has no review", async () => {
    expect(await ends(begins())).toContain("claude-review is not there yet on its current head");
    expect(hub.merged).toEqual([]);
  });

  it("has a review that failed, before the checks ended or after one that passed", async () => {
    const run = begins();
    expect(await status("failure")).toBeNull();
    expect(await ends(run)).toContain("claude-review is failure on its current head");
    hub.files = MONEY;
    await status("success");
    expect(await status("failure")).toBeNull();
    expect(await label()).toContain("claude-review is failure");
    expect(hub.merged).toEqual([]);
  });

  it("has checks that failed, were stopped, or passed without the full suite", async () => {
    for (const conclusion of ["failure", "cancelled"]) expect(await ends(begins(), conclusion)).toBeNull();
    expect(await status()).toContain("the run did not pass");
    const run = begins();
    run.conclusion = "success";
    run.suite = "skipped";
    expect(await status()).toContain("the run did not pass the full suite");
    expect(hub.merged).toEqual([]);
  });

  it("passed once on its head, and is being checked again there", async () => {
    await ends(begins());
    begins();
    expect(await status()).toContain("its checks have not ended");
    expect(hub.merged).toEqual([]);
  });

  it("has moved on: what passed was the head before", async () => {
    const run = begins("a");
    await status("success", "claude-review", "a");
    hub.head = "b";
    expect(await ends(run)).toContain("claude-review is not there yet on its current head");
    // The new head's review, with no run on it, and then the old head's review again.
    expect(await status("success", "claude-review", "b")).toContain("no run of ci");
    expect(await status("success", "claude-review", "a")).toContain("the run was on an older head");
    expect(hub.merged).toEqual([]);
  });

  it("moves on as it is being merged", async () => {
    await status();
    hub.beforeMerge = () => (hub.head = "b");
    await expect(ends(begins("a"))).rejects.toThrow("HTTP 409 merging #7");
    expect([hub.merged, hub.deploys]).toEqual([[], 0]);
  });

  it("is a fork's, whatever passed on it and whatever label it is given", async () => {
    hub.headRepository = "someone/r";
    const run = begins("a", "someone/r");
    expect(await ends(run)).toBeNull();
    expect(await label()).toBeNull();
    expect(await status()).toContain("no run of ci");
    expect(hub.merged).toEqual([]);
  });

  // Anyone can open a pull request from a branch already pushed here, as ours are before their review.
  it("was opened by a stranger from our own branch, whatever passed on it", async () => {
    for (const association of ["NONE", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR"]) {
      hub.author = { login: "someone", association };
      const said = await ends(begins());
      expect(said, association).toContain("somebody who cannot write to this repository opened it");
    }
    expect(await status()).toContain("somebody who cannot write to this repository opened it");
    expect(hub.merged).toEqual([]);
  });

  it("asks to merge into another branch than main, which the branch rules do not hold", async () => {
    hub.base = "plan/other";
    await status();
    expect(await ends(begins())).toContain("it asks to merge into another branch than main");
    expect(hub.merged).toEqual([]);
  });

  it("is given another label, or a status of another name", async () => {
    await ends(begins());
    expect(await label("dependencies")).toBeNull();
    expect(await status("success", "coverage")).toBeNull();
    expect(await status("pending")).toBeNull();
    expect(hub.merged).toEqual([]);
  });
});

it("merges Renovate's update once it is labelled, though Renovate is no one who can write here", async () => {
  hub.author = { login: "renovate[bot]", association: "CONTRIBUTOR" };
  hub.labels = ["dependencies"];
  hub.files = ["package.json"];
  await ends(begins());
  expect(await status()).toContain("it updates dependencies and waits for the reviewed label");
  await label();
  expect(hub.merged).toEqual(["a"]);
});

it("never takes a fork's run on the same commit for the pull request's own", async () => {
  const own = begins();
  own.conclusion = own.suite = "success";
  begins("a", "someone/r").conclusion = "failure";
  await status();
  expect(hub.merged).toEqual(["a"]);
});
