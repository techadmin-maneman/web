# 0437. What of a flow is locked

- Status: accepted
- Date: 2026-12-22
- Topic: Messages and the CRM

## Context

The flows of messages are rows that ops will edit ([0436](0436-flows-as-data.md)). Some messages must not be lost or
held back by an edit: the sign-in code, what tells a client of their money, the technician's arrival, and those that
answer something the client has just done.

## Decision

1. **Three flows are locked whole:** Payments and refunds, Sign-in code, and Account and privacy. They are shown, and no
   one may change them.
2. **In the rest, a lock is on a step.** One locked "all" may not change. One locked by its "place" may have its words
   changed, be switched off and have steps added after it, and may not be delayed or sent another way.
3. **A message that goes at once is locked by its place;** one that tells of money, and the arrival, is locked whole.
4. **Every branch or wait before a locked step is locked whole.** Otherwise an edit there would delay the message or send
   it another way.
5. **Locks are kept on the flow, not in its versions,** so no edit loosens one: a version that leaves out a locked step
   has a problem and cannot be published. Locks that cannot be read are told of, and count as everything locked.
6. **Where a flow has a step locked "all", so are its first step, what starts it, whom it is for, when they leave it, and
   its being on.** Each could otherwise keep the locked step from being reached.
7. **A branch on consent only chooses the path.** It is not what keeps a client safe, so it need not be locked: the engine
   checks consent itself before every message, and publishing checks that a flow that needs it asks for it.

## Consequences

- A lock changes by migration, in a release.
- The sign-in code's flow is a picture of it: the code itself is sent as before and reads no row
  ([0435](0435-whatsapp-templates-in-the-database.md)).
- Editing, when it comes, holds each edit to these locks, 6 among them, with a test for each. Today nothing writes to
  the tables, and `publishProblems` checks only that a locked step is there.
- Rule 7 is not built either: there is no engine to check consent, and publishing does not yet look for a flow that should
  ask for it. Both come with the parts they name.
- Tests: `test/node/flows/seeded-flows.test.ts`, `test/node/policy/flows.test.ts`.
