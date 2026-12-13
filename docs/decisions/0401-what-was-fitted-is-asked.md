# 0401. What was fitted is asked when a visit is closed by hand

- Status: accepted, on the owner's yes of 13 December 2026
- Date: 2026-12-13
- Topic: The ops console
- Amends [0105](0105-a-consultation-and-fit-in-one-visit.md): a one visit closed by hand as done says what was fitted

## Context

Ops close a visit by hand where the technician's phone was lost before it sent the work. On a consultation and fit in one
visit, the phone's piece step is what says which hair patch was fitted, and so what the client owes. Closed by hand
without it, the visit stood undecided: its invoice was raised at the plain first fit's price, the client was asked for
nothing, and no task said so.

## Decision

1. **The console asks for the client's choice** where no piece step reached us and the visit is closed as done: one of the
   hair patches offered that day, fitted then or its first fit to be booked, or that they decided against it, as the
   technician's app asks it. Without it the visit does not close. The choice is written with the close, in one batch,
   and in its audit entry. A piece step that lands as ops close begins the close again from what it says.
2. **The close then goes as the phone's own would**: a payment link and Care's row for the sign-off; a first fit to
   book, with the hair patch chosen; or a free consultation, with anything paid given back.
3. **A client who has paid for a hair patch in the app was fitted with that one, or with none**, so no other is offered,
   and that one is, even if it has since been switched off. One whose payment has been given back chooses afresh, and is
   asked to pay for what was fitted.
4. **An invoice is never raised for a visit nobody has decided.** Finance are told of one closed as done
   (`invoice_undecided`): a phone's close with no piece step, or one ops closed by hand before this.
5. **A choice refused because the visit has changed since the panel opened** is asked again, against the visit as it
   now stands, with the times and the reason kept. One the technician's phone has since recorded otherwise is refused
   too, so ops never close a visit on another choice than the one they made: they are told that the technician's record
   has come in, and close it on that.
6. **What fails after the close leaves it standing.** Finance are told of a payment link that may not have been made
   (`payment_link:<visit>`); a payment to give back is on the Tasks board. A fit the phone records just as ops close
   the visit as fitting nothing charges nothing, and ops are told (`fit_undone:<visit>`).

## Consequences

- A visit closed as partly done or a no-show asks nothing, and stays to be followed up as before.
- Tests: `test/worker/ops/ops-visit-changes.test.ts`, `test/worker/vendors/books-invoices.test.ts`,
  `test/dom/ops-visit-changes.test.ts`.
