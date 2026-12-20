# Planning and building a change

How a one-line ask becomes a merged pull request, with each step started fresh so no session carries more than its
step needs.

## One command

Type `/master` in Claude Code in the main folder, with your asks one a line after it, or on their own when it asks. It
asks you what each one means, one question at a time, and shows you the plan for one yes. Then the workers start: one
for each pull request in the plan, two at a time, each in its own worktree (`scripts/dev/planner-workers.ts`), started
again in a fresh session when it hands over. It comes back to you when a pull request opens, merges or fails CI, when a
worker has a question, and when one has stopped or gone quiet.

A worker's pull request merges itself, once the three reviewers and CI have passed it, and goes to staging. The
exception is one that touches money or personal data, changes a `package.json`, `package-lock.json` or
`npm-shrinkwrap.json`, or changes the merge rule itself (`scripts/lib/auto-merge.ts`, `scripts/lib/already-checked.ts`,
`scripts/ci/auto-merge.ts`) or a workflow (`.github/workflows/`): it waits for your `reviewed` label (`CONTRIBUTING.md`,
"When a person must look"), and `/master` tells you when it is ready for it. To hold any other, add `hold-for-review` to
it. When one merges, the next has fallen behind `main`: `/master` sends its worker back to bring `main` in and have it
reviewed again. That takes your label off if it had one, and `/master` asks you for it again.

Closing the window does not stop a worker at once: it goes on to its next hand-over, question or pull request, then
waits, and you hear nothing until you type `/master` again, which carries on from there. To stop the workers, tell
`/master`, or run `node scripts/dev/planner-workers.ts stop ../web-pr-<n>` for each. A pull request that is open already
can still merge itself, unless it waits for your label or has fallen behind `main`: add `hold-for-review` to keep it
from merging.

The steps it runs are below; each can also be run by hand.

## Step by step

1. **Ask.** Type `/ask <the ask in a line>` in Claude Code. It reads `glossary.md`, the code map in
   `docs/start-here.md` and the code the ask touches, asks what you mean one question at a time, says the meaning back,
   and on your yes writes a ticket in `tickets/` (the shape is `ticket-template.md`; the bar is `examples/`).
2. **Plan.** Type `/planner` when the tickets for a batch are in. It groups them into pull requests, orders them by
   what each needs first, writes `PLAN.md`, and shows it to you. On your yes it commits the plan and its tickets on a
   local `plan-<date>` branch, where they stay: it is never pushed, and nothing reads the plan from `main`, whose
   `PLAN.md` holds only the shape.
3. **Build.** Type `/pr start <n>` in the main folder. It makes a git worktree for that pull request beside the main
   folder, on its own branch from `main`, and writes `HANDOFF.md` there from the plan's branch: the goal, the tickets in
   full, where to start reading and the checks to run. Open that folder in a new window and type `/pr`. The worker reads
   `HANDOFF.md` and nothing else first, builds, keeps `HANDOFF.md` current, and hands over to a fresh session before its
   context fills.
4. **Ship.** The worker, whose first commit copied its tickets from the plan's branch, moves them to `done/`, then
   reviews and opens the pull request as `.claude/rules/review-before-push.md` says. After the merge, or a close,
   `/pr done <n>` removes the worktree and, where git allows, its local branch.

`test/node/tooling/planner.test.ts` holds every ticket to the template, fails the usual ways of writing a phone
number or a price in the planner's docs (`/ask` reads for the rest), and holds every link in `PLAN.md` to a ticket
that exists, live or done. The docs-paths test fails a live ticket or one of the four skills whose paths have moved.
`HANDOFF.md` is git-ignored: it belongs to one worktree.
