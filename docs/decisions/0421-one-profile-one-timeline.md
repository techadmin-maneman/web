# 0421. One profile a person, and their Timeline first

- Status: accepted, on the owner's yes of 20 December 2026
- Date: 2026-12-20
- Topic: The console
- Amends [0413](0413-leads-for-growth.md): what has passed with a lead is on their Timeline, not under Follow-up

## Context

A person's page holds each kind of record in a tab of its own, so nobody could read in order what had happened with
them: a call is under Follow-up, the visit it led to under Visits, what they paid under Payments.

## Decision

1. **The page opens on a Timeline, a lead's and a client's alike:** one list, newest first, of contacts logged,
   follow-ups set, how they reached us, when they were lost, reopened and first fitted, chats, tasks opened and closed,
   visits booked, moved, cancelled and done, payments and refunds, custom orders, try-ons, consents, and staff's notes.
   Each line says when, whose it was and what, opens its record, and can be narrowed to its kind.
2. **`GET /api/clients/{id}/timeline` reads it from the records themselves** (`src/domain/timeline/`); nothing is written
   for it. Whoever may open the page may read it. It answers facts, and the console words them.
3. **A chat is a line a day in India**, with how many messages and the last of them. Our automatic messages and the
   buttons they pressed are left in the chat.
4. **A task's two lines are its span's** ([0147](0147-task-spans.md)), which the cron writes each night, so a task
   opened today is on the Timeline tomorrow and in the open tasks above it now.
5. **A contact's audit entry keeps when its follow-up was for** (`follow_up_at`), as the next one takes its place. One
   set before that reads only that it was set.

## Consequences

- A visit that kept no closing time is dated by its start.
- The audit log is kept for a time, so a loss, a reopening or a follow-up older than that leaves the Timeline.
