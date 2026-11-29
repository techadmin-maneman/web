# 0332. The rest of the screens, as the redesign draws them

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The 25 November design-vs-built audit's screen gaps (its item B) left these after a technician's pages
([0330](0330-technicians-and-their-pay-as-drawn.md)) and a client's ([0331](0331-a-clients-pages-as-drawn.md)):

- Tasks' head said 1,693 open while its All chip said 189.
- Dispatch had no Book a visit, no initials on its rows, no word for a technician in training, and no legend under the
  day.

## Decision

1. **Tasks** counts what its head counts.
   - The tasks read gives each group its overdue, unowned and the caller's own, over every task it read, not only the
     fifty it lists.
   - A group listed whole counts its views from its rows.
   - A group that lists only its longest waiting takes its own counts, put right for anything taken or closed on the
     page.
   - A client's search counts the rows it finds.
   - The head reads "176 open, 142 overdue", and the columns Task, Client, Due and Assigned.
2. **Dispatch's head** books a visit for any client. It finds them first, then opens the panel their own page books
   from, on what their page would offer. The board is then read again.
3. **Dispatch's day:**
   - Each row has the technician's initials.
   - A technician in training is said across their row, "Training, not taking visits", from the board's own
     `in_training` ([0278](0278-a-technician-in-training-takes-no-visits.md)).
   - The legend the week draws sits beneath the day too.

## Consequences

- Tests: `test/worker/ops/ops-tasks-board.test.ts`, `test/node/apps/ops/dom/ops-task-views.test.ts`,
  `e2e/ops/tasks-owners.e2e.ts`, and the Dispatch e2e.
