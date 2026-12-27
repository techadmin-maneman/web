// Merges the pull request a CI run checked, if it should merge itself (scripts/lib/auto-merge.ts), and then starts the
// staging deploy: a merge made with the workflow's own token starts no workflow by its push. The run is named where its
// end is what asks; where the review or the label asks, the commit is, and the run is the newest on it.
//
//   GITHUB_TOKEN=… node scripts/ci/auto-merge.ts --repository owner/repo --run <ci run id>
//   GITHUB_TOKEN=… node scripts/ci/auto-merge.ts --repository owner/repo --commit <sha>

import { parseArgs } from "node:util";
import { mergeVerdict, REVIEW_STATUS } from "../lib/auto-merge.ts";

const { values } = parseArgs({
  options: { repository: { type: "string" }, run: { type: "string" }, commit: { type: "string" } },
});
const repository = values.repository ?? "";
const runId = values.run ?? "";
const commit = values.commit ?? "";
/** GitHub's own address, which every runner names. */
const api = process.env.GITHUB_API_URL ?? "https://api.github.com";
const token = process.env.GITHUB_TOKEN ?? "";

async function github(method: string, path: string, body?: object): Promise<unknown> {
  const response = await fetch(`${api}/repos/${repository}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)} for ${method} ${path}`);
  return response.status === 204 ? null : response.json();
}

interface RunAnswer {
  id: number;
  conclusion: string | null;
  head_sha: string;
  head_repository: { full_name: string } | null;
  pull_requests: { number: number; base: { ref: string; repo: { url: string } } }[];
}
interface JobsAnswer {
  jobs: { name: string; conclusion: string | null }[];
}
interface StatusesAnswer {
  statuses: { context: string; state: string }[];
}
interface PullAnswer {
  number: number;
  title: string;
  state: string;
  draft: boolean;
  head: { sha: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { full_name: string } };
  user: { login: string } | null;
  author_association: string;
  labels: { name: string }[];
}
interface FileAnswer {
  filename: string;
  previous_filename?: string;
}

const FILES_PER_PAGE = 100;

/** Every path the pull request changes, a page at a time; a renamed file counts under its old path too. */
async function changedFiles(number: number): Promise<string[]> {
  const files: string[] = [];
  for (let page = 1; ; page += 1) {
    const answer = (await github(
      "GET",
      `/pulls/${String(number)}/files?per_page=${String(FILES_PER_PAGE)}&page=${String(page)}`,
    )) as FileAnswer[];
    for (const file of answer) {
      files.push(file.filename);
      if (file.previous_filename !== undefined) files.push(file.previous_filename);
    }
    if (answer.length < FILES_PER_PAGE) return files;
  }
}

/** The newest run of ci on the commit, whatever became of it; a fork's, which can share the commit, never counts. */
async function newestRun(): Promise<RunAnswer | undefined> {
  const path = `/actions/workflows/ci.yml/runs?head_sha=${commit}&event=pull_request&per_page=100`;
  for (let page = 1; ; page += 1) {
    const { workflow_runs: runs } = (await github("GET", `${path}&page=${String(page)}`)) as {
      workflow_runs: RunAnswer[];
    };
    const own = runs.filter((run) => run.head_repository?.full_name === repository);
    if (own.length > 0 || runs.length < 100) return own.sort((a, b) => b.id - a.id)[0];
  }
}

const run = runId === "" ? await newestRun() : ((await github("GET", `/actions/runs/${runId}`)) as RunAnswer);
// A branch may ask to merge into several, a fork of ours among them, whose numbers are not ours.
const ours = (run?.pull_requests ?? []).filter(({ base }) => base.repo.url === `${api}/repos/${repository}`);
const first = ours.find(({ base }) => base.ref === "main") ?? ours[0];
if (run === undefined || first === undefined) {
  console.log("no run of ci on a pull request: nothing to merge");
  process.exit(0);
}
const jobs = (await github("GET", `/actions/runs/${String(run.id)}/jobs?per_page=100`)) as JobsAnswer;
const pull = (await github("GET", `/pulls/${String(first.number)}`)) as PullAnswer;
// GitHub answers with the newest status of each name.
const { statuses } = (await github("GET", `/commits/${pull.head.sha}/status?per_page=100`)) as StatusesAnswer;
const files = await changedFiles(pull.number);

const verdict = mergeVerdict(
  {
    number: pull.number,
    state: pull.state,
    draft: pull.draft,
    headSha: pull.head.sha,
    review: statuses.find((status) => status.context === REVIEW_STATUS)?.state ?? null,
    headRepository: pull.head.repo?.full_name ?? null,
    baseRepository: pull.base.repo.full_name,
    base: pull.base.ref,
    author: { login: pull.user?.login ?? "", association: pull.author_association },
    labels: pull.labels.map((label) => label.name),
    files,
  },
  { conclusion: run.conclusion, headSha: run.head_sha, jobs: jobs.jobs },
);
if (!verdict.merge) {
  console.log(`#${String(pull.number)} stays open: ${verdict.reason}`);
  process.exit(0);
}

const merged = await fetch(`${api}/repos/${repository}/pulls/${String(pull.number)}/merge`, {
  method: "PUT",
  headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
  body: JSON.stringify({
    merge_method: "squash",
    sha: pull.head.sha,
    commit_title: `${pull.title} (#${String(pull.number)})`,
  }),
});
// 405: GitHub cannot merge it as it stands, most often a conflict with main, which only a new push can settle.
if (merged.status === 405) {
  console.log(`#${String(pull.number)} is not mergeable as it stands: merge main into it`);
  process.exit(0);
}
if (!merged.ok) throw new Error(`HTTP ${String(merged.status)} merging #${String(pull.number)}`);
await github("POST", "/actions/workflows/deploy-staging.yml/dispatches", { ref: "main" });
console.log(`#${String(pull.number)} merged, and the staging deploy started`);
