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
- Messages named a stranger "Number we don't know", opened on nothing, and its chips had no counts. The owner ruled
  on 25 November that a stranger shows their number, and that the chats page is "Chats".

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
   - A technician in training is said across their row, "Training, not taking visits", on each day their training
     holds, from the board's `training_until` ([0278](0278-a-technician-in-training-takes-no-visits.md)).
   - The legend the week draws sits beneath the day too.
4. **Chats:**
   - The chats page within Messages is "Chats": its heading, its tab and its trail. The entry stays "Messages".
   - A chat from a number we don't know is listed by that number
     ([0138](0138-strangers-in-the-inbox.md)'s stranger).
   - At a desk the first chat opens beside the list until another is chosen; a phone lists.
   - The conversations read counts the chats waiting on us, the caller's own still open, and waiting on the client,
     over the list's search and city. Their chips carry the counts. Closed and All carry none, as the redesign draws
     them.

## Consequences

- Left, each with its reason:
  - Dispatch's date and view under the title, and a Day map button beside them. They sit in the head, where the page's
    own day is kept.
  - Chats as three panes the page's full height, with no title. The console's pages keep their head.
  - New chat. Starting a WhatsApp chat ourselves needs a template message, which no route sends yet.
- Tests:
  - `test/worker/ops/ops-tasks-board.test.ts`, `test/node/apps/ops/dom/ops-task-views.test.ts` and
    `e2e/ops/tasks-owners.e2e.ts`;
  - `test/worker/care/inbox.test.ts` and `test/dom/ops-messages.test.ts`;
  - the Dispatch and Messages e2e.
