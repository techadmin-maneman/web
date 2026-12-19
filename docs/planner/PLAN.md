# The plan

The planner's one source: which pull requests come next, what each holds, and what each needs merged first. `/planner`
writes it from the tickets in `docs/planner/tickets/`; `/pr start <n>` builds a worker's `HANDOFF.md` from one row and
its section. Whether a pull request is open, merged or waiting is read from GitHub by its branch, not kept here.

Next pull request number: 1

No plan yet.

<!--
The shape /planner writes, kept here so every plan reads the same. The "Next pull request number" line stays above
the plan: numbers are never used twice, as `/pr` names each worktree by one.

## Week of <date>

| PR  | What it does | Tickets | Size | Needs first | Branch |
| --- | ------------ | ------- | ---- | ----------- | ------ |
| 1   | <plain words> | [<slug>](tickets/<file>.md) | M | None | plan/1-<slug> |
| 2   | <plain words> | [<slug>](tickets/<file>.md) | S | 1 (plan/1-<slug>) | plan/2-<slug> |

### PR 1: <title>

- **Tickets:** <links>
- **Change:** <the tickets' Change bullets, merged, in build order>
- **Start from:** <files, with line ranges where a file is long>
- **Checks by name:** <the tests and guards this change can trip, from .claude/rules/review-before-push.md, step 3>
- **Done when:** <the tickets' Done when, merged>
-->
