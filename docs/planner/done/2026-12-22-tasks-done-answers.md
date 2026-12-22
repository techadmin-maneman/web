# What the Tasks Done pull request left open

- **Asked:** "gowith your recommendations" (the owner, 22 December 2026, to the 12 questions PR 15, #1149, left in its description)
- **Area:** console, WhatsApp chats
- **Size:** M

## Means

Tasks close only when the thing they ask for has really happened, and the small defects PR 15's reviews left are fixed.
Answers 1, 3 and 6 keep what #1149 built (decision tasks close by the decision or by hand; a call leaves Consultation
request and First fit to book open; Done's drawer about nobody kept is titled with the kind of task). Answers 7 and 9 are
Books work, in PR 20.

## Now

- #1149 closes the WhatsApp reply task on any logged contact, a "no answer" too (`src/domain/leads/next-contact.ts`, `answered()`).
- A client's page has no way to log a call, a claim keeps one note, and an order for a custom order stays at the warehouse
  (`src/domain/purchasing/purchase-orders.ts`, `moveDelivery`).

## Change

- Answer 4: the WhatsApp reply task closes on a call that reached them, not on "no answer" or "wrong number"
  (`src/domain/leads/next-contact.ts`, `answered()`; today's tests hold the opposite on purpose). Our WhatsApp reply
  still closes it.
- Answer 5: a message from a number its lead no longer uses starts a new chat, not the old lead's.
- Answer 8: Care may cancel a free custom order only while its purchase order is drafted. Once approved, the cancel needs
  Supply chain MANAGE, the right cancelling a purchase order needs. Amends ADR 0428 point 6 and its test.
- Answer 10: "Bookable ahead" below one client's own interval is refused as "a client's own service interval".
- Answer 11: a long supplier name wraps in Claims at 768 and 1024 px, so the table does not scroll sideways.
- Reviews of #1149, each with a test that fails without it:
  - `Visit of <date>` uses the visit's own date (`facts.starts_at`) in `apps/ops/src/tasks/DoneTasks.tsx` and
    `apps/ops/src/lib/task-links.ts`, one helper;
  - the nightly look's lapsed exit of an erased client's task keeps no line or facts (`src/domain/ops/task-spans.ts`);
  - `src/routes/tech/jobs.steps.ts:158`: `recorded` ends before a `tellOfArrival` failure is thrown on;
  - `readFirst` (`src/domain/field/job-events.ts:118`) and `boardTimesAhead`'s null.
- From PR 17's questions (#1146; the owner, 22 December 2026 08:43: "Ok with you recomendations"):
  - a city login's printed purchase order carries the supplier's item codes and pack sizes, on the print only and with no
    price list (`apps/ops/src/purchasing/OrderSheet.tsx:68,97,103`);
  - no change: a reprint shows the delivery place's current address.
  - an order carrying a client's custom order may go to a hub or stockroom too (the owner, 22 December 2026 08:45: "Yes for
    custom orders going to hubs and stockrooms too"). PR 17 holds it at the warehouse for the client's privacy
    (`moveDelivery`, `src/domain/purchasing/purchase-orders.ts:404`; the read-only place in `OrderPanel.tsx`). Lift that
    only with this: a login that may not see the client gets no name, id or link to them, in the order, its receipt, its
    print or the API's answer; one that may see them does. The piece lands at the place and stays kept for that client.

Drawn first, for the owner's yes:

- Answer 2: "Log a call" on a client's page, copied from a lead's, in the right `FormDrawer`. It closes that client's call
  tasks: recall_call, at_risk_client, fit_unsigned, low_rating, message_undelivered, visit_not_begun, late_for_next_visit.
- Answer 12: 601 to 1280 px. In Done, By beneath How and a long name whole; in the Ledger, Reference beneath Date; the
  Books badge on one line in the Ledger and Claims.
- A claim keeps each note, labelled in its drawer: sent with, settled with, withdrawn for (`supplier-claims.ts:224-258`,
  `Claims.tsx`; needs a migration).
- A hand-written task's own text in Done, on the phone and beside a client.

## Not in scope

- The tasks PR 15 already closes by themselves.
- Books entries: PRs 20 and 22.

## Done when

- A "no answer" call leaves the reply task open, and a call that reached them closes it, each by a test.
- A custom order's purchase order is received at a Gurgaon stockroom by Gurgaon ops: one who may not see its client is
  sent no name or id, and the piece is still kept for that client.
- Each other line above has its test, and each drawn part matches its approved picture at 390 and 1440, and 601 to 1280.

## Questions asked

1. The 12 questions of #1149's description, each with a suggestion. **Answer:** "gowith your recommendations"
2. PR 17's four, and custom orders delivered to a hub or stockroom. **Answer:** "Ok with you recomendations", then "Yes for custom orders going to hubs
   and stockrooms too"

## Open

None.
