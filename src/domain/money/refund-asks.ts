// What has gone back of a payment so far, and each refund ops ask of it, claimed before Razorpay is asked: a refund is
// written down only once Razorpay answers, so two sent at the same moment are told apart here
// (docs/decisions/0100-a-refund-is-made-once.md).

import { visitOwnPayment } from "../../config/statuses.ts";

/** How much of the payment `p` is refunded, or asked for and not yet processed, in paise, in SQL. */
export const ASKED_BACK = `(p.refunded_amount
    + COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id = p.id AND r.status = 'created'), 0))`;

/** In SQL, the key a ruling's refund `n` of `no_show_refunds` is asked under, its receipt (refundReceipt, ./refunds.ts). */
export const RULING_KEY =
  "(CASE n.why WHEN 'waived' THEN 'nw-' WHEN 'charged' THEN 'nc-' ELSE 'nd-' END || n.appointment_id)";

/** In SQL, the debt asked under the key is made, so its refund is in ASKED_BACK though the debt is not yet settled. */
const MADE = (key: string): string =>
  `EXISTS (SELECT 1 FROM refund_asks m WHERE m.drawer_key = ${key} AND m.answer = 'made')`;

/** How much of it is refunded or on its way back, what the system owes and has not yet sent too. */
export const GIVEN_BACK = `(${ASKED_BACK}
    + COALESCE((SELECT SUM(ow.amount) FROM refunds_owed ow
                 WHERE ow.payment_id = p.id AND ow.settled_at IS NULL AND NOT ${MADE("ow.id")}), 0)
    + COALESCE((SELECT SUM(c.refund_amount) FROM visit_changes c
                 WHERE c.payment_id = p.id AND c.refund_amount > 0
                   AND c.razorpay_refund_id IS NULL AND c.refund_settled_at IS NULL
                   AND NOT ${MADE("'c-' || c.appointment_id")}), 0)
    + COALESCE((SELECT SUM(n.amount) FROM no_show_refunds n
                 WHERE n.appointment_id = p.appointment_id AND ${visitOwnPayment("p")} AND n.settled_at IS NULL
                   AND NOT ${MADE(RULING_KEY)}), 0))`;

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
  /** How many refunds of the payment were held as the receipt was made: claimed only while it is so. */
  readonly held: number;
}

/**
 * The payment `p`'s refunds stand as the drawer saw them, its own ask apart. Of the asks after the ?6 it saw, one
 * it refused changed nothing: one made, or with no answer, refuses this one though the sums read the same.
 */
const AS_SEEN = `${GIVEN_BACK} = ?3 AND ${ASKED_BACK} = ?4 AND ${FAILED} = ?5
  AND NOT EXISTS (SELECT 1 FROM refund_asks k
                   WHERE k.payment_id = p.id AND k.drawer_key <> ?1 AND k.nth > ?6 AND k.answer IS NOT 'refused')`;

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
       SELECT ?1, p.id, ?8, ?9, ?10, ${ASKED} + 1 FROM payments p
        WHERE p.id = ?2 AND ${AS_SEEN} AND NOT ${HELD} AND ${REFUNDS_HELD} = ?11
       ON CONFLICT (drawer_key) DO UPDATE SET asked_at = excluded.asked_at, receipt = excluded.receipt, ended_at = NULL,
         answer = NULL, nth = excluded.nth
        WHERE refund_asks.payment_id = excluded.payment_id AND refund_asks.amount = excluded.amount`,
    )
    .bind(
      ...[ask.key, ask.paymentId, ask.seen.given_back, ask.seen.sent, ask.seen.failed, ask.seen.asked],
      ...[new Date(now.getTime() - HELD_FOR_MS).toISOString(), ask.amount, now.toISOString(), ask.receipt],
      ask.held,
    );
  const [before, claimed] = await db.batch<{ asked_before: number }>([
    db.prepare(ASKED_BEFORE).bind(ask.paymentId, ask.receipt),
    claim,
  ]);
  return (claimed?.meta.changes ?? 0) > 0 ? { askedBefore: before?.results[0]?.asked_before === 1 } : null;
}

/** How many refunds of the payment `p` we hold, whatever became of them, in SQL. */
export const REFUNDS_HELD = "(SELECT COUNT(*) FROM refunds r WHERE r.payment_id = p.id)";

/** Where a payment stands as the system is about to ask a refund of it. */
export interface BeforeAsking {
  readonly razorpay_payment_id: string;
  readonly amount: number;
  /** In paise: refunded or on its way. */
  readonly sent: number;
  /** How many refunds of it we hold. */
  readonly held: number;
  /** The receipt of this debt's last ask, its sum, when it was asked, and Razorpay's answer to it; null for none. */
  readonly receipt: string | null;
  readonly asked: number | null;
  readonly asked_at: string | null;
  readonly answer: "made" | "refused" | null;
}

export const beforeAsking = (db: D1Database, paymentId: string, key: string): Promise<BeforeAsking | null> =>
  db
    .prepare(
      `SELECT p.razorpay_payment_id, p.amount, ${ASKED_BACK} AS sent, ${REFUNDS_HELD} AS held, k.receipt,
         k.amount AS asked, k.asked_at, k.answer
       FROM payments p LEFT JOIN refund_asks k ON k.drawer_key = ?2 AND k.payment_id = p.id WHERE p.id = ?1`,
    )
    .bind(paymentId, key)
    .first<BeforeAsking>();

export interface SystemAsk {
  readonly paymentId: string;
  /** What the debt is known by, once ever. */
  readonly key: string;
  readonly amount: number;
  readonly receipt: string;
  /** SQL over ?9, the debt's ID: whether it is still to be settled. */
  readonly stillOwed: { readonly sql: string; readonly id: string };
}

/**
 * Claims the payment for a refund the system owes: only while the debt is unsettled, the payment's refunds stand as
 * they were read, and no ask of it is out, this debt's own included, so two runs at once ask once. False where not.
 */
export async function claimForSystem(
  db: D1Database,
  ask: SystemAsk & { readonly before: Pick<BeforeAsking, "sent" | "held"> },
  now: Date,
): Promise<boolean> {
  const claimed = await db
    .prepare(
      `INSERT INTO refund_asks (drawer_key, payment_id, amount, asked_at, receipt, nth)
       SELECT ?1, p.id, ?3, ?4, ?5, ${ASKED} + 1 FROM payments p
        WHERE p.id = ?2 AND ${ASKED_BACK} = ?6 AND ${REFUNDS_HELD} = ?7 AND ${ask.stillOwed.sql}
          AND NOT EXISTS (SELECT 1 FROM refund_asks k
                           WHERE k.payment_id = p.id AND k.ended_at IS NULL AND k.asked_at > ?8)
       ON CONFLICT (drawer_key) DO UPDATE SET amount = excluded.amount, asked_at = excluded.asked_at,
         receipt = excluded.receipt, ended_at = NULL, answer = NULL, nth = excluded.nth`,
    )
    .bind(
      ...[ask.key, ask.paymentId, ask.amount, now.toISOString(), ask.receipt, ask.before.sent, ask.before.held],
      ...[new Date(now.getTime() - HELD_FOR_MS).toISOString(), ask.stillOwed.id],
    )
    .run();
  return claimed.meta.changes > 0;
}

/** Whether another ask of the payment than the key's has no answer, so a refusal now may be for one that was made. */
export const anotherUnanswered = async (db: D1Database, paymentId: string, key: string): Promise<boolean> =>
  (await db
    .prepare("SELECT 1 FROM refund_asks WHERE payment_id = ?1 AND drawer_key <> ?2 AND answer IS NULL LIMIT 1")
    .bind(paymentId, key)
    .first()) !== null;

/**
 * Lets the payment go once Razorpay answered: another refund of it may be asked for. Only the press claimed at `at`: the
 * same drawer's next one, still being asked, holds the payment until its own answer.
 */
export function endRefundAsk(
  db: D1Database,
  ask: { readonly key: string; readonly at: Date; readonly answer: "made" | "refused" },
): D1PreparedStatement {
  return db
    .prepare("UPDATE refund_asks SET ended_at = ?2, answer = ?3 WHERE drawer_key = ?1 AND asked_at = ?2")
    .bind(ask.key, ask.at.toISOString(), ask.answer);
}

/**
 * The ask under the receipt, with no answer till now, was made: Razorpay has told us of its refund. Written with the
 * refund, so a debt is never counted beside its own refund.
 */
export const askHeardOf = (
  db: D1Database,
  razorpayPaymentId: string,
  receipt: string,
  at: string,
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE refund_asks SET answer = 'made', ended_at = COALESCE(ended_at, ?3)
       WHERE payment_id = (SELECT id FROM payments WHERE razorpay_payment_id = ?1) AND receipt = ?2 AND answer IS NULL`,
    )
    .bind(razorpayPaymentId, receipt, at);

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
