---
name: pr
description: Build one pull request from docs/planner/PLAN.md in its own git worktree, in a fresh session that starts from HANDOFF.md. Use when the owner types /pr start <n> (make the worktree and HANDOFF.md), /pr (resume the work from HANDOFF.md in a worktree), or /pr done <n> (remove a merged pull request's worktree).
---

# /pr: one pull request, one worktree, one fresh session at a time

A worker session carries one pull request and nothing else. It starts from `HANDOFF.md`, keeps it current as it
goes, and hands over to a fresh session before its context fills. Arguments are in `$ARGUMENTS`.

## /pr start <n> (in the main folder)

1. `git fetch --no-auto-maintenance origin main`: worktrees share one git store, and git's own clean-up running during
   another session's fetch has dropped objects from it.
2. Read row `<n>` and its section in `docs/planner/PLAN.md` on `origin/main` (`git show origin/main:<path>`), and the
   tickets it links, not the main folder's copy. Stop if it has no such pull request (the plan's own pull request
   must merge first: the worker moves its tickets), or if a pull request it needs first has not merged
   (`gh pr list --state merged --head <branch>`). If `../web-pr-<n>` or the branch is there already, stop and say so:
   `/pr` in that folder carries on the work.
3. `git -c maintenance.auto=false -c gc.auto=0 worktree add ../web-pr-<n> -b <branch from PLAN.md> origin/main`.
4. In `../web-pr-<n>`: `npm ci > .handoff-logs/npm-ci.log 2>&1` (make the folder first) and read only the log's
   last lines.
5. Write `../web-pr-<n>/HANDOFF.md` from the template below: the PLAN.md section and every linked ticket copied in
   full, so the worker never needs the main folder.
6. Tell the owner, in two lines: open the folder `../web-pr-<n>` in a new window, open Claude Code there, type `/pr`.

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
7. Never push to `main`, never merge, and never touch another worktree or the main folder's uncommitted work. Never
   force-push, `git reset`, `git branch -D` or `git clean`; bring `main` in with `git merge origin/main`. Fetch with
   `git fetch --no-auto-maintenance` and write with `git -c maintenance.auto=false -c gc.auto=0 commit|merge|push`.

## /pr done <n> (in the main folder)

Once the pull request has merged (`gh pr view <branch> --json state`), `git worktree remove ../web-pr-<n>`. Leave the
local branch: a squash merge makes `git branch -d` refuse it, and `-D` is never used. If it has not merged, say so and
stop.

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
- Shared git store: git fetch --no-auto-maintenance; git -c maintenance.auto=false -c gc.auto=0 commit|merge|push.
  Never force-push, reset, branch -D or clean.

## Progress
- Next: <the first step>

## Decisions

## Questions for the owner
```
