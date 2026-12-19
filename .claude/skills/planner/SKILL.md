---
name: planner
description: Turn the confirmed tickets in docs/planner/tickets/ into the plan of pull requests in docs/planner/PLAN.md, ordered by what each needs first. Use when the owner types /planner, asks to plan the tickets, or asks what to build next.
---

# /planner: tickets into a plan of pull requests

The plan is built only from tickets. A ticket is the owner's confirmed meaning; nothing outside it goes into a pull
request. If an ask has no ticket yet, say so and point to `/ask`.

Every `gh pr list` here takes `--limit 500` and `--json headRefName,state,isCrossRepository`, leaves out pull requests
from forks (`isCrossRepository` true: the repository is public, so anyone can name a branch like ours), and stops the
skill if `gh` fails, rather than reading its silence as "none".

## 1. Read, and settle what last week left

1. `git fetch --no-auto-maintenance origin main`: worktrees share one git store (`/pr` says why).
2. Stop if an earlier plan's own pull request is still open (a branch starting `plan-`): its rows and tickets are not
   on `main` yet.
3. `docs/planner/PLAN.md` on `origin/main` (`git show origin/main:docs/planner/PLAN.md`), not this folder's copy, and
   the state of each row's branch. A merged row is dropped. An open one, or one not started, is kept as it is. A row
   whose pull request was closed without merging goes to the owner now, before anything is grouped: build its tickets
   again, or drop them. On "drop", the plan commit removes those tickets (`git rm`); on "again", they join this plan's
   tickets, and any kept row whose Needs first names the closed branch is changed to name the new one.
4. Every file in `docs/planner/tickets/`, whole (each is short). The new ones are uncommitted, written by `/ask` in this
   folder. Leave out any whose file name is already in `docs/planner/done/` on `origin/main`
   (`git ls-tree --name-only origin/main docs/planner/done/`): a merged pull request built it, and this folder may be
   behind. Leave out too any ticket a kept row links (that row plans it) and any he dropped in step 3.
5. For each ticket left, only the files its Now section names, in ranges, as they are on `origin/main`
   (`git grep -n <word> origin/main -- <path>`, then `git show origin/main:<path>` piped to `sed -n`), to judge which
   tickets touch the same files. Do not re-read the whole area: the ticket already did.

## 2. Group and order

- A pull request is one batch of related work (`CONTRIBUTING.md`, "Keep it small"): tickets that change the same
  screen, table or template go together. Aim under 800 changed lines in files people write.
- A shared part (a component in `packages/ui`, a migration, a WhatsApp template that needs MSG91 approval) goes in the
  first pull request that needs it, and later ones name it under Needs first, by number and branch.
- Size each from its tickets (S half a day, M 1.5 days, L 4 days, XL 8 days) and give the total. If the total is past
  what the owner said the week holds, say so and ask what to cut; do not cut on your own.
- A ticket with anything under Open that changes what gets built goes back to the owner as a question before it is
  planned.

## 3. Write

First make the plan's branch from `origin/main`, before writing anything: `git switch -c plan-<yyyy-mm-dd> origin/main`
(India date; if that name is taken, locally or on GitHub, add `-2`, `-3`; `plan-`, apart from the pull requests'
`plan/<n>-<slug>`). The new tickets, uncommitted, come with it. If git refuses over other uncommitted work, stop and
tell him.

Then write `docs/planner/PLAN.md` in the shape its comment gives: a table, then one section per pull request, the kept
rows and sections first, as they are. Number new pull requests on from the highest number ever used, never again
from 1: the highest `<n>` among the kept rows, every `plan/<n>-` branch `gh pr list --state all` shows, and every
`../web-pr-<n>` folder (`git worktree list`). `/pr` names each worktree by its number. Each new section must let a
worker start cold: the tickets linked, the Change bullets merged in build order, the files to start from with line
ranges, the checks to run by name (only those the change can trip), and Done when. Branches are `plan/<n>-<slug>`.

## 4. Show, then commit on his yes

Show him the table and the total in chat, with anything that needs his choice. On his yes:

1. `npx vitest run test/node/tooling/planner.test.ts test/node/tooling/docs-paths.test.ts`: the repository is public,
   and a phone number or a price pushed in a ticket or a glossary row stays in its history. Fix what fails first.
2. Stage `PLAN.md`, the tickets (and any `git rm` of dropped ones) and `docs/planner/glossary.md` (rows `/ask` added)
   by name, commit with `git -c maintenance.auto=false -c gc.auto=0 commit`, and take it through
   `.claude/rules/review-before-push.md`.
3. Once it is pushed, put this folder back on `main`: `git switch main`, then
   `git -c maintenance.auto=false -c gc.auto=0 merge --ff-only origin/main`, so the next `/ask` reads today's code. If
   either refuses over other uncommitted work, leave it and tell him.
4. Tell him the first new pull request's number and that `/pr start <n>` begins it once the plan has merged.
