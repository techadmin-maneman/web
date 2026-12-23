# A refund the system sends waits for one already being sent

- **Asked:** "sure" (23 December 2026), to the follow-up of [refund-sent-on-a-changed-sum](2026-12-23-refund-sent-on-a-changed-sum.md) put to the owner in four points, below
- **Area:** API
- **Size:** M

## Means

Every refund goes through one check, whether staff or the system sends it. Where one is being sent for a payment, the system waits and asks again by itself. Nothing owed is left unsent because it waited.

## Now

- A refund from the console claims the payment first (`refund_asks`, `src/domain/money/refund-asks.ts`), so of two drawers one is refused.
- A cancelled visit (`src/domain/money/cancel-refunds.ts`), a no-show ruling (`src/domain/no-shows/after-a-ruling.ts`) and an add-on taken off (`src/domain/money/add-on-refunds.ts`) do not. The first two have a job that asks again; the third has none.
- A payment refunded whole has one receipt until a refund of it fails. After a cancel's own refund is refused, or was made and its request cut off, the whole of what is left can use a receipt Razorpay has already taken, and nothing is sent.

## Change

- The system's refunds take the same claim. Where it is held, or a refund may be on its way, they wait and are asked again by a job; the client is told nothing untrue meanwhile.
- An add-on taken off has a later run that asks again until its refund is made or handed to Finance.
- What is left of a payment can always be sent whole.
- The small points left by the reviews of the pull request before: each alert's heading is read again as the answer comes, an advance or an add-on's link that failed before the cancel is asked once by one of the two ways, and a refund that fails and is later processed does not let an open drawer's go.

## Not in scope

- What is owed, and when. Nothing on screen but an alert's heading.
- Refunds made in Razorpay's own dashboard, which count once Razorpay tells us.

## Done when

- Random histories of drawers, cancels, rulings, add-ons, advances and custom orders, with answers lost, late and refused: no two refunds for one debt, none above the payment, and each debt sent, or with Finance, once all has settled.
- Each kind that waited is sent within one run of its job after the payment is let go, and a wait never ends in silence.
- After a cancel's refund is refused, or made and cut off, the whole of what is left goes.

## Questions asked

1. May this be built now, before the next production release? Suggested: yes. **Answer:** "sure"

## Open

None.
