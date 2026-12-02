// Where a one visit's hair system stands with the client on this phone (docs/decisions/0358-the-fit-is-paid-before-it-
// starts.md): the card's word, or the ask the phone still holds to send, as ./FitApproval.tsx draws it.

import type { Job } from "../api.ts";
import type { Queued } from "../store/outbox.ts";

/**
 * unasked: not sent for the hair system chosen; asked: the client is to approve and pay; not_this_one: they asked for
 * another; paid or free: the fit may start; other_paid: another hair system was paid for, which ops give back first.
 */
export type FitStanding = "unasked" | "asked" | "not_this_one" | "paid" | "free" | "other_paid";

/** The ask for this hair system the phone still holds to send; none where everything has gone. */
const heldFor = (job: Job, product: string, queued: readonly Queued[]): Queued | undefined =>
  queued.findLast(
    (event) =>
      event.job_id === job.id &&
      event.state === "waiting" &&
      event.kind === "fit_approval" &&
      (event.body as { readonly product?: string } | null)?.product === product,
  );

/** Paid or free on the card is final; otherwise the ask the phone holds, then the card's state for this hair system. */
export function fitStandingOf(job: Job, product: string, queued: readonly Queued[]): FitStanding {
  const approval = job.fit_approval;
  if (approval?.state === "paid" || approval?.state === "free") {
    return approval.product === product ? approval.state : "other_paid";
  }
  if (heldFor(job, product, queued) !== undefined) return "asked";
  if (approval?.product !== product) return "unasked";
  if (approval.state === "asked") return "asked";
  return approval.state === "not_this_one" ? "not_this_one" : "unasked";
}

/** Whether the fit of this hair system may start: paid for, or free. */
export const fitPaidFor = (job: Job, product: string): boolean => {
  const approval = job.fit_approval;
  return (approval?.state === "paid" || approval?.state === "free") && approval.product === product;
};
