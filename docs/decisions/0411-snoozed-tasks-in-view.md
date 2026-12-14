# 0411. Snoozed tasks in view

- Status: accepted, on the owner's approval of 14 December 2026
- Date: 2026-12-14
- Topic: The ops console
- Amends [0303](0303-snoozing-a-task.md): a snoozed task is listed on a tab of its own, and can be put back

## Context

A task snoozed left Tasks altogether until the next morning (0303), so nobody could say what had been put off or by whom,
and one snoozed by mistake could not be taken back.

## Decision

1. **Tasks has a Snoozed tab** beside its list, with how many: each task, whom it is about, when it comes back and who
   snoozed it, the first to come back first. It reaches as far as the person's own list does, by department and city, and
   it is in the page's address, so a page opened again is still on it.
2. **Unsnooze puts a task back on the list now**, due when it was due. It asks what snoozing asks, Act in the department
   that decides the task, and is audited (`task.unsnooze`). One already back, as its morning came or a colleague woke it,
   answers as done.
3. **Nothing else is done to a task while it is snoozed.** It is unsnoozed first; the list's own counts still leave it
   out.

## Consequences

- `GET /api/tasks` answers the snoozed tasks beside the groups, whole, since a day's are few.
- Tests: `test/worker/ops/task-snoozes.test.ts`, `e2e/ops/tasks-snoozed.e2e.ts`.
