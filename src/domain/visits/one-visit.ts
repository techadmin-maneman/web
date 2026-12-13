// What closing a consultation and fit in one visit as done makes of it
// (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md; src/policy/one-visit.ts). The technician's piece step
// recorded what the client decided: the product they chose and were fitted with, whose payment link then goes to
// them, or that they decided against it, which makes the visit a consultation, with nothing charged and any discount
// code on it given back (docs/decisions/0108-discount-codes.md). A close the phone sends again finds the visit as the
// first one left it, and asks for the link only while it is still unsent.
//
// A visit closed partly done, or as a no-show, stays a one visit still to be decided: ops follow it up from the
// Tasks board, as any visit so closed, and nothing is charged or sent.

import { onPackageBooked } from "../clients/client-package.ts";
import { STANDARD_TIER } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { fitsToday, type Decision } from "../../policy/one-visit.ts";
import { releaseDeclined } from "../money/discount-code-visits.ts";
import { pieceBodyOf } from "../field/job-event-bodies.ts";
import { eventsOf } from "../field/job-events.ts";
import { oweAtVisit, sendPaymentLink, type LinkDeps, type LinkSent } from "../money/payment-links.ts";
import { fitApprovalOf, settleUnfitted } from "../money/fit-approvals.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { boardMoved, visitUpkeep } from "./visit-upkeep.ts";

/** The client's decision, from the piece step's body; null for a body that records none. */
function decisionOf(body: unknown): Decision | null {
  const piece = pieceBodyOf(body);
  if (piece === null) return null;
  if ("declined" in piece) return { declined: true };
  if ("fit_later" in piece) return { product: piece.product, fit_later: true };
  return piece.product === undefined ? null : { product: piece.product };
}

/** The client's decision as the visit's latest piece step recorded it; null before one landed. */
export async function decisionAtVisit(db: D1Database, appointmentId: string): Promise<Decision | null> {
  const piece = (await eventsOf(db, appointmentId)).findLast((event) => event.kind === "piece");
  return piece === undefined ? null : decisionOf(piece.body);
}

/**
 * The job being closed: which visit, whose, and when; and the decision ops gave, closing it by hand where no piece step
 * reached us (./hand-close.ts).
 */
interface ClosingJob {
  readonly id: string;
  readonly personId: string;
  readonly windowStart: Date;
  readonly said?: Decision | null;
}

/** What a decision makes of the visit: the hair patch's fit, or a consultation that fitted nothing. */
const madeOf = (decision: Decision) =>
  fitsToday(decision)
    ? { oneVisit: "fitted", type: "first_fit", tier: decision.product }
    : { oneVisit: "declined", type: "consultation", tier: STANDARD_TIER };

/**
 * The decision on the visit itself, written in the batch of a close by hand and only if that close is the one that
 * stands: whatever fails after it, the visit is decided, and a payment not given back shows on the Tasks board.
 */
export function decidedIfClosed(
  db: D1Database,
  closed: { readonly appointmentId: string; readonly by: string; readonly at: string },
  decision: Decision,
): D1PreparedStatement {
  const made = madeOf(decision);
  return db
    .prepare(
      `UPDATE appointments SET one_visit = ?2, type = ?3, tier = ?4
       WHERE id = ?1
         AND EXISTS (SELECT 1 FROM visit_outcomes WHERE appointment_id = ?1 AND closed_by = ?5 AND updated_at = ?6)`,
    )
    .bind(closed.appointmentId, made.oneVisit, made.type, made.tier, closed.by, closed.at);
}

/**
 * Closes a one visit as done, by the client's decision at its latest piece step: the visit becomes a consultation,
 * declined or with the fit booked for later, or the product's, whose payment link is then asked for unless the client
 * paid for it in the app before it started (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). A visit that
 * fitted nothing lets an unpaid ask go, and gives a payment back, or leaves it to ops where the fit is booked for
 * later. Null where nothing is asked: a visit that fitted nothing, one paid before it started, or one with no decision.
 */
export async function closeOneVisit(
  db: D1Database,
  deps: LinkDeps,
  job: ClosingJob,
  now: Date,
): Promise<LinkSent | null> {
  const atVisit = await decisionAtVisit(db, job.id);
  const decision = atVisit ?? job.said ?? null;
  if (decision === null) return null;

  if (!fitsToday(decision)) {
    await db.batch([
      db
        .prepare("UPDATE appointments SET one_visit = 'declined', type = 'consultation', tier = ?2 WHERE id = ?1")
        .bind(job.id, STANDARD_TIER),
      ...releaseDeclined(db, job.id, now),
      ...visitUpkeep(db, { visits: [job.id] }, now.toISOString()),
    ]);
    await settleUnfitted(db, deps, { appointmentId: job.id, fitLater: "fit_later" in decision }, now);
    return null;
  }
  await db.batch([
    db.prepare("UPDATE appointments SET one_visit = 'fitted', tier = ?2 WHERE id = ?1").bind(job.id, decision.product),
    onPackageBooked(db, { personId: job.personId, type: "first_fit", tier: decision.product }),
    boardMoved(db),
  ]);
  const approval = await fitApprovalOf(db, job.id);
  // A payment given back leaves the fit to pay where only ops say it was done: no phone starts a fit on one.
  if (approval?.state === "paid" && (atVisit !== null || !approval.refunded)) return null;
  const visit = {
    appointmentId: job.id,
    personId: job.personId,
    tier: decision.product,
    day: indiaDate(job.windowStart),
  };
  return takesPaymentsOnline(deps.payments) ? sendPaymentLink(db, deps, visit, now) : oweAtVisit(db, visit, now);
}
