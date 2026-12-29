# Review once per PR

The owner, 10 November 2026: every PR is reviewed for UI, security and logic. Changed 13 December 2026: the review
runs once per PR, by the global reviewers (`~/.claude/agents`: `code-reviewer`, `security-reviewer`, `ui-reviewer`,
all on Opus) through `/review`, and the global gate holds `gh pr create` until all three pass. `/review` posts a
`claude-review` status on the commit it passed (after the push if the commit is not on GitHub yet), and the branch rules
require it, with the full suite, on a head that holds all of main. CI runs beside the review and waits for nothing. A
push to main, or to a branch with an open PR (ci and auto-merge would carry it to main and staging), is held until all
three pass; a push to a branch with no PR yet is not.

**A plan's pull request (a `plan/` branch) opens before its review** (the owner, 27 and 28 December 2026): push, `gh pr
create`, then `/review`, so CI and the reviewers run together, in every round. Nothing merges without the three passes and
the full suite. For these, step 6 comes before step 4.

1. Commit and push the branch. Before the review, list what the change adds or changes, read from its diff: each new
   state, step, error and timing window (before a page or island wakes, one that never loads, sending, refused,
   retried, a second tap), each path it opens (consent, decline, erasure, number change, concurrency), and each ruling,
   ADR or rule it falls under; after main is merged in, main's new cross-cutting rules (masking, consent, tokens, words)
   as they apply to the branch's own code.
2. Give each line its evidence: a screenshot, a measurement or a test. On screen, every state at 390 px, and 1440
   where the screen has a laptop design, in Chromium, measured from before the first interaction, with third-party
   widgets real. 360 px, WebKit and the technician app at 130% text only for the states the list flags as
   layout-sensitive (a wrap, a pin, a fold, the keyboard, a Safari-only API). A measurement that changes between states
   (a size, a place, a gap) is a finding until the design says it should change. Note the evidence files' paths.
3. Run by name only the CI checks the change can trip: Lighthouse only on pages whose scripts, images or markup
   change, and the guard test for each route, word, setting, secret pattern or coverage floor it touches. Never a
   folder, a project or a whole suite; CI runs the rest. On a `plan/` branch, of the browser tests (`e2e/`) run only those
   the branch wrote or changed (the owner, 28 December 2026).
4. `/review` with no argument. Give `ui-reviewer` the screenshots' paths and the design file the screens follow, and
   `code-reviewer` the brief and the plan the change answers to. A reviewer reads the checks rather than running them.
5. Fix rounds: fix what they return, commit, push. Re-shoot only the states the fix touches. All three reviewers
   review every fix round in full, told the commit they last reviewed and what they found. A secret found in a commit is
   not fixed by a later commit: rebuild the branch without it and have the secret rotated.
6. Once all three pass, `gh pr create` (a plan's is open by then). The status is on that one commit: a later push to the PR, main merged in
   included, is a new head and needs `/review` again before it merges. A PR whose review comes after its checks
   (Renovate's, always) merges when the status is posted, or the `reviewed` label where it needs one.

The repo's own gate (`.claude/hooks/review-gate.mjs`, `.git/claude-gate`) is retired: its hook is removed from
`.claude/settings.json` and `settings.local.json`, and git's `core.hooksPath` no longer points at it.
