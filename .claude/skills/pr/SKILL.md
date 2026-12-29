---
name: pr
description: Build one pull request from docs/planner/PLAN.md in its own git worktree, in a fresh session that starts from HANDOFF.md. Use when the owner types /pr start <n> (make the worktree and HANDOFF.md), /pr (resume the work from HANDOFF.md in a worktree), or /pr done <n> (remove the worktree of a pull request merged or closed).
---

# /pr: one pull request, one worktree, one fresh session at a time

A worker session carries one pull request and nothing else. It starts from `HANDOFF.md`, keeps it current as it
goes, and hands over to a fresh session before its context fills. Arguments are in `$ARGUMENTS`.

## /pr start <n> (in the main folder)

1. `git fetch --no-auto-maintenance origin main`: worktrees share one git store, and git's own clean-up running during
   another session's fetch has dropped objects from it.
2. Read row `<n>` and its section in `docs/planner/PLAN.md`, and the tickets it links, on the last plan's branch: a
   local one, found as `/planner` step 1.2 says (`git show '<plan branch>:<path>'`). Never the main folder's copy or the
   one on `main`, which holds no plan. Stop if it has no such pull request, if
   `gh pr list --state all --head '<its branch>' --json state,isCrossRepository` shows one already, whatever its state
   (the plan keeps the row of one merged or closed), or if a pull request it needs first has not merged:
   `gh pr list --state merged --head '<branch>' --json isCrossRepository`, with the branch as Needs first names it (a
   plan drops merged rows, so never look it up in the table). In both, leave out a fork's pull request
   (`isCrossRepository` true), and stop if `gh` fails. If `../web-pr-<n>` or the branch is there already, stop and say
   so: `/pr` in that folder carries on the work.
3. `git -c maintenance.auto=false -c gc.auto=0 worktree add ../web-pr-<n> -b '<branch from PLAN.md>' origin/main`.
4. In `../web-pr-<n>`: `npm ci > .handoff-logs/npm-ci.log 2>&1` (make the folder first) and read only the log's
   last lines.
5. Write `../web-pr-<n>/HANDOFF.md` from the template below: the PLAN.md section and every linked ticket copied in full,
   and the plan's branch named, so the worker never needs the main folder. Give it a port slot: the lowest of 1 to 9
   that no other `../web-pr-*` worktree holds, read from each one's `HANDOFF.md` Ports line (`git worktree list`; slot =
   (MM_API_PORT − 8787) / 1000); if all nine are held, stop and tell the owner. Its Ports are the defaults plus
   `1000 × <slot>`. Worktrees run at the same time, and a browser test reuses whichever server already holds its port,
   so on shared ports it would test another worktree's code. Slots 1 to 9 stay clear of every other scheme: the
   timelapse's +100 (`e2e/timelapse/stack.ts`), Lighthouse's own (`scripts/ci/lighthouse.ts`), the +10000 and +20000
   other worktrees use, and the system's high ports. The variables are in `docs/getting-started.md`, "Ports".
6. Tell the owner, in two lines: open the folder `../web-pr-<n>` in a new window, open Claude Code there, type `/pr`.
   Under `/master`, skip this: the master starts the worker itself.

## /pr (in a worktree)

1. Read `HANDOFF.md` whole, then only the files it names, in the ranges it names. Read nothing else until the
   progress log says what is next.
2. Work from the progress log's Next line. The first commit copies this pull request's tickets from the plan's branch, as
   the Rules in `HANDOFF.md` say. Commit as you go, one thing per commit (`CONTRIBUTING.md`), staging the
   files by name: never `git add -A`, `git add .` or a folder. Anything drawn new is drawn and approved first:
   `.claude/rules/designs.md`.
3. Keep context small: read files in ranges (`grep -n`, then `sed -n`), never a whole file past 300 lines; send any
   long output (tests, builds, installs, logs) to a file in `.handoff-logs/` and read it with `tail` or `grep`.
4. Every dev server, build and browser test runs with `HANDOFF.md`'s Ports set in its environment; build the surfaces
   a browser test needs with them set too. Links the Worker writes into messages and alerts still name the default
   ports (`docs/getting-started.md`, "Ports"): a test that follows one for real reaches whatever holds the default
   port, so intercept it with `page.route`, as `e2e/book-invites.e2e.ts` does.
5. Update `HANDOFF.md` after each step (and stop the servers you started before a Status that ends the run, as a run
   with one going is not seen to end): what is done (with commit hashes), what is next, every decision and why, and
   every question for the owner. A question that changes what gets built stops the work: ask the owner, and write their
   answer into `HANDOFF.md` word for word. In a run `/master` started (`scripts/dev/planner-workers.ts` sets
   `PLANNER_HEADLESS=1`; check with `echo $PLANNER_HEADLESS`), nobody reads the chat: write the question under Questions
   for the owner, set the Status line to `Status: question <the question, in one line>`, and stop. The master asks the
   owner, writes the answer in, and starts a fresh run.
6. Hand over on measured context (global CLAUDE.md, "Long runs"). After each committed step run
   `node ~/.claude/scripts/context-used.mjs`: it reads this session's own transcript and compares what it has added
   since its start with the run's budget, `PLANNER_BUDGET` (set by `scripts/dev/planner-workers.ts` from the run count:
   165k for runs 1 to 20, 330k for 21 to 30, 660k from 31; a session run by hand may pass its own as the argument; with
   neither it uses 165k, and it never goes below 165k). Run it from anywhere in the worktree. Once it says HAND OVER,
   or before you stop for any reason, update `HANDOFF.md` so a session that has read nothing else can carry on, then
   tell the owner: start a new Claude Code session in this folder and type `/pr`. In a `/master` run, when work is left
   and nothing is needed from the owner, set `Status: handover` instead and stop: the master starts the fresh session.
   A stop on `question`, `stuck` or `pr-open` keeps that word, or the owner is never told.
   Keep `HANDOFF.md` to about 200 lines of what the next run needs (Goal and tickets, Rules, Progress: Done in a line
   each with its hash, Next, decisions still in force, and Questions for the owner); move finished history word for word
   to `.handoff-logs/HANDOFF-archive.md`, newest first, and read it only where a line points there. Test, build and
   evidence runs write to `.handoff-logs/` and are read with `tail` or `grep`. Give a subagent only reading across many
   files, or one fix with its own test. Checks run once, after the last edit (global CLAUDE.md): a fix runs only its own
   test, failing without it and passing with it; typecheck, browser tests, builds and screenshots run here, once, on the
   finished batch. Global hooks refuse those inside a helper (screenshot scripts by a name with look, shoot, shot, sweep
   or evidence in it), refuse a check again on unchanged code, and refuse `sleep` over 30 seconds; a stop hook sends a
   run back to work when it hands over before the measure says HAND OVER or leaves `HANDOFF.md` over 220 lines.
7. When Done when is met, first move its tickets from `docs/planner/tickets/` to `docs/planner/done/` with `git mv` and
   commit, then review and open the pull request as `.claude/rules/review-before-push.md` says (a commit after the
   review is a new head and needs another). While the reviewers work, end the turn rather than sleep or poll: their
   reports start the next one. Never add `docs/planner/PLAN.md`: the plan stays on its own local branch. Write the
   description to `.handoff-logs/pr-body.md` and pass it with `gh pr create --body-file`: what refuses a worker the
   labels matches `--label` and ` -l` anywhere in the command, an inline `--body` included. A pull request that changes
   `docs/fidelity/kit/` shows each changed picture in it, before and after; a difference no ticket calls for is not kept:
   set `Status: question` first. The description follows
   `.github/pull_request_template.md`: every heading filled in and every box ticked once it is true, but the one
   about a label, which is the owner's; where one is not true, set `Status: question` or `stuck`. Do not build what a person would notice and the ticket does not give, a new word on screen
   included: set `Status: question` with today's and the new side by side, and stop. Where the ticket's Open says the
   owner looks first, set `Status: question` with the paths of today's and the new pictures, side by side, and wait
   for the yes before opening. Open it ready, not as a draft, and before the review, so CI runs beside it: it
   merges itself once the three reviewers and CI have passed that head, and goes to staging (`CONTRIBUTING.md`, "Mark it ready").
   Never merge it yourself, add the `reviewed` label or take `hold-for-review` off: the labels are the owner's. Once
   the pull request is open, set `Status: pr-open <its address>`.
8. When a step is refused (a denied command, a check you cannot make pass, a review that keeps failing on the same
   point), set `Status: stuck <what and why, in one line>`, say so in Progress, and stop rather than work round it.
9. Never push to `main`, never merge, and never touch another worktree or the main folder's uncommitted work. Never
   force-push, `git reset`, `git branch -D` or `git clean`; bring `main` in with `git merge origin/main`. Fetch with
   `git fetch --no-auto-maintenance` and write with `git -c maintenance.auto=false -c gc.auto=0 commit|merge|push`.
   Never deploy, release, start a workflow, write to a remote database, or change a secret or a vendor's setting: when
   the work needs one, set `Status: stuck` and say which.

## /pr done <n> (in the main folder)

1. Read the branch from the worktree itself, not from `PLAN.md` (a later plan drops merged rows):
   `git -C ../web-pr-<n> branch --show-current`.
2. Check it merged, or was closed without merging (the planner then dropped or rebuilt its tickets):
   `gh pr list --state all --head '<branch>' --json headRefName,state,isCrossRepository`, a fork's pull request left
   out, and a stop if `gh` fails. Several: any merged makes it merged, else any open makes it open. Still open, or
   none at all (the worktree's `HANDOFF.md` would go with it): say so and stop.
3. `git worktree remove ../web-pr-<n>`. If it refuses (changes or untracked files left), stop and tell the owner what
   is left; never `--force`.
4. As `CONTRIBUTING.md` step 7 says, delete the local branch before pruning, while git can still see it was pushed:
   `git branch -d '<branch>'`, then `git fetch --no-auto-maintenance --prune`. If `-d` refuses, leave the branch and
   say so; `-D` is never used.

## HANDOFF.md template

```
# PR <n>: <title>

Status: building

Branch: <branch>. Worktree: ../web-pr-<n>. Plan branch: <plan-yyyy-mm-dd>. Started: <date>.

## Goal
<the PLAN.md section's Change and Done when, as written>

## Tickets
<each linked ticket, in full>

## Read first
<files with line ranges, from PLAN.md's Start from>

## Checks to run by name
<from PLAN.md>

## Ports
MM_API_PORT=<8787 + 1000 × slot> MM_INSPECTOR_PORT=<9230 + 1000 × slot> MM_SITE_PORT=<4321 + 1000 × slot>
MM_APP_PORT=<4322 + 1000 × slot> MM_OPS_PORT=<4323 + 1000 × slot> MM_TECH_PORT=<4324 + 1000 × slot>

## Rules
- The tickets are the owner's confirmed meaning. Build nothing they do not call for; ask instead.
- The plan and its tickets are on the local plan branch above, never on main. The first commit copies this pull
  request's tickets from it: git checkout '<plan branch>' -- <each ticket's path>. At Done when, git mv them to
  docs/planner/done/. Never add docs/planner/PLAN.md.
- Read in ranges; long output to .handoff-logs/.
- Every dev server, build and browser test runs with the Ports above set. Keep the Ports line as written: /pr start
  reads it to know this worktree's slot is held.
- Stage files by name; never git add -A, git add . or a folder.
- Hand over on measured context: after each committed step run node ~/.claude/scripts/context-used.mjs, and once it
  says HAND OVER update this file and stop (PLANNER_BUDGET, set by the launcher, grows with the run count; never
  below 165k). Keep this file to about 200 lines of what the next run needs; finished history goes word for word to
  .handoff-logs/HANDOFF-archive.md. Test, build and evidence output goes to .handoff-logs/; a subagent gets only wide
  reading or one fix with its own test. Checks run once, after the last edit: typecheck, browser tests, builds and
  screenshots run in this session on the finished batch, never per fix, never in a helper, never again on unchanged
  code; no sleep over 30 seconds.
- Draw new designs and get the owner's yes before building them: .claude/rules/designs.md.
- Review and PR as .claude/rules/review-before-push.md says. Never push to main.
- Open the PR ready, not as a draft, once the three reviewers pass: it merges itself once CI has too. Never run gh pr merge,
  and leave the reviewed and hold-for-review labels to the owner.
- Never deploy, release, start a workflow, write to a remote database, or change a secret or a vendor's setting.
- Keep the Status line true: building, handover, question <q>, stuck <why> or pr-open <address>. /master reads it.
- Shared git store: git fetch --no-auto-maintenance; git -c maintenance.auto=false -c gc.auto=0 commit|merge|push.
  Never force-push, reset, branch -D or clean.

## Progress
- Next: copy the tickets from the plan branch (Rules) and commit, then <the first step>

## Decisions

## Questions for the owner
```
