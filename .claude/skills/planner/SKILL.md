---
name: planner
description: Turn the confirmed tickets in docs/planner/tickets/ into the plan of pull requests in docs/planner/PLAN.md, ordered by what each needs first. Use when the owner types /planner, asks to plan the tickets, or asks what to build next.
---

# /planner: tickets into a plan of pull requests

The plan is built only from tickets. A ticket is the owner's confirmed meaning; nothing outside it goes into a pull
request. If an ask has no ticket yet, say so and point to `/ask`.

## 1. Read

- `git fetch --no-auto-maintenance origin main` first: worktrees share one git store (`/pr` says why).
- Every file in `docs/planner/tickets/`, whole (each is short). The new ones are uncommitted, written by `/ask` in this
  folder. Leave out any whose file name is already in `docs/planner/done/` on `origin/main`
  (`git ls-tree --name-only origin/main docs/planner/done/`): a merged pull request built it, and this folder is behind.
- `docs/planner/PLAN.md`, and the state of any branch it names: `gh pr list --state all --head <branch>`.
- For each ticket, only the files its Now section names, in ranges (`grep -n`, then `sed -n`), to judge which tickets
  touch the same files. Do not re-read the whole area: the ticket already did.

## 2. Group and order

- A pull request is one batch of related work (`CONTRIBUTING.md`, "Keep it small"): tickets that change the same
  screen, table or template go together. Aim under 800 changed lines in files people write.
- A shared part (a component in `packages/ui`, a migration, a WhatsApp template that needs MSG91 approval) goes in the
  first pull request that needs it, and later ones name it under Needs first.
- Size each from its tickets (S half a day, M 1.5 days, L 4 days, XL 8 days) and give the total. If the total is past
  what the owner said the week holds, say so and ask what to cut; do not cut on your own.
- A ticket with anything under Open that changes what gets built goes back to the owner as a question before it is
  planned.

## 3. Write

Write `docs/planner/PLAN.md` in the shape its comment gives: a table, then one section per pull request. Each section
must let a worker start cold: the tickets linked, the Change bullets merged in build order, the files to start from
with line ranges, the checks to run by name (only those the change can trip), and Done when. Branches are
`plan/<n>-<slug>`.

## 4. Show, then commit on his yes

Show him the table and the total in chat, with anything that needs his choice. On his yes, make a branch `plan/<week>`
from `origin/main` (`git switch -c plan/<week> origin/main`; the new tickets come with it, and if git refuses over
other uncommitted work, stop and tell him), stage `PLAN.md` and the tickets by name, commit with
`git -c maintenance.auto=false -c gc.auto=0 commit`, and take it through `.claude/rules/review-before-push.md`. Then
tell him the first pull request's number and that `/pr start <n>` begins it once the plan has merged.
