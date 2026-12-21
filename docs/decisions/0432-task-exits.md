# 0432. Each task that leaves the board is recorded, with how and who

- Status: accepted (draft: finished in this pull request with the map of task kinds)
- Date: 2026-12-21
- Topic: The ops console
- Amends [0147](0147-task-spans.md): its nightly look runs each hour and writes an exit for each span it closes.

## Context

The Tasks board is worked out by queries each time it is read: no row stands for an open task. A task leaves it when
its condition clears, when ops close it by hand, when a task written by hand is marked done, when it lapses, or when
its person is erased. Only the hand-closed and the hand-written kept who did it; nothing said how the rest left, so
Tasks could not show what was done, by whom.

## Decision

1. `task_exits` (migration 0304) holds one row for each task that left the board: its group, row and episode, the
   client it was about, its line as the board said it, the city, when it opened, how it left, the reason where closed
   by hand, who cleared it (a member of staff's e-mail, 'client', or nobody) and when.
2. The action that clears a task writes its exit: it reads that one person's board before its write and after it, and
   each task gone gets the action's how, its actor and its time, with its span closed in the same batch.
3. The look at the whole board (0147) writes an exit for each span it closes where no action wrote one: lapsed,
   erased, closed by hand, done, or another change, by nobody, at the look's time.
4. A board read by a login is not where exits are written: it is kept to that login's areas and places, so it cannot
   tell a task gone from one out of its sight.
5. Tasks' Done view lists the exits within the login's areas and places; tasks gone before this show only when, from
   their spans.
