# 0100. A refund is made once, however often it is asked for

- Status: accepted. Amended 18 November 2026: receipts for a payment refunded by ops, a part of one, and a custom order. Amended 23 December 2026: every refund, staff's or the system's, claims its payment first, and one that waits is asked again.
- Date: 2026-10-01
- Topic: Money and Books
- Amends [0045](0045-self-serve-booking.md), [0095](0095-a-booking-fsm-refuses-is-held.md) and [0096](0096-a-no-shows-charge-and-its-dispute.md), whose refunds took any failure as Razorpay's refusal (`docs/open-points.md`, item 161)

## Context

Three things refund a client: ops' refund of a booking FSM refused, and any other hold let go with its payment (`refundOnce`, `src/domain/booking/give-back.ts`); a cancellation (`src/domain/visits/visit-changes.ts`); and a no-show's ruling (`src/domain/no-shows/after-a-ruling.ts`). Each took any failure of `payments.refund` as a refusal, a 10-second timeout included. But a timed-out refund may have been made, with only its answer lost:

- the held booking cleared its claim and waited, and the console told ops to try again **or refund it in Razorpay's dashboard**;
- the cancellation and the ruling told ops to "refund it by hand in Razorpay, once".

Either way, a refund Razorpay had made could be made twice.

Razorpay's refunds take a `receipt`, which "serves as an idempotency key": a second refund of the same payment under the same receipt is refused, "Duplicate receipt found for this refund request." (https://razorpay.com/docs/api/refunds/create-normal/, "Duplicate Receipt").

## Decision

**Every refund carries a receipt of its own** (`refundReceipt`, `src/domain/money/refunds.ts`). There is one per hold (`h-<hold>`), one per cancellation (`c-<visit>`), and one per no-show ruling on a visit (`nw-`, `nc-` or `nd-<visit>`, for waived, charged and refunded on dispute). **Amended 18 November 2026:** there is also one for what is left of a payment refunded by ops (`p-<payment>`); one per part of a payment, under the key the console's drawer made when it opened (`pp-<key>`), so a part pressed again after a lost answer is made once and the next part has its own; and one per custom order refunded (`co-<order>`). Each is within Razorpay's 40 characters. So a refund can be asked for again without being made twice.

**Razorpay's silence is not its refusal.** The client (`src/providers/payments/razorpay.ts`) throws `PaymentUnanswered` where it cannot say whether a refund was made:

- a timeout or a network failure;
- a failure of Razorpay's own (5xx);
- a success it cannot read.

It answers a duplicate receipt as a refund made before, with no ID. Only a refusal Razorpay gave in words (4xx) is a refusal.

**A refund with no answer is asked for again at once, under its receipt** (`askRefund`). It is then made now, or found made before. Asked twice with still no answer, it is `unanswered`. A refusal after a first silence is also `unanswered`, since Razorpay may refuse a payment already refunded before it reads the receipt.

**A refund ops ask for is claimed before Razorpay is asked** (23 December 2026; `claimRefund`, `src/domain/money/refund-asks.ts`, migration 0322). The drawer sends its key and where the payment's refunds stood as it opened: what had gone back, was on its way or was owed; how much of that had been sent, so was not only owed; how many had failed; and how many times a drawer had asked. One statement writes the ask only where both sums and the failures still stand, no drawer has asked since with no answer, and no other drawer's is out; else Razorpay is asked nothing. The first sum can come back to what it was: Razorpay refuses what a cancel owed, and as much is then sent from another drawer or the dashboard. What was sent falls only as a refund fails, so it and the failures cannot both come back. One Razorpay refused since is no change: nothing went back, and nothing is on its way. Where the first sum or the failures have moved, the refusal is `terms_changed`; where they stand and another refund was or may have been made, it is `refund_not_due`: nothing the lists show has changed, but a refund is or may be on its way. The same drawer pressed again for the same sum is the same ask; for another sum it is refused with `refund_asked`, as the first may have been made. An ask cut off, or one Razorpay never answered, holds the payment for two minutes, as a part sent from another drawer has another receipt and both could be made; after them it can be sent again. All that is left goes under a receipt that counts every refund of the payment we hold, whatever became of it (`p-<payment>` for none, `p1-` after one, `p2-` after two), as Razorpay takes a receipt once and its page makes no exception for one that failed; the claim has just checked that count, so two sent at once are still one. One cut off is asked again under the receipt it had. A cancelled fit's advance and an add-on paid by its own link go under the same receipt; one that fails after the cancel, or after the add-on came off, is not sent again by itself, but by Finance, as its alert says. Every other receipt is one request's own, so it comes again only when that request does; where its refund has failed meanwhile, Razorpay makes no second one, and Finance send it, as the alert and the Tasks board ask. Each ask keeps its receipt and what Razorpay answered (`refund_asks.answer`, empty while it has not): a refusal under a receipt asked before with no answer is taken as no answer, whether a drawer asked first or a cancel or an add-on taken off did, whose open alert says so. Where Razorpay says the receipt was used and we hold no refund of it, one was made by a call whose answer was lost: who asked and why is kept, and the payment is held two minutes for its webhook.

**A refund the system owes takes the same claim** (23 December 2026; `settleDebt`, `src/domain/money/system-refunds.ts`): a cancel's, a no-show ruling's, an add-on's taken off, a cancelled fit's advance, and a visit's closed with its work not done. A hold's and a custom order's are claimed too, but whoever pressed for them asks again. Each debt is asked under a key of its own, once ever, and only while it is unsettled and no refund of its payment is out, its own included, so two runs of the job ask once. What it asks for is what it owes, or what is left of the payment where that is less.

- **Owed first, then asked.** A cancel's debt is on `visit_changes` and a ruling's on `no_show_refunds`; the others are written to `refunds_owed` (migration 0325), one row a debt, before Razorpay is asked. A debt not yet settled counts as given back, so no drawer offers it again. A payment made on a Checkout order let go before it was paid, by a discount code or because the client left the pincode its time was held at (ADR 0079), is owed on `dropped_orders` (migration 0351), told by Razorpay's order and never by the payment's notes, which a client can write; it does not count so, and the claim keeps a drawer's refund and this one from both being sent.
- **One that cannot be sent waits.** It stays owed, and the cron's `cancel_refunds` job asks again every quarter of an hour, whatever the debt's age. Meanwhile the app tells a client who cancelled that their refund is on its way, says only how a dispute was ruled, and the message that says it was made (a cancel's, a ruling's, a dispute's) is kept `waiting`: it is let go in the batch that settles the debt, so the client hears of it once, and only then. An ask with no answer holds its payment for two minutes, so a held booking or a custom order pressed again sooner does not reach Razorpay.
- **No wait ends in silence.** A debt unsettled for an hour is told to Finance (`refund_waiting:<key>`), who are asked to send nothing by hand, as the job still asks. That alert closes as the debt is settled.
- **Settled once Razorpay has made it, or Finance have been told.** The answer, the debt and its alert are written together, after Finance are told, so a debt is both theirs and the job's only where that write fails. One left to them is not asked for again.
- **Read as the answer comes.** A refusal is told as "may have been made" where another ask of the payment has no answer by then, as that one may be why. Razorpay's webhook marks the ask it answers as made, so a payment is let go as soon as its refund is heard of.

**What each path does with an unanswered refund:**

- **The held booking** keeps waiting, its claim let go, and ops' answer is `refund_unanswered`. The console says the refund may have been made, and to press Refund it again, never to use the dashboard.
- **A cancellation and a no-show ruling** tell ops once to look at the payment in Razorpay, and to refund it by hand only if no refund of the amount is there. Their alert for a refusal is unchanged.
- **Every alert of one** is kept as unanswered (`alerts.unanswered`, migration 0323), so the console heads it "Refund to check"; one Razorpay refused or failed is headed "Refund failed". A payment's unanswered refund has an alert of its own, by its receipt, so another refund of the payment refused later is not told in its place.

## Consequences

- The common case, a refund made whose answer was lost, is found at once and never reaches ops.
- A cancellation's refund ID is kept only when Razorpay gave one; a refund found made before has none, and Razorpay's webhook still records it (ADR 0044).
- A refund ops make by hand in Razorpay's dashboard carries no receipt of ours, so the console's advice for a refusal is unchanged: refund it there, then press Refund it, which finds the payment refunded.
- Tests: `test/node/api/refunds.test.ts`; additions to `razorpay-client`, `held-bookings`, `visit-changes` and `no-show-disputes`; the console's held-bookings spec.
