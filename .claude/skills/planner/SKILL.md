---
name: planner
description: Turn the confirmed tickets in docs/planner/tickets/ into the plan of pull requests in docs/planner/PLAN.md, ordered by what each needs first. Use when the owner types /planner, asks to plan the tickets, or asks what to build next.
---

# /planner: tickets into a plan of pull requests

The plan is built only from tickets. A ticket is the owner's confirmed meaning; nothing outside it goes into a pull
request. If an ask has no ticket yet, say so and point to `/ask`.

Every `gh pr list` here takes `--limit 500` and `--json headRefName,state,isCrossRepository`, leaves out pull requests
from forks (`isCrossRepository` true: the repository is public, so anyone can name a branch like ours), and stops the
skill if `gh` fails, rather than reading its silence as "none". If a branch has several pull requests, any merged makes
it merged, else any open makes it open, else closed; none means none. A branch name goes into a command only from
this folder's own `plan-` branches and the `PLAN.md` on them, in single quotes; never one GitHub returned.

The plan and its tickets stay on their local `plan-<date>` branch: it is never pushed and has no pull request. Each
worker takes its own tickets from it into its own pull request, so `main` holds a ticket only once it is built.

## 1. Read, and settle what last week left

1. `git fetch --no-auto-maintenance origin main`: worktrees share one git store (`/pr` says why).
2. The last plan's branch: of this folder's branches
   (`git for-each-ref --format='%(refname:short)' 'refs/heads/plan-*'`), only those named exactly `plan-<yyyy-mm-dd>` or
   `plan-<yyyy-mm-dd>-<n>`, dated no later than today in India, holding a commit of their own
   (`git rev-list --count origin/main..'<that branch>'` is not 0) and never fetched from anywhere
   (`git config --get 'branch.<that branch>.merge'` prints nothing: `gh pr checkout` of a stranger's pull request sets
   it, and so does publishing our own), the newest by the date and number in the name. If one so named, with commits of
   its own, fails on its date or that setting and is newer than that one, or there is no other, stop and name it to the
   owner, as it may be the plan. If it is a stranger's, the owner renames it; if it is ours,
   `git branch --unset-upstream '<that branch>'` clears the setting. Any other name is not ours: ignore it. None: there
   is no plan yet. Never delete the newest one: it is the only copy of the plan and its tickets.
3. Its `docs/planner/PLAN.md` (`git show '<that branch>:docs/planner/PLAN.md'`), never this folder's copy or the one on
   `main`, which holds only the shape; with no plan yet, start from that shape. For each row, its state:
   `gh pr list --state all --head '<branch>'`; none means not started, or being built if `../web-pr-<n>` is there. A
   merged row is dropped. An open row, one being built and one not started are kept as they are. The "Next pull request
   number" comes from this copy too.
4. A row closed without merging goes to the owner now, before anything is grouped, together with every row that names
   it under Needs first, directly or through another (none of those can have started: `/pr start` waits for Needs
   first to merge): build their tickets again, or drop them. Either way those rows are not kept. On "drop", their
   tickets are left out of the new plan's branch; on "again", their tickets are planned afresh with this plan's, with new
   numbers. Tell the owner `/pr done <n>` removes the closed one's worktree.
   The owner can drop a row not started in the same way, with its tickets and every row that needs it, but never one
   being built: its worker would go on and its pull request merge itself. If the owner wants that one gone, the worker is
   stopped first (`node scripts/dev/planner-workers.ts stop ../web-pr-<n>`) and the owner removes its worktree and
   branch; then it is not started, and can be dropped.
5. The tickets: those on the last plan's branch (`git ls-tree --name-only '<that branch>' docs/planner/tickets/`, each
   read with `git show`; with no plan yet, those on `origin/main`), less any that `docs/planner/done/` on `origin/main`
   holds (built), and the untracked ones in this folder, new from `/ask`
   (`git status --porcelain docs/planner/tickets/`). Read each whole (each is short). Leave out any a kept row links
   (that row plans it) and any the owner dropped.
6. For each ticket left, only the files its Now section names, in ranges, as they are on `origin/main`
   (`git grep -n <word> origin/main -- <path>`, then `git show origin/main:<path>` piped to `sed -n`), to judge which
   tickets touch the same files. Do not re-read the whole area: the ticket already did.

## 2. Group and order

- A pull request is one batch of related work (`CONTRIBUTING.md`, "Keep it small"): tickets that change the same
  screen, table or template go together. Aim under 800 changed lines in files people write. Each ticket goes in one
  pull request only, never split: its worker moves it to `done/`.
- A shared part (a component in `packages/ui`, a migration, a WhatsApp template that needs MSG91 approval) goes in the
  first pull request that needs it, and later ones name it under Needs first, by number and branch.
- Size each from its tickets (S half a day, M 1.5 days, L 4 days, XL 8 days) and give the total. If the total is past
  what the owner said the week holds, say so and ask what to cut; do not cut on your own.
- A ticket with anything under Open that changes what gets built goes back to the owner as a question before it is
  planned.

## 3. Write

First, stop if `git status --porcelain docs/planner/PLAN.md docs/planner/glossary.md` prints anything: someone's
unsaved work there would ride onto the plan's branch. Then make the plan's branch from `origin/main`, before writing
anything: `git switch --no-track -c 'plan-<yyyy-mm-dd>' origin/main` (India date; `plan-`, apart from the pull requests'
`plan/<n>-<slug>`). If this folder already has a branch of that name, add `-2`, or the next number free, to it. The new
tickets, untracked, come with it. If git refuses over other uncommitted work, stop and tell the owner.

Then write `docs/planner/PLAN.md` in the shape its comment gives: the "Next pull request number" line, a table, then
one section per pull request, the kept rows and sections first, as they are. The number line is the last plan's (step
1.3), never the one on `main`, which stays at 1 (right only when there is no plan yet). New pull requests take numbers
from it on, and it moves past the last one used: numbers are never used twice. Each new section must let a worker
start cold: the tickets linked, the Change bullets merged in build order, the files to start from with line ranges, the
checks to run by name (only those the change can trip), and Done when. Branches are `plan/<n>-<slug>`.

Add to `docs/planner/glossary.md` the rows the last plan's branch added or changed
(`git diff origin/main...'<that branch>' -- docs/planner/glossary.md`), then each "Glossary row:" from the untracked
tickets' Open. A row whose words the table already has replaces that row.

## 4. Show, then commit on the owner's yes

Show the owner the table and the total in chat, with anything that needs their choice. On a no, change the plan and show
it again; if the owner drops it, `git restore docs/planner/PLAN.md docs/planner/glossary.md`, put this folder back on
`main` (4 below), then `git branch -d '<the branch step 3 made>'` (the new tickets stay, untracked). On the owner's yes:

1. Bring over each ticket the last plan's branch holds that is neither built nor dropped, the kept rows' included:
   `git checkout '<that branch>' -- '<path>'`. If there was a last plan, `git rm` every other tracked ticket in
   `docs/planner/tickets/` (not its `README.md`): one that only `main` still holds was dropped before.
2. `npx vitest run test/node/tooling/planner.test.ts test/node/tooling/docs-paths.test.ts`: the repository is public,
   and a phone number or a price in a ticket would reach it with the worker's pull request. Fix what fails first.
3. Stage `PLAN.md`, the tickets and `docs/planner/glossary.md` by name, and commit with
   `git -c maintenance.auto=false -c gc.auto=0 commit`. Push nothing and open no pull request: the workers start from
   the local branch.
4. Put this folder back on `main`: `git switch main`, then
   `git -c maintenance.auto=false -c gc.auto=0 merge --ff-only origin/main`. If either refuses over other uncommitted
   work, leave it and tell the owner.
5. Tell the owner the first new pull request's number and that `/pr start <n>` begins it.
