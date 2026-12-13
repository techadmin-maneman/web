# Review once, on GitHub

The owner, 10 November 2026: every PR is reviewed for UI, security and logic. 13 December 2026: there is one review,
and it runs on GitHub. On every push to a pull request the three reviewers (`.claude/agents/code-reviewer.md`,
`security-reviewer.md`, `ui-reviewer.md`, on Opus) read its exact head (`.github/workflows/review-gate.yml`); every
other CI job waits on them, and the branch rules require their `review / reviewed` check, so nothing reaches CI's other
jobs, main or staging unreviewed. `/review` on the desktop is there to ask for an opinion before pushing; nothing
requires it.

1. Commit the change. List what it adds or changes, read from its diff: each new state, step, error and timing window
   (before a page or island wakes, one that never loads, sending, refused, retried, a second tap), each path it opens
   (consent, decline, erasure, number change, concurrency), and each ruling, ADR or rule it falls under; after main is
   merged in, main's new cross-cutting rules (masking, consent, tokens, words) as they apply to the branch's own code.
2. Give each line its evidence: a test by name, or a measurement. On screen, every state at 390 px, and 1440 where the
   screen has a laptop design, in Chromium, measured from before the first interaction, with third-party widgets real;
   360 px, WebKit and the technician app at 130% text only for the states the list flags as layout-sensitive (a wrap, a
   pin, a fold, the keyboard, a Safari-only API). The CI reviewers cannot open screenshots on this machine, so say what
   each one shows in numbers (a size, a place, a gap) where it matters.
3. Run `LESSONS_GLOBAL=.claude/lessons/global.json node .claude/lessons/lessons.mjs select` and cover each lesson it
   prints: its evidence, or one line on why the change cannot reach it. A CI reviewer fails a description that skips one.
4. Run by name only the CI checks the change can trip: Lighthouse only on pages whose scripts, images or markup
   change, and the guard test for each route, word, setting, secret pattern or coverage floor it touches. Never a
   folder, a project or a whole suite; CI runs the rest.
5. Push, and `gh pr create` with the list, the lessons and the evidence as its description (and the brief and the plan
   the change answers to).
6. A reviewer's FAIL is a comment on the pull request. Fix it, record the escaped class with `lessons.mjs add` (a test,
   lint rule or visual check with `--ref`; manual only with `--why`), commit, push: all three review the new head. A
   secret found in a commit is not fixed by a later commit: rebuild the branch without it and have the secret rotated.
7. Once the three pass and the rest of CI is green on a branch up to date with main, auto-merge merges it.

The repo's old gate (`.claude/hooks/review-gate.mjs`, `.git/claude-gate`) is retired: its hook is removed from
`.claude/settings.json` and `settings.local.json`, and git's `core.hooksPath` no longer points at it.
