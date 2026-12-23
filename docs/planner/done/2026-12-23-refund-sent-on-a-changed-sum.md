# A refund is refused when another was sent since the drawer opened

- **Asked:** "why does the 2nd person get a task for refund? That should be handled by just one person, right?", then "yes, go ahead with checking the amount" (23 December 2026)
- **Area:** console, API
- **Size:** S

## Means

One refund is handled by one person. The Tasks board is shared, so two people can have the same payment's refund open. Once one of them has sent it, the other is refused and told
the sum has changed, as someone closing a refund already is.

## Now

- `POST /api/payments/{id}/refund` takes a part of what is left of the payment, with a key made once by each drawer (`src/routes/ops/payment-refunds.ts`). The key stops a second press from the
  same drawer, not a send from another one.
- `refundPayment` (`src/domain/money/payment-refunds.ts`) refuses a part larger than what is left of the payment, and nothing else about the sum. A task can ask for less than that.
- A payment refunded whole is keyed by the payment, so it goes once whoever asks (`refundReceipt`).
- Closing a failed refund for less sends the sum it was opened on, and is refused where that has changed (`src/domain/ops/task-closures.ts`).

## Change

- The refund drawer sends what had been refunded, and was on its way, when it opened. The API refuses the refund where that has changed since, and asks Razorpay for nothing.
- Two sent at the same moment: one goes, the other is refused.
- The drawer then says so with the refusal closing already has, and shows the sums as they now are.
- A refund that failed since the drawer opened counts as a change too.

## Not in scope

- Who may send a refund, and whose a task is: a task's owner stays a label on it.
- A custom order's refund, which is always whole.

## Done when

- Two drawers opened on one payment, each sending a part: the first goes, the second is refused, and Razorpay is asked once. The same with both sent at once.
- The same drawer pressed twice still sends once and is not told the sum changed.
- A refund that Razorpay refused, or never answered, can be sent again from a drawer opened after it.
- The refusal is seen at 390 and 1440, in the words closing a refund uses.

## Questions asked

1. How to stop the second refund? Options: 1. check the amount as it is sent; 2. only the task's owner may send. Suggested: 1. **Answer:** "yes, go ahead with checking the amount"

## Open

- The console and the API are released together; a drawer opened before the release sends no sum, and is refused. Its old words have no line for this refusal, so it says "That didn’t work. Try again."
