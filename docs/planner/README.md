# Planning and building a change

How a one-line ask becomes a merged pull request, with each step started fresh so no session carries more than its
step needs.

1. **Ask.** Type `/ask <the ask in a line>` in Claude Code. It reads `glossary.md`, the code map in
   `docs/start-here.md` and the code the ask touches, asks what you mean one question at a time, says the meaning back,
   and on your yes writes a ticket in `tickets/` (the shape is `ticket-template.md`; the bar is `examples/`).
2. **Plan.** Type `/planner` when the tickets for a batch are in. It groups them into pull requests, orders them by
   what each needs first, writes `PLAN.md`, and shows it to you. On your yes it commits the plan and its tickets
   through the usual review (`.claude/rules/review-before-push.md`).
3. **Build.** Type `/pr start <n>` in the main folder. It makes a git worktree for that pull request beside the main
   folder, on its own branch from `main`, and writes `HANDOFF.md` there: the goal, the tickets in full, where to start
   reading and the checks to run. Open that folder in a new window and type `/pr`. The worker reads `HANDOFF.md` and
   nothing else first, builds, keeps `HANDOFF.md` current, and hands over to a fresh session before its context fills.
4. **Ship.** The worker moves the tickets it built to `done/`, then reviews and opens the pull request as
   `.claude/rules/review-before-push.md` says. After the merge, or a close, `/pr done <n>` removes the
   worktree and, where git allows, its local branch.

`test/node/tooling/planner.test.ts` holds every ticket to the template, fails the usual ways of writing a phone
number or a price in the planner's docs (`/ask` reads for the rest), and holds every link in `PLAN.md` to a ticket
that exists, live or done. The docs-paths test fails a live ticket or one of the three skills whose paths have moved.
`HANDOFF.md` is git-ignored: it belongs to one worktree.
