# The planner's and the merge rule's carry-over from #1124, #1125 and #1126

- **Asked:** "Ensure that its follow ups are addressed in the next PR that is pushed" (the owner's line on #1125, 20
  December 2026);
  for the rest, "every reviewer should-fix goes into the NEXT PR" (rulings of 20 December 2026)
- **Area:** API, tooling (the merge rule, the planner's skills and worker script, CI's auto-merge workflow)
- **Size:** M

## Means

Every should-fix the reviewers left on #1125 (/master) and #1124 (the planner skills) lands in one pull request, with
the two paths #1126's reviewers asked to hold behind the `reviewed` label. The files that decide which pull requests
wait for a person are held themselves, as money paths are. Nothing else changes.

## Now

- `scripts/lib/auto-merge.ts` holds a pull request for the `reviewed` label when a file starts with an entry of
  `SENSITIVE_PATHS` or is named in `DEPENDENCY_FILES`, which lists only `package.json` and `package-lock.json`. Neither
  `scripts/lib/auto-merge.ts`, `scripts/ci/auto-merge.ts` nor `.github/workflows/` is in `SENSITIVE_PATHS`, nor are
  `src/routes/ops/client-record` (which returns `same_as` and `number_checked` since #1126) and
  `src/domain/leads/lead-list` (which reads `sameAsSql`).
- `test/node/tooling/auto-merge.test.ts`: the case "counts a migration, a provider, a consent, an erasure, health data
  and whether a number is checked" lists the held files; the case "leaves out tests, the apps' screens, scripts and
  documentation" lists `scripts/lib/auto-merge.ts` as not held; "is known by the files it changes, in any folder, with
  no label" covers `package.json`, `package-lock.json` and `apps/ops/package.json`.
- `CONTRIBUTING.md` ("When a person must look", line 44), `docs/decisions/0205-the-pipeline-as-it-runs.md` (line 36),
  `docs/planner/README.md` (lines 15 to 19) and `.claude/skills/master/SKILL.md` (step 4, **pr-open**) say what is held:
  money or personal data and the package files. None says the merge rule's own files are held.
- `.github/workflows/auto-merge.yml`'s header already names dependency updates (#1125's CI fix); it does not name the
  merge rule's own files.
- `scripts/dev/planner-workers.ts`, `REFUSED`: refuses `git push` to `main` as `* main`, `* main *`, `*:main` and
  `*:main *`, and `git * push *refs/heads/main*`, but not a plain `git push` naming `refs/heads/main`; refuses
  `gh api *labels*` but no `gh api` merge (`pulls/{n}/merge`, or the GraphQL `mergePullRequest`); refuses
  `gh pr create *--label*` and `gh pr create * -l*`, which may also match those words inside an inline `--body`. Not
  seen in a real run (#1125's body). `.claude/skills/pr/SKILL.md` step 7 does not say how the body is passed.
- `.claude/skills/master/SKILL.md`, "Pull requests on their way": "tell the owner of each thing once"; line 2,
  **Closed without merging**, says so and runs `/pr done`, nothing about the plan; line 5, **It waits for the owner's
  label**, says it is ready once its checks pass, whether or not it holds all of `main`, and sends its worker back "when
  no other worker's pull request is open ahead of it", without saying what "ahead" is. Step 4's **pr-open** line says
  "when one is in `SENSITIVE_PATHS`", where each entry is the start of a path. "When to end" ends once each pull request
  has merged or been closed, and on stop names no open pull request that will still merge.
  `test/node/tooling/planner.test.ts` holds the order of the eight numbered lines.
- `docs/planner/README.md`: "`/master` tells you when" (line 17) and "add `hold-for-review` to keep it" (line 24).
- #1124's wording: `.claude/skills/planner/SKILL.md` line 68 ("A name is taken if …"), line 70 (a short broken line,
  "from that head, in any state: then add `-2`, `-3`. The new"), lines 85 to 87 ("if they drop it", "On their yes");
  `.claude/skills/ask/SKILL.md` line 28 ("an option the owner never offered was assumed", where
  `docs/planner/examples/before-after-photo.md` says "a reading they never gave"); `docs/planner/ticket-template.md`'s
  say-back entry, written as a fixed "2. Said back, …" with its placeholders.

## Change

From #1125's list (tick each in the pull request's description):

1. Hold the files that set the holds, as money paths are held: add `scripts/lib/auto-merge.ts`,
   `scripts/ci/auto-merge.ts` and `.github/workflows/` to `SENSITIVE_PATHS`. In `test/node/tooling/auto-merge.test.ts`,
   move `scripts/lib/auto-merge.ts` from "leaves out …" to "counts …" with the other two. Say so in `CONTRIBUTING.md`,
   `docs/decisions/0205-the-pipeline-as-it-runs.md`, `docs/planner/README.md` and /master's **pr-open** line.
2. Add `npm-shrinkwrap.json` to `DEPENDENCY_FILES`, and to the test "is known by the files it changes".
3. `REFUSED` in `scripts/dev/planner-workers.ts`: add a plain `git push *refs/heads/main*`, `gh api *pulls/*/merge*` and
   `gh api *mergePullRequest*`; and, because `scripts/lib/auto-merge.ts` trusts the `reviewed` label by its presence,
   `gh api *abel*` and `gh api graphql *` (which also covers `enablePullRequestAutoMerge`), so a worker can neither put
   a label on nor turn auto-merge on through the API.
4. Same list: try `gh pr create` with an inline `--body` holding the words `-l` and `--label` on a commit with a review
   pass. If it is refused, have `/pr` pass the body with `--body-file`; either way, say the result in the description.
5. /master, line 5 of "Pull requests on their way": ready for the label only when it holds all of `main`; "ahead" is the
   lower plan number; a held, draft or failed pull request is not counted as ahead; name the one it waits behind.
6. /master, "tell the owner of each thing once": once for each head commit, so the label is asked again after a push.
7. /master, **Closed without merging**: name the pull requests in the plan that needed it, ask the owner whether to
   replan, and count those as finished for "When to end".
8. /master, **pr-open**: "when one starts with an entry of `SENSITIVE_PATHS`".
9. /master, on stop: tell the owner which open pull requests will still merge, and offer `hold-for-review`.
10. `docs/planner/README.md`: "tells you when it is ready for it", and "to keep it from merging".
11. `.github/workflows/auto-merge.yml`'s header: name the merge rule's own files of item 1 (dependency updates are named
    already).

From #1126's reviews:

12. Add `src/routes/ops/client-record` and `src/domain/leads/lead-list` to `SENSITIVE_PATHS`, beside the number-checked
    entries, and a line for each in the "counts …" case.

From #1124's reviews (wording only):

13. `.claude/skills/planner/SKILL.md` line 68: reword "taken".
14. `docs/planner/ticket-template.md`: the say-back placeholder.
15. `.claude/skills/ask/SKILL.md` line 28: "a reading the owner never gave".
16. `.claude/skills/planner/SKILL.md` line 70: rejoin the broken line with the next.
17. `.claude/skills/planner/SKILL.md` lines 85 to 87: "if the owner drops it" and "On the owner's yes".
18. No plan pull request (owner, 20 December 2026: "Yes, drop it"): the plan and its tickets stay on the local
    `plan-<date>` branch. `/pr start` reads `PLAN.md` and the tickets from that branch, not `origin/main`; each
    worker copies its own tickets from it in its first commit and moves them to `done/`, as today. `/planner` step 4
    commits the plan on its branch and pushes nothing; its step 1 reads the last plan from the newest local plan
    branch (no pull request to look up); `/master` step 2 starts workers at once. Update
    `.claude/skills/planner/SKILL.md`, `.claude/skills/pr/SKILL.md`, `.claude/skills/master/SKILL.md`,
    `docs/planner/README.md` and `test/node/tooling/planner.test.ts` where they assume the plan is on `main`.

## Not in scope

- #1126's product should-fixes and the same-person ruling: the ticket "carry-over product fixes" of 20 December 2026.
- Any other change to the merge rule, the labels, the ruleset or the review gate.

## Done when

- Items 1 and 12: `npx vitest run test/node/tooling/auto-merge.test.ts` passes; "counts …" holds
  `scripts/lib/auto-merge.ts`, `scripts/ci/auto-merge.ts`, a file under `.github/workflows/`,
  `src/routes/ops/client-record.ts` and `src/domain/leads/lead-list.ts`; "leaves out …" no longer lists
  `scripts/lib/auto-merge.ts`; "lists only paths that exist" passes. Item 1's four docs say the rule's files are held.
- Item 2: in the same run, `npm-shrinkwrap.json`, in the root and in a folder, waits for the label with no label on it.
- Item 3: `npx vitest run test/node/tooling/planner-workers.test.ts` passes, and the worker's `--disallowedTools`
  argument carries the five new patterns.
- Item 4: the description says what the inline `--body` try showed, and `/pr` uses `--body-file` if it was refused.
- Items 5 to 9: `.claude/skills/master/SKILL.md` reads as each says, and
  `npx vitest run test/node/tooling/planner.test.ts` still passes (the eight numbered lines keep their order).
- Items 10 and 11: the README's two phrases and the workflow header read as each says.
- Item 18: the three skills and the README say the plan stays on its local branch and nothing reads it from `main`;
  `planner.test.ts` passes.
- Items 13 to 17: each wording change is in place, and
  `npx vitest run test/node/tooling/planner.test.ts test/node/tooling/docs-paths.test.ts` passes.

## Questions asked

1. Ruled by the owner on 20 December 2026 (#1125's follow-ups; the 20 December rulings, items 1, 3 and 7). **Answer:**
   "Ensure that its follow ups are addressed in the next PR that is pushed"
2. Said back: one pull request carries #1125's eleven follow-ups, the two #1126 paths held behind the `reviewed` label
   and #1124's five wording fixes, and nothing more. Is that right?
   **Answer:** "Yes, PRs 1 and 2" (20 December 2026)

## Open

- Build order: PR 1 of the plan; needs nothing first. Once merged, PRs touching `src/routes/ops/client-record` (5, 7, 8)
  or `src/domain/leads/lead-list` (2, 6, 10, 15) wait for `reviewed`.

- Item 1 takes effect only once it is on `main`, as the workflow runs `main`'s scripts: main's rule today does not hold
  this pull request, though it changes the rule. Default: the owner adds `hold-for-review` to it, and the worker says so
  when it opens.
- #1124's should-fixes are recorded only as the 20 December rulings name them (its body and comments do not list them):
  the worker reads each line named and words it to match the skill's own words.
- Item 4 needs a commit with a review pass to try; if the review gate stops the command first, as in #1125, say so
  and use `--body-file` anyway.
