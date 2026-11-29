# 0331. A client's pages, as the redesign draws them

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The 25 November design-vs-built audit's screen gaps (its item B) found the clients list and a client's record short of
what the 22 November redesign draws. The list led with its search, and named its first column "Name". The record's
Visits left a closed consultation without a state, and said nothing of where a discount code goes. Payments had no
method, and its free visits ran into one line. History was one untitled list, its activity under day headings, with
no count of the issues the client raised. At a glance gave the replace-by date in place of the hair system, where the
owner ruled on 25 November that it gives both.

## Decision

1. **The clients list** leads with its views, and the search sits at the row's end. Its first column is "Client". The
   city is the header's (ADR 0225), as the technicians' roster has it.
2. **Visits:** a visit closed with no outcome kept, as a consultation is, reads "Done". A note beneath the table says a
   discount code is added when booking, or on a booked visit's row.
3. **Payments:** a Method column ("UPI", "Card", Razorpay's other names as it gives them), and "For" heads what a
   payment was for. Free service visits are rows: Left, Use by, and From. From says where the visits held came from:
   referral rewards, remedies with their reason, visits given by ops, or carried over from the import. The record and
   the credits route both answer it (`credits.from`), so a change made from the page shows at once.
4. **History** is two cards side by side, as `Split` draws them:
   - Summary: First fit, Service visits, Replacements, and Issues raised, with how many are open. Its count is the
     client's issue log, as the app's issues read it ([0259](0259-the-issue-log.md)).
   - Activity: for whoever may read the log, the record's entries on the shared `Timeline`, newest first. What was
     done comes first, then when, which opens what the log kept. The client's own lines are ringed, ours are filled.
5. **At a glance** gives Hair system, as its piece's base names it (the newest fitted in wear), and Replace by beside
   it, as the owner ruled. A client wearing none is said in words on Hair system, "None fitted" or "Not recorded"
   ([0059](0059-a-clients-history.md)'s case for words), so Replace by is a gap, as every gap is drawn.

The record's additions are the ops record's own (`history.hair_system`, `history.issues`, `credits.from`). The client
app's history is read by the same function and does not change.

## Consequences

- A client's Care person was already in the head, where a chat gave them one ([0131](0131-care-people.md)), and only
  for those who may read chats; the audit's client had none.
- Tests: `test/worker/ops/ops-client-record.test.ts`, `test/worker/money/ops-credits.test.ts`, the client pages' e2e
  (`clients-page`, `clients`, `clients-money`, `activity`) and `test/node/apps/ops/ops-content.test.ts`.
