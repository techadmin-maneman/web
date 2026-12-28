# 0205. The pipeline as it runs

- Status: accepted. Amended 13 December 2026: a pull request's CI waits for its review, and the branch rules require both. The unit tests run in six parts (five until 24 December 2026), the browser tests in five and the deployed code's in three, and the browser tests and the smoke take the migrated local D1 from the cache. A weekly report says how long CI takes and what is flaky. Amended 22 December 2026: a Worker test file loads the app only where its tests call it, the browser tests' local D1 is made in one go, and the smoke applies the migrations itself, as a release does. Amended 27 December 2026: the checks run beside the review instead of after it, and whichever comes last starts the merge.
- Date: 2026-10-15
- Topic: Platform
- Supersedes [0006](0006-deployment-pipeline.md), whose amendments over three weeks it brings into one page; 0006 keeps the history of how each part got here

## Context

ADR 0006 set the pipeline on 21 September 2026 and was amended in place eight times as the runner, the tiers and the merge rule changed, so today's pipeline could only be read by following a diary. This record says what runs now, and nothing of what was tried before.

## Decision

### On every push to a pull request

`.github/workflows/ci.yml` runs on GitHub's hosted runners (the repository is public, so they cost nothing; `docs/runbook/ci-runner.md`). A label starts no run of it. No job waits for the review, which goes on at the same time ("Merging"). Its jobs:

- **what changed**: which jobs this pull request's files can affect, and which checks an earlier run already passed on exactly these files (`scripts/lib/already-checked.ts`): a check passed on the same files is taken as passed, and only work done counts, never a skip.
- **static checks**: the type-check, with the generated `Env` types against `wrangler.jsonc`; lint, in six parts so no part outgrows the heap (`scripts/ci/lint.ts`), with actionlint on the workflows; formatting; the configs; migrations forward-only and unchanged against the base branch (`npm run check:migrations`); and, when what is installed changes, registry signatures.
- **unit tests**, in six parts on six runners, each keeping its coverage; then **tests**, which merges them and holds them to the floors in `vitest.config.ts`: mm-api's code and the scripts' shared modules, with floors of their own for the vendor clients and the money modules, and the front ends', each glob to its own. A Worker test file gets a database of its own and loads the app, about a thousand modules, only where its tests call it: the setup every file runs loads none of it, and a test that needs only the settings, the fakes or the clock imports them from `test/worker/basics.ts`, not `test/worker/helpers.ts` (`test/node/tooling/worker-test-imports.test.ts`).
- **deployed code on these migrations**, when a migration changed, in three parts on three runners: the base branch's Worker tests on this branch's migrations (`scripts/ci/old-code-on-new-schema.ts`), since that code runs on them until the deploy and after a rollback.
- **build**: every Worker bundled for every environment without deploying, and production's built pages opened in Chromium (`scripts/ci/production-pages.ts`).
- **browser tests**, in five parts, every project, and Lighthouse on a runner of its own against each page's budget, a page over it audited again with the slow phone's network and processor applied to the load itself, and failed only if it is over there too; Playwright tries a failed test once more, and the nightly run (`nightly-browser.yml`) fails on any test that needed it.
- **smoke (local)**: a local D1 migrated by `wrangler d1 migrations apply`, as a release migrates, with nothing left unapplied and the same database as the browser tests start from, the Workers under `wrangler dev`, the smoke suite, and a production-with-stubs Worker that must refuse to start.
- **full suite**: passes once every job above passed or was rightly skipped. It is the one job a merge and a deploy look for.

The browser tests start from a local D1 with every migration applied (`.github/actions/local-d1`). A run that brings a new migration applies them all to an empty one, with one D1 kept open for them all (`scripts/ci/local-database.ts`), since wrangler's own command starts one for each migration, and keeps the result, before a test writes to it; later runs take it from the cache, where the nightly run on main leaves it for every pull request. Each browser part makes its own builds: one job making them for all five would end later than the parts do, since every part would wait for it.

CI warns past 800 changed lines in files people wrote (`scripts/lib/pr-size.ts`); a pull request is one batch of related work (CONTRIBUTING.md, "Keep it small").

### Merging

main's branch rules (the ruleset `ci-standard`, set by `scripts/ci/apply-ruleset.ts`) take a pull request only, with `claude-review` and the full suite passed on a head that holds all of main and a linear history, and no one, an admin included, may bypass them. GitHub takes the status from anyone who can write to the repository. `claude-review` is what `/review` posts on a commit once the logic, security and UI reviewers have all passed it (`.claude/rules/review-before-push.md`). A pull request that falls behind has main merged into it and is reviewed again.

A ready pull request to main, whose branch is in this repository, merges once the full suite and the review have both passed on its current head (`.github/workflows/auto-merge.yml`, `scripts/lib/auto-merge.ts`). It must have been opened by somebody who can write to the repository, or by Renovate: the repository is public, so anyone can open one from a branch already pushed here. Whichever comes last starts it: the end of the CI run, the `claude-review` status, or the `reviewed` label where one is needed. Each reads everything again, so the order never matters, and one that finds something missing says what and leaves the pull request open. The label is heard by a workflow of its own that may do nothing (`.github/workflows/label-heard.yml`), whose end starts the job as the end of CI does, because GitHub starts no `pull_request_target` run in a public repository; the job is always main's own workflow, and checks out main's files only. One that touches money or personal data or changes the merge rule itself (`scripts/lib/auto-merge.ts`, `scripts/lib/already-checked.ts`, `scripts/ci/auto-merge.ts`) or a workflow (`.github/workflows/`), all in `SENSITIVE_PATHS`, or updates a dependency (a changed `package.json`, `package-lock.json` or `npm-shrinkwrap.json`, or the `dependencies` label), waits for the `reviewed` label, which any later push takes off (`.github/workflows/review-label.yml`); whoever lands it gives it, once they have read it through (CONTRIBUTING.md, "When a person must look"). `hold-for-review` holds any pull request. It lands squashed, one commit on main, which reverts it whole.

### Staging, on every merge

`deploy-staging.yml` calls `ci.yml` on what merged, which runs only what the merged head did not pass on the same files, and deploys only on a pass: the database's identity checked, mm-api's version uploaded with no traffic, the staging D1 migrated and marked, then every Worker's new version at 100%. The smoke suite then runs against staging through an Access service token, requiring `/api/health` to name the merged commit, and against each app's host, requiring its own app built from that commit; then every host's pages under their content security policy (`npm run smoke:csp`); then, read-only, the live triggers and buckets against the configs, and mm-api's CPU time over the last day. The words the Words page publishes reach staging's site by `site-words.yml`, which builds the commit staging runs and ships only while it still runs it.

Staging is watched hourly (`watch-staging.yml`) and its money path walked nightly (`watch-money-path.yml`). CI itself is reported on weekly, in one issue (`ci-health.yml`; `docs/runbook/ci-runner.md`, "CI's health, weekly").

### Production, by hand

`deploy-production.yml`, started with a commit SHA, once a week while the surfaces are off:

1. The commit must be on main with a successful staging run.
2. It records the version each Worker serves, checks the database's identity, uploads mm-api's new version with no traffic, then migrates and marks the database.
3. It gives the new version a share of traffic (10% by default), smokes it with `Cloudflare-Workers-Version-Overrides`, soaks it (5 minutes by default) against the old version's errors and 5xx answers, and against each route's read ceiling and the latency budgets, smokes it again, promotes it to 100% and smokes it once more. A soak that cannot judge, for too little traffic or a reading Cloudflare would not give, stops the release, unless it was started with `accept_unjudged_soak`: a promotion on the smoke checks alone is someone's decision, never the default.
4. It ships mm-site, then each app whose surface is on in production, smokes the site and every switched-on host, and opens every host's pages under their policy.

Any failure after the first change of traffic returns every Worker to the version it recorded first.

### Throughout

- **Migrations run before code and are never rolled back.** A `DROP`, `RENAME` or `DELETE` ships only as a contract step naming its ADR (`docs/migrations.md`).
- **Versions, not `wrangler deploy`**, in both environments, so staging rehearses exactly what production does, and CI never needs permission to change routes. Routes, cron schedules and queue consumers are set at bootstrap, by an operator (0004, 0010).
- **A failure tells someone.** A failed deploy pages whoever is on call (`.github/actions/page`); a failing watch or nightly run opens an issue, or adds to the open one (`.github/actions/failing-issue`).
- **The shell decides nothing.** What a deploy decides, whether a Worker is shipped and what a rollback restores, is in `scripts/release/release.ts`, with tests; `test/node/tooling/deploy-workflows.test.ts` pins what the workflows keep to.

## Consequences

- One page to read for the pipeline; 0006 stays for how each part got here.
- A change to the pipeline amends this record, in a short dated line under its status, or replaces it with another, rather than growing a diary here.
