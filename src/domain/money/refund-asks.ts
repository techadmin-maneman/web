// What has gone back of a payment so far, and each refund ops ask of it, claimed before Razorpay is asked: a refund is
// written down only once Razorpay answers, so two sent at the same moment are told apart here
// (docs/decisions/0100-a-refund-is-made-once.md).

import { visitOwnPayment } from "../../config/statuses.ts";

/** How much of the payment `p` is refunded, or asked for and not yet processed, in paise, in SQL. */
export const ASKED_BACK = `(p.refunded_amount
    + COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id = p.id AND r.status = 'created'), 0))`;

/** How much of it is refunded or on its way back, what a cancel or a ruling owes and has not yet asked for too. */
export const GIVEN_BACK = `(${ASKED_BACK}
    + COALESCE((SELECT SUM(c.refund_amount) FROM visit_changes c
                 WHERE c.payment_id = p.id AND c.refund_amount > 0
                   AND c.razorpay_refund_id IS NULL AND c.refund_settled_at IS NULL), 0)
    + COALESCE((SELECT SUM(n.amount) FROM no_show_refunds n
                 WHERE n.appointment_id = p.appointment_id AND ${visitOwnPayment("p")} AND n.settled_at IS NULL), 0))`;

/** How many refunds of the payment `p` Razorpay took and then failed, in SQL. */
export const FAILED = "(SELECT COUNT(*) FROM refunds r WHERE r.payment_id = p.id AND r.status = 'failed')";

/**
 * Where a payment's refunds stood as a drawer opened. What is given back alone would miss a refund sent and failed
 * since, one made as another that was owed was refused, and one Razorpay never answered, which may have been made. What
 * is sent falls only as a refund fails, so where it and the failures both stand, none was made or failed since.
 */
export interface RefundsSoFar {
  /** In paise: refunded, on its way, or owed. */
  readonly given_back: number;
  /** In paise: refunded or on its way. */
  readonly sent: number;
  /** How many refunds of it failed. */
  readonly failed: number;
  /** How many times a drawer has asked for one. */
  readonly asked: number;
}

/** How many times a drawer has asked for a refund of the payment `p`, in SQL. */
const ASKED = "COALESCE((SELECT MAX(k.nth) FROM refund_asks k WHERE k.payment_id = p.id), 0)";

/** RefundsSoFar as columns of a query over the payment `p`. */
export const REFUNDS_SO_FAR = `${GIVEN_BACK} AS given_back, ${ASKED_BACK} AS sent, ${FAILED} AS failed, ${ASKED} AS asked`;

/** Where the refunds of each of the person's payments stand, by payment. */
export async function refundsSoFarOf(db: D1Database, personId: string): Promise<Map<string, RefundsSoFar>> {
  const { results } = await db
    .prepare(`SELECT p.id, ${REFUNDS_SO_FAR} FROM payments p WHERE p.person_id = ?1`)
    .bind(personId)
    .all<RefundsSoFar & { id: string }>();
  return new Map(results.map(({ id, ...soFar }) => [id, soFar]));
}

/**
 * How long an ask cut off, or never answered, holds the payment: past the two calls, ten seconds each, that a refund
 * makes at most, and until the webhook of one that was made is likely in.
 */
const HELD_FOR_MS = 2 * 60_000;

export interface RefundAsk {
  readonly paymentId: string;
  /** The key of the drawer it is asked from. */
  readonly key: string;
  readonly seen: RefundsSoFar;
  readonly amount: number;
  /** What Razorpay will know the refund by (refundReceipt, ./refunds.ts). */
  readonly receipt: string;
}

/**
 * The payment `p`'s refunds stand as the drawer saw them, its own ask apart. Of the asks after the ?6 it saw, one
 * Razorpay made is in what is sent, or failed since, and one it refused changed nothing: only one with no answer tells.
 */
const AS_SEEN = `${GIVEN_BACK} = ?3 AND ${ASKED_BACK} = ?4 AND ${FAILED} = ?5
  AND NOT EXISTS (SELECT 1 FROM refund_asks k
                   WHERE k.payment_id = p.id AND k.drawer_key <> ?1 AND k.nth > ?6 AND k.answer IS NULL)`;

/** Another drawer's ask holds the payment `p`: it is still being asked, was cut off, or was never answered. */
const HELD = `EXISTS (SELECT 1 FROM refund_asks k WHERE k.payment_id = p.id AND k.drawer_key <> ?1
  AND k.ended_at IS NULL AND k.asked_at > ?7)`;

/**
 * The payment ?1's refund under the receipt ?2 was asked for before and Razorpay never said, so it may be made: by a
 * drawer, or by a cancel or an add-on taken off, whose open alert says so.
 */
const ASKED_BEFORE = `SELECT EXISTS (SELECT 1 FROM refund_asks k
    WHERE k.payment_id = ?1 AND k.receipt = ?2 AND k.answer IS NULL)
  OR EXISTS (SELECT 1 FROM alerts a WHERE a.key IN ('payment_refund:' || ?1 || ':' || ?2, 'add_on_refund:' || ?2)
    AND a.resolved_at IS NULL AND a.unanswered = 1) AS asked_before`;

/** Whether the refund under the receipt may have been made by an ask Razorpay never answered. */
export const mayBeMade = async (db: D1Database, paymentId: string, receipt: string): Promise<boolean> =>
  (await db.prepare(ASKED_BEFORE).bind(paymentId, receipt).first<number>("asked_before")) === 1;

/**
 * Claims the payment for this ask, in one statement: only where its refunds stand as the drawer saw them, this drawer's
 * own earlier press of the same sum apart, and no other drawer's is being asked. Null, with nothing written, where not:
 * another sum from the same drawer may go under another receipt, so Razorpay could make both. Where claimed, it says
 * whether the refund was `askedBefore` with no answer, read with the claim, so two presses at once cannot both miss it.
 */
export async function claimRefund(
  db: D1Database,
  ask: RefundAsk,
  now: Date,
): Promise<{ readonly askedBefore: boolean } | null> {
  const claim = db
    .prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, asked_at, receipt, nth)
       SELECT ?1, p.id, ?8, ?9, ?10, ${ASKED} + 1 FROM payments p WHERE p.id = ?2 AND ${AS_SEEN} AND NOT ${HELD}
       ON CONFLICT (drawer_key) DO UPDATE SET asked_at = excluded.asked_at, receipt = excluded.receipt, ended_at = NULL,
         answer = NULL, nth = excluded.nth
        WHERE refund_asks.payment_id = excluded.payment_id AND refund_asks.amount = excluded.amount`,
    )
    .bind(
      ...[ask.key, ask.paymentId, ask.seen.given_back, ask.seen.sent, ask.seen.failed, ask.seen.asked],
      ...[new Date(now.getTime() - HELD_FOR_MS).toISOString(), ask.amount, now.toISOString(), ask.receipt],
    );
  const [before, claimed] = await db.batch<{ asked_before: number }>([
    db.prepare(ASKED_BEFORE).bind(ask.paymentId, ask.receipt),
    claim,
  ]);
  return (claimed?.meta.changes ?? 0) > 0 ? { askedBefore: before?.results[0]?.asked_before === 1 } : null;
}

/**
 * Lets the payment go once Razorpay answered: another refund of it may be asked for. Only the press claimed at `at`: the
 * same drawer's next one, still being asked, holds the payment until its own answer.
 */
export async function endRefundAsk(
  db: D1Database,
  ask: { readonly key: string; readonly at: Date; readonly answer: "made" | "refused" },
): Promise<void> {
  await db
    .prepare("UPDATE refund_asks SET ended_at = ?2, answer = ?3 WHERE drawer_key = ?1 AND asked_at = ?2")
    .bind(ask.key, ask.at.toISOString(), ask.answer)
    .run();
}

/**
 * What the drawer asked for already, in paise, and whether another drawer's ask since it opened may have been made (1);
 * null where it has asked for nothing of this payment.
 */
export const askedFrom = (db: D1Database, ask: Pick<RefundAsk, "paymentId" | "key" | "seen">) =>
  db
    .prepare(
      `SELECT amount, EXISTS (SELECT 1 FROM refund_asks k WHERE k.payment_id = ?2 AND k.drawer_key <> ?1
                                 AND k.nth > ?3 AND k.answer IS NOT 'refused') AS another
       FROM refund_asks WHERE drawer_key = ?1 AND payment_id = ?2`,
    )
    .bind(ask.key, ask.paymentId, ask.seen.asked)
    .first<{ amount: number; another: number }>();
