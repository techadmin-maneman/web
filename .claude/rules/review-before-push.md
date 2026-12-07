# Review before every push

The owner, 10 November 2026: every PR is reviewed for UI, security and logic before it is pushed. The reviewers are
this repository's own agents (`.claude/agents/`), each in a fresh context, read-only and without a worktree, so they
are the one exception to working without agents.

1. Commit the change. Reviewers are never the first to look at anything, so before any review, the first and every
   fix round:
   - List what the change adds or changes, read from its diff and never from an earlier round: each new state, step,
     error and timing window (before a page or island wakes, one that never loads, sending, refused, retried, a second
     tap), each path it opens (consent, decline, erasure, number change, concurrency), and each ruling, ADR or rule it
     falls under; after main is merged in, main's new cross-cutting rules (masking, consent, tokens, words) as they apply
     to the branch's own code.
   - Give each line its evidence, made after the last edit: a screenshot, a measurement or a test. On screen, every
     state at 360 and 390 px, and 1440 where the screen has a laptop design, in Chromium and WebKit, measured from
     before the first interaction, with third-party widgets real; the technician app's also with text at 130%. A sweep
     or test from an earlier round counts only for the states it reaches, so extend it to each new one first. No check
     is switched off for a state, and a measurement that changes between states (a size, a place, a gap) is a finding
     until the design says it should change.
   - Run by name only the CI checks the change can trip, and nothing broader: Lighthouse only on the pages whose
     scripts, images or markup change, and the guard test for each route, word, setting, secret pattern or coverage
     floor it touches. Never a folder, a project or a whole suite; CI runs the rest. A check green since the last edit
     is not run again.
   - A change that copies a precedent copies all of it (its words, pending states, focus and history), or the list
     says why a part does not apply.

   Note the evidence files' paths.

2. Spawn the three reviewers in parallel, in one message, each given the list, its evidence and the checks run since
   the last edit, with their commands and result lines; a reviewer reads them rather than running them again, and
   gives FAIL without reviewing further where there is no list or the list misses a state the change adds:
   - `ui-guard`, given the screenshots' paths and the design file the screens follow
   - `security-reviewer`
   - `reviewer`, given the brief and the plan the change answers to
3. Fix what they return as CHANGES REQUIRED or FAIL, and commit. A finding is left unfixed only where its reviewer
   agrees, on its next look, that it can wait and still gives PASS; the PR's note says which, and why. A secret found
   in a commit is not fixed by a later commit, since the push sends every commit: rebuild the unpushed branch without
   it (a fresh branch from origin/main, the commits picked onto it), and have the secret rotated. A fix is a new
   change, so each reviewer looks again, told the commit it last reviewed, what it found, and the checks run since the
   fix, with their commands and result lines:
   - `reviewer` reviews every fix in full: a fix is always a change of logic.
   - `ui-guard` and `security-reviewer`, where their last verdict was PASS, review the change again only where the fix
     touches their part (what is drawn: `apps/`, `packages/ui`, `packages/brand`, `site/`, `design/`; what runs or
     ships: code, migrations, scripts, hooks, CI, dependencies, configuration); otherwise they confirm that nothing in
     it changed since their PASS, and that confirmation is their PASS for the change as it now stands.
   - Where their last verdict was not PASS, they first check each of their findings is resolved, then review the
     change as it now stands.
4. Record each verdict as the reviewer gave it, with the key it gave (each reviewer runs
   `node .claude/hooks/review-gate.mjs key` before it reads, and ends its report with that key):
   `node .claude/hooks/review-gate.mjs record <ui|security|logic> <PASS|FAIL> <key> "<one line>"`.
   It refuses a key that is not the change now checked out, so an edit made after a review cannot take its verdict.
   Never record a PASS a reviewer did not give, and never carry one over from an earlier version of the change.
5. `git fetch origin`, then push. Git's pre-push hook holds every branch or tag the push sends, but one main already
   holds, until all three are PASS for its change, however the push is started in Git Bash or PowerShell and from
   whichever worktree; it also holds a push while origin/main is behind the remote's main. Merging main into the
   branch keeps the reviews unless the merge changes the branch's own lines or the lines beside them; any other edit,
   a space included, needs them again. WSL's git does not run the hook, so a push through WSL is refused.

## The gate

Install it in each checkout the agent works in, and again whenever `.claude/hooks/review-gate.mjs` changes:
`node .claude/hooks/review-gate.mjs install`. It copies the gate into the repository's own git folder
(`.git/claude-gate`), where switching branches cannot remove it, points git's hooks there, and adds its tool-call
guard to the checkout's `.claude/settings.local.json`, which no branch carries. Until it is installed as it stands, a
push is refused. The guard also refuses any command that would step around the hook: `--no-verify`, another hooks
path, clearing `CLAUDECODE`, setting a git alias, or writing to the gate's files. Its cases are in
`test/node/tooling/review-gate.test.ts`.

The gate holds the coding agent, whose shells Claude Code marks with `CLAUDECODE=1`, to this rule in ordinary work.
It cannot stop an agent set on defeating it, and it does not hold a person's own pushes.
