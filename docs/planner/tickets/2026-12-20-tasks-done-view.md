# A Done view on Tasks

- **Asked:** "Done view on Tasks" (the heading of ask 23 in the owner's tech plan for the week of 21 December 2026; the
  asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** L

## Means

Tasks gets a Done view that lists every task that left the board, with how it left and who cleared it, over a date
range. From now on each exit is recorded; tasks that left before this ships show only when.

## Now

- Tasks are worked out by queries each time the board is read; no row stands for an open task
  (`src/domain/ops/tasks.ts`,
  `src/policy/tasks.ts`).
- A task leaves the board in five ways: closed by hand with a reason (12 groups, `task_closures`,
  `migrations/0056_task_owners.sql`, actor kept; `src/domain/ops/task-closures.ts`); a hand-written task marked done
  (`staff_tasks.done_by`, `src/domain/ops/staff-tasks.ts`); its condition clears (a logged contact, our chat reply, a
  booking, a visit done, marked lost, a follow-up date moved, a payment recorded), which writes nothing; lapsed after 60
  days (`TASK_LAPSE_DAYS`, `src/policy/tasks.ts`, line 156); or the person erased.
- A snooze only hides it until 10 am the next day (`SNOOZE_UNTIL`, `src/policy/tasks.ts`, line 141).
- `task_spans` (`migrations/0126_task_spans.sql`, `docs/decisions/0147-task-spans.md`, `src/domain/ops/task-spans.ts`)
  records each hour a task was open.
- The Tasks screen shows the board, with the snoozed tasks and the alerts each a tab away
  (`apps/ops/src/tasks/TasksScreen.tsx`).

## Change

- When a task leaves the board, a new `task_exits` row records its group, subject, when, how and who.
- How is one of: closed by hand (with the reason), done, call logged, chat replied, visit booked, visit done, marked
  lost, follow-up moved, payment recorded, lapsed, erased, or other change. Who is the person behind that event where it
  has one, else the system. `task_exits` carries `person_id`, so `test/node/database/personal-data.test.ts` covers it
  and erasure blanks the subject.
- The board compares the tasks it finds with those it found last time and writes an exit for each that went, taking how
  and who from the event that cleared it.
- A Done view on Tasks lists exits with the shared date range (PR 3), filtered by group, how and who. It uses Tasks'
  place scoping (`inOwnAreas("view")`, as `GET /api/tasks`), so each login sees only its own areas' and places' exits.
- The Timeline's task lines (ask 7, PR 5) are finished here with each exit's how and who.
- Tasks that left before this ships show only when (from `task_spans`).
- Built from: "Tasks, Done | Done as a second view beside Open; list page with the date range; row opens the task
  read-only" (the plan's row for ask 23).

## Not in scope

- Reopening a task from Done, or changing how tasks are worked out or closed.
- Snoozing and the lapse rule, which stay as they are.

## Done when

- A task cleared today by each route (each "how" above) appears in Done with its how and who.
- Last week's tasks appear in Done with their time.
- Done filters by the date range, group, how and who, and a row opens the task read-only.
- A city login sees in Done only its own places' exits.
- `test/node/database/personal-data.test.ts` covers `task_exits`, and an erased person's exits keep no subject.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 23 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Done view on Tasks"
2. Said back: every task that leaves the board is recorded with how and who, and a Done view lists them over a date
   range with filters; tasks gone before the change show only when. Is that right? **Answer:** the owner approved the
   whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Needs PRs 3 and 5 merged first: the shared date range from PR 3, and PR 5's Timeline, whose task lines this pull
  request finishes with how and who.
- The plan's row says "a second view beside Open"; Tasks on `origin/main` already has the snoozed tasks and the alerts
  a tab away, so Done is one more view beside those.
- Built in PR 15 with asks 12 and 37.
