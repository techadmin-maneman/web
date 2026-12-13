# 0394. Activity by person, area and action

- Status: accepted, on the owner's yes of 13 December 2026 to the drawings
- Date: 2026-12-13
- Topic: Access and audit
- Amends [0031](0031-access-and-audit.md): what Activity narrows by, on its page and on a client's History tab

## Context

Activity was narrowed by a kind of person and an action typed by its code, behind a button. Its lines said "deleted a
discount code", not which. A client's History tab had no choices at all. The owner asked for an action history that can
be filtered.

## Decision

1. **Three choices and the days, each applied as it is made:** who, by name; the area; what was done. They are on
   Activity and on a client's History tab.
2. **Who** lists each kind of person, then every member of staff in the log by name, those who have left among them
   (`GET /api/activity/staff`). "System" is what nobody did: a job of ours, or another system's token.
3. **An entry's area and what it did come from its name, kept in one place** (`src/domain/ops/activity-areas.ts`): 14
   areas, and Added, Changed, Deleted, Cancelled and Refused. An action of its own is sorted by its name; a call with no
   action beside it, by its method and path. A new group of actions without an area does not compile, and a new route
   without one fails a test. Nothing is stored, so the whole log can be narrowed, the entries of years ago too.
4. **A line names what was touched:** "deleted discount code TEST1". A record since deleted keeps the name its entry
   kept; a client erased is never named.
5. **A refused change always shows.** A call is left out where its own action stands beside it, logged by the same
   person within seconds. One the API refused has no action of its own, so it is never taken for another's, as it was
   where several were changed one after another (0392).

## Consequences

- A client's History also holds what was done to their chats, remedies, custom orders and proposed moves.
- The area of a path is read from a list of patterns in order, the first that matches; a path filed under another's
  address needs its own line above.
- Tests: `test/worker/ops/ops-activity.test.ts`, `test/node/apps/ops/activity-sentences.test.ts`,
  `test/node/apps/ops/dom/ops-activity-filters.test.ts` and `e2e/ops/activity.e2e.ts`.
