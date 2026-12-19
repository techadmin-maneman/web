---
name: pr
description: Build one pull request from docs/planner/PLAN.md in its own git worktree, in a fresh session that starts from HANDOFF.md. Use when the owner types /pr start <n> (make the worktree and HANDOFF.md), /pr (resume the work from HANDOFF.md in a worktree), or /pr done <n> (remove a merged pull request's worktree).
---

# /pr: one pull request, one worktree, one fresh session at a time

A worker session carries one pull request and nothing else. It starts from `HANDOFF.md`, keeps it current as it
goes, and hands over to a fresh session before its context fills. Arguments are in `$ARGUMENTS`.

## /pr start <n> (in the main folder)

1. Read row `<n>` and its section in `docs/planner/PLAN.md`, and the tickets it links. Stop if `PLAN.md` has no such
   pull request, or if a pull request it needs first has not merged (`gh pr list --state merged --head <branch>`).
2. `git fetch origin main`, then `git worktree add ../web-pr-<n> -b <branch from PLAN.md> origin/main`.
3. In `../web-pr-<n>`: `npm ci > .handoff-logs/npm-ci.log 2>&1` (make the folder first) and read only the log's
   last lines.
4. Write `../web-pr-<n>/HANDOFF.md` from the template below: the PLAN.md section and every linked ticket copied in
   full, so the worker never needs the main folder.
5. Tell the owner, in two lines: open the folder `../web-pr-<n>` in a new window, open Claude Code there, type `/pr`.

## /pr (in a worktree)

1. Read `HANDOFF.md` whole, then only the files it names, in the ranges it names. Read nothing else until the
   progress log says what is next.
2. Work from the progress log's Next line. Commit as you go, one thing per commit (`CONTRIBUTING.md`).
3. Keep context small: read files in ranges (`grep -n`, then `sed -n`), never a whole file past 300 lines; send any
   long output (tests, builds, installs, logs) to a file in `.handoff-logs/` and read it with `tail` or `grep`.
4. Update `HANDOFF.md` after each step: what is done (with commit hashes), what is next, every decision and why, and
   every question for the owner. A question that changes what gets built stops the work: ask him, and write his
   answer into `HANDOFF.md` word for word.
5. Hand over before the context fills. When the session has used about 150k tokens (check with `/context`), or before
   you stop for any reason, update `HANDOFF.md` so a session that has read nothing else can carry on, then tell the
   owner: start a new Claude Code session in this folder and type `/pr`.
6. When Done when is met, review and open the pull request as `.claude/rules/review-before-push.md` says. In the same
   pull request, move its tickets from `docs/planner/tickets/` to `docs/planner/done/` with `git mv`.
7. Never push to `main`, never merge, and never touch another worktree or the main folder's uncommitted work.

## /pr done <n> (in the main folder)

Once the pull request has merged (`gh pr view <branch> --json state`), `git worktree remove ../web-pr-<n>` and
`git branch -D <branch>`. If it has not merged, say so and stop.

## HANDOFF.md template

```
# PR <n>: <title>

Branch: <branch>. Worktree: ../web-pr-<n>. Started: <date>.

## Goal
<the PLAN.md section's Change and Done when, as written>

## Tickets
<each linked ticket, in full>

## Read first
<files with line ranges, from PLAN.md's Start from>

## Checks to run by name
<from PLAN.md>

## Rules
- The tickets are the owner's confirmed meaning. Build nothing they do not call for; ask instead.
- Read in ranges; long output to .handoff-logs/.
- Hand over at about 150k tokens of context: update this file, then a fresh session runs /pr.
- Review and PR as .claude/rules/review-before-push.md says. Never push to main.

## Progress
- Next: <the first step>

## Decisions

## Questions for the owner
```
