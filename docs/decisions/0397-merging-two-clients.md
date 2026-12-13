# 0397. Merging two records of one client, and editing a name

- Status: accepted, on the owner's approval of 13 December 2026
- Date: 2026-12-13
- Topic: The ops console
- Amends [0242](0242-client-record.md): a client's name is corrected there, and two records of one client are merged
- Amends [0306](0306-the-people-screens-to-the-22-november-redesign.md): the hair profile shows what is true now (its point 4); what it was is in its history

## Context

A client who wrote or booked from a second phone was two people to us: two chats, two histories, and money on whichever
record was paid from. Whoever writes is now a lead ([0396](0396-whoever-writes-is-a-lead.md)), so there would be more of
them each week. A name could be given where there was none, never corrected. And each value of the hair profile had the one
before it beside it, which crowded out the value that counts.

## Decision

1. **Care managers and admins alone edit a name, merge, or take a number off,** in one drawer on the client's page. They see
   both records and the client as they will be, whichever they keep, before they merge, and say they spoke to the client on
   both numbers, which is kept in the log with the merge. It cannot be undone.
2. **The record kept decides the name and the number they sign in with.** It takes the other's name or number only where it
   has none. The other's number goes on being theirs: what they write, call, book or stop from it is theirs, and it finds them
   in the console. It signs nobody in, unless they are left with no number that does: then they sign in with the last of them.
3. **Everything else becomes the kept client's,** in one batch, so all of it moves or none does: visits, payments, credits,
   consents, chats, hair profile, notes, tasks. The last word given on either record stands, so a STOP from either number
   stops both. Records written once may change in this alone, which their triggers hold them to.
4. **What a client has one of, they still have one of.**
   - **Address:** the kept record's, unless the other's is more needed: for a visit to come, which counts before a time held
     and not yet paid for. The merge is refused while both have visits to come in different cities, or while a visit would go
     to the other's address, in another city, for want of one of its own. The preview shows the address.
   - **Hair patch worn:** the last fitted; the one before it was replaced the day that was fitted.
   - **Hair profile:** what was measured last, whole, with the stage the client told us where it holds none. The client's own
     answers on one never stand in for a measurement on the other. Remedies tried, and skin and allergies, are kept as both tell them: neither was told
     with the other in view, and the technician must see an allergy told to either.
   - **Try-on look kept:** the kept record's own, the other's where it has none. **Invite card:** the kept record's own, and
     none where the last word on cards given on either record is no. A merged record's is drawn no more.
5. **The record let go keeps its row, empty,** with `people.merged_into` naming the client, and `erased_at`, so whatever
   passes an erased record by passes it by too. An old link, one signed for it, an order open at Razorpay or an invite
   already shared finds the client through it. Merged again, it goes on with them. What only it did stays with it and is read
   with the client's own: its changes of number, its sessions and codes. `src/domain/merging/merge-records.ts` lists every
   table, moved or not.
6. **What reaches it late follows within the hour:** a request that had read whose it was a moment before the merge may write
   to it after. An hourly job looks for that for a day, and moves one record's a run. An erasure moves it first, so it is
   weighed and erased with the rest, and erases nobody where it cannot.
7. **Invoices already issued do not change.** Where both had a customer in Books, the one let go keeps its invoices there, and
   a payment recorded under it is invoiced to it (`payments.books_customer_id`). Where only one had a customer, or a lead in
   the CRM, it is the client's. A second CRM lead is blanked, and noted there as merged.
8. **Their friends and their reward stay.** The code they shared from either record credits the client. An invite between the
   two records is nobody's, and a reward both were given for one invite counts once.
9. **A second number can be taken off,** asked once more before it goes. It is nobody's from then on: whoever writes from it
   next is a new lead, and it finds the client nowhere. Their chat on it closes and lets the number go, stays on their page
   with what was said, after those that can be answered, and can be answered no more. The number they sign in with goes only by a change of number
   ([0042](0042-client-profile.md)).
10. **An erasure covers every record merged into theirs, and every number,** as does the copy of their data.
11. **No audit entry of these holds a name or a number** ([0031](0031-access-and-audit.md)): who, when, and which records.
12. **The client's page says the day they became one,** "Client since 3 Dec 2026". The hair profile shows current values, with
    each change, who made it and when, in its history. What the client told us themselves is said once, where it was new.

## Consequences

- A column naming a person must be given its place in `merge-records.ts`, or `test/node/database/merging.test.ts` fails.
- Nobody is merged while the database is being restored: the rule that both records stand is aside then, so the rows can be
  put back (`docs/runbook/restoring-d1.md`).
- A merged record reads as erased wherever only `erased_at` is asked of. What must tell them apart asks `merged_into`.
- Tests: `test/worker/ops/client-edit.test.ts`, `test/worker/merging/second-number.test.ts`,
  `test/worker/merging/merged-record.test.ts`, `test/worker/merging/one-client.test.ts`,
  `test/node/database/merging.test.ts`, `e2e/ops/clients-edit.e2e.ts`.
