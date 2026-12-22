# A refund that failed keeps its task until all of it is sent, or Finance closes it with a reason

- **Asked:** "Go with B" (22 December 2026), to the question below
- **Area:** money, console
- **Size:** S

## Means

When a refund fails and a smaller one is made after it, Finance's task stays and shows what is still to be sent. It goes when the rest is sent, or when Finance closes it by hand and says why.

## Now

- A refund that fails opens a task for Finance. Any refund made on that payment since takes the task away, however small (`src/domain/money/payment-refunds.ts`), so what is left can be forgotten. The alert about the failure stays until someone closes it.
- Nobody can close that task by hand (`docs/decisions/0434-task-exits.md`).

## Change

- The task stays until as much has been sent as failed, and shows what is left.
- Finance can close it by hand with a reason: that less was agreed, or in their own words. Done shows the reason. Close shows only once part of it has been sent.
- Close and Assign on every task ask in the right drawer, not at the foot of the task.
- While some is left, the client's delayed refund shows that amount. Once the task is closed for less, only the refund that was sent stays.
- The client reads that the refund was sent again only once all of it was.

## Not in scope

- Sending a refund from the console, and the alert about a failed refund.

## Done when

- A refund fails and a smaller one is sent: the task shows the difference. Sending the difference, or a reason, takes it away; a second refund that fails is counted once.

## Questions asked

1. A refund fails, then Finance sends a smaller one: does the task go, as today, with the alert left (A), or stay with what is left, to be closed with a reason (B)? **Answer:** "Go with B"
2. Is the drawing right, with the client's delayed refund showing what is left (A)? **Answer:** "ok with the drawings"
3. Can Finance close the task when nothing has been sent since the refund failed? Suggested: no. **Answer:** "Go with your recommendations"

## Open

- To check by a test first, read in the code and not yet seen to happen: two part refunds fail, and one is made again before the console hears of the other. That other must still get its alert and its task.
- Two tests fail when a run crosses midnight in India, and this pull request mends both, each shown failing at that time first: `test/worker/platform/schema-snapshot.test.ts` (a price dated the day its migration ran, `migrations/0281_own_patch_service.sql:16`) and `e2e/tech/safety.e2e.ts:168` (its clock goes two minutes on, past midnight).
