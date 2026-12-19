---
name: planner
description: Turn the confirmed tickets in docs/planner/tickets/ into the plan of pull requests in docs/planner/PLAN.md, ordered by what each needs first. Use when the owner types /planner, asks to plan the tickets, or asks what to build next.
---

# /planner: tickets into a plan of pull requests

The plan is built only from tickets. A ticket is the owner's confirmed meaning; nothing outside it goes into a pull
request. If an ask has no ticket yet, say so and point to `/ask`.

## 1. Read

- `git fetch --no-auto-maintenance origin main` first: worktrees share one git store (`/pr` says why).
- `docs/planner/PLAN.md` on `origin/main` (`git show origin/main:docs/planner/PLAN.md`), not this folder's copy, and
  the state of each branch it names: `gh pr list --state all --head <branch>`. Stop if an earlier plan's own pull
  request is still open (`gh pr list --state open --json headRefName --jq '.[].headRefName' | grep '^plan-'`): its
  rows and tickets are not on `main` yet.
- Every file in `docs/planner/tickets/`, whole (each is short). The new ones are uncommitted, written by `/ask` in this
  folder. Leave out any whose file name is already in `docs/planner/done/` on `origin/main`
  (`git ls-tree --name-only origin/main docs/planner/done/`): a merged pull request built it, and this folder may be
  behind. Leave out too any ticket a row of a pull request not yet merged links: that row is kept, and plans it.
- For each ticket left, only the files its Now section names, in ranges, as they are on `origin/main`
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
`plan/<n>-<slug>`). The new tickets, uncommitted, come with it.
If git refuses over other uncommitted work, stop and tell him.

Then write `docs/planner/PLAN.md` in the shape its comment gives: a table, then one section per pull request. Keep the
rows and sections of pull requests not yet merged, as they are; drop those merged. A row whose pull request was closed
without merging goes to him as a question: plan its tickets again, or drop them. Number new pull requests on from the
highest number already used, never from 1 again: `/pr` names each worktree by its number. Each new section must let a
worker start cold: the tickets linked, the Change bullets merged in build order, the files to start from with line
ranges, the checks to run by name (only those the change can trip), and Done when. Branches are `plan/<n>-<slug>`.

## 4. Show, then commit on his yes

Show him the table and the total in chat, with anything that needs his choice. On his yes:

1. `npx vitest run test/node/tooling/planner.test.ts test/node/tooling/docs-paths.test.ts`: the repository is public,
   and a phone number or a price pushed in a ticket or a glossary row stays in its history. Fix what fails first.
2. Stage `PLAN.md`, the tickets and `docs/planner/glossary.md` (rows `/ask` added) by name, commit with
   `git -c maintenance.auto=false -c gc.auto=0 commit`, and take it through `.claude/rules/review-before-push.md`.
3. Once it is pushed, put this folder back on `main`: `git switch main`, then `git merge --ff-only origin/main`, so the
   next `/ask` reads today's code. If either refuses over other uncommitted work, leave it and tell him.
4. Tell him the first new pull request's number and that `/pr start <n>` begins it once the plan has merged.
