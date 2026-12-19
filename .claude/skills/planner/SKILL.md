---
name: planner
description: Turn the confirmed tickets in docs/planner/tickets/ into the plan of pull requests in docs/planner/PLAN.md, ordered by what each needs first. Use when the owner types /planner, asks to plan the tickets, or asks what to build next.
---

# /planner: tickets into a plan of pull requests

The plan is built only from tickets. A ticket is the owner's confirmed meaning; nothing outside it goes into a pull
request. If an ask has no ticket yet, say so and point to `/ask`.

Every `gh pr list` here takes `--limit 500` and `--json headRefName,state,isCrossRepository`, leaves out pull requests
from forks
(`isCrossRepository` true: the repository is public, so anyone can name a branch like ours), and stops the skill if
`gh` fails, rather than reading its silence as "none". A branch name goes into a command only from `PLAN.md` on
`origin/main` or from this folder's own branches, quoted; never one GitHub returned.

## 1. Read, and settle what last week left

1. `git fetch --no-auto-maintenance origin main`: worktrees share one git store (`/pr` says why).
2. The last plan: the newest local `plan-` branch
   (`git for-each-ref --sort=-creatordate --count=1 --format='%(refname:short)' 'refs/heads/plan-*'`) and its pull
   request's state (`gh pr list --state all --head "<that branch>"`). Open: stop, as its rows and tickets are not on
   `main` yet. Closed without merging: tell him, and on his word bring its new tickets back into this folder as
   untracked files, so this plan reads them (for each path in
   `git diff --name-only --diff-filter=A origin/main..."<that branch>" -- docs/planner/tickets/`,
   `git show "<that branch>:<path>" > <path>`); their glossary rows come with them, under Open.
3. `docs/planner/PLAN.md` on `origin/main` (`git show origin/main:docs/planner/PLAN.md`), not this folder's copy. For
   each row, its state: `gh pr list --state all --head <branch>`; if the branch has several pull requests, any merged
   makes it merged, else any open makes it open, else closed; none means not started. A merged row is dropped. An open
   or not-started row is kept as it is.
4. A row closed without merging goes to the owner now, before anything is grouped, together with every row that names
   it under Needs first, directly or through another (none of those can have started: `/pr start` waits for Needs
   first to merge): build their tickets again, or drop them. Either way those rows are not kept. On "drop", the plan
   commit removes their tickets (`git rm`); on "again", their tickets are planned afresh with this plan's, with new
   numbers. Tell him `/pr done <n>` removes the closed one's worktree.
5. The tickets: those on `origin/main` (`git ls-tree --name-only origin/main docs/planner/tickets/`, each read with
   `git show`), and the untracked ones in this folder (new from `/ask`, or brought back in step 2:
   `git status --porcelain docs/planner/tickets/`). Read each whole (each is short). Leave out any a kept row links
   (that row plans it) and any he dropped.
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

First make the plan's branch from `origin/main`, before writing anything: `git switch -c plan-<yyyy-mm-dd> origin/main`
(India date; if that name is taken, locally or on GitHub, add `-2`, `-3`; `plan-`, apart from the pull requests'
`plan/<n>-<slug>`). The new tickets, untracked, come with it. If git refuses over other uncommitted work, stop and
tell him.

Then write `docs/planner/PLAN.md` in the shape its comment gives: the "Next pull request number" line, a table, then
one section per pull request, the kept rows and sections first, as they are. New pull requests take numbers from that
line on, and the line moves past the last one used: numbers are never used twice. Each new section must let a worker
start cold: the tickets linked, the Change bullets merged in build order, the files to start from with line ranges, the
checks to run by name (only those the change can trip), and Done when. Branches are `plan/<n>-<slug>`.

Add each "Glossary row:" from the untracked tickets' Open to `docs/planner/glossary.md`, as a row of its table; a row
whose words the table already has replaces that row. Rebuilt tickets from `origin/main` added theirs when first
planned.

## 4. Show, then commit on his yes

Show him the table and the total in chat, with anything that needs his choice. On a no, change the plan and show it
again; if he drops it, `git restore docs/planner/PLAN.md docs/planner/glossary.md`, then `git switch main` (the new
tickets stay, untracked). On his yes:

1. `npx vitest run test/node/tooling/planner.test.ts test/node/tooling/docs-paths.test.ts`: the repository is public,
   and a phone number or a price pushed in a ticket or a glossary row stays in its history. Fix what fails first.
2. Stage `PLAN.md`, the new tickets, any `git rm` of dropped ones and `docs/planner/glossary.md` by name, commit with
   `git -c maintenance.auto=false -c gc.auto=0 commit`, and take it through `.claude/rules/review-before-push.md`.
3. Once it is pushed, put this folder back on `main`: `git switch main`, then
   `git -c maintenance.auto=false -c gc.auto=0 merge --ff-only origin/main`. If either refuses over other uncommitted
   work, leave it and tell him.
4. Tell him the first new pull request's number and that `/pr start <n>` begins it once the plan has merged.
