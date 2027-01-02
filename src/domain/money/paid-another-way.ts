// A visit whose payment link was not what paid it: ops recorded the client's UPI payment (./upi-payments.ts;
// docs/decisions/0209-paid-at-the-visit-by-upi.md). Each link that could still take a payment for it is closed at
// Razorpay, ours and any ops made by hand under the visit's ID, and its row is then marked settled, in
// `razorpay_cancelled_at`. The request asks once, after its answer, and the cron until it is done. Ops are told where
// Razorpay cannot say, by the cron, and once for each link the client paid as well.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import { createCallBudget, type CallBudget } from "../../lib/call-budget.ts";
import { DAY_MS, MINUTE_MS } from "../../lib/durations.ts";
import { failureReason } from "../../log.ts";
import { UPI_MARK } from "../../policy/upi.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import type { RazorpayPaymentLink } from "../../providers/payments/razorpay.ts";
import { PAYMENT_HELD, statusIn } from "../../config/statuses.ts";
import { paymentsTab, resolveAlertsWhen } from "../platform/alerts.ts";
import { failedKey, paidAnotherWay, refusedKey } from "./link-row.ts";
import type { ClosingDeps } from "./payment-link-close.ts";
import { GIVEN_BACK } from "./refund-asks.ts";

/** How long a try to make the link, under way as the payment was recorded, may still make it or tell of its failure. */
const MAKING_MS = 2 * MINUTE_MS;

/** A link is open for 30 days after its visit at most, so an older one takes no payment. */
const ASKED_FOR_MS = 31 * DAY_MS;

const ROWS_PER_PASS = 3;

/** What one request may ask of Razorpay; the cron asks the rest. */
const CALLS_PER_PRESS = 6;

interface Row {
  id: string;
  appointment_id: string;
  person_id: string;
  amount: number;
  reference: string;
  razorpay_link_id: string | null;
  paid_at: string;
  /** The amounts of the visit's add-ons' links, as JSON: one by hand for an add-on carries the visit's ID too. */
  add_ons: string;
}

const UNSETTLED = `SELECT l.id, l.appointment_id, a.person_id, l.amount, COALESCE(l.reference, l.appointment_id) AS reference,
    l.razorpay_link_id, l.paid_at,
    (SELECT json_group_array(o.amount) FROM payment_links o WHERE o.add_on_appointment_id = l.appointment_id) AS add_ons
  FROM payment_links l JOIN appointments a ON a.id = l.appointment_id
  WHERE ${paidAnotherWay("l")} AND l.razorpay_cancelled_at IS NULL`;

interface Link {
  readonly id: string;
  /** As Razorpay lists it; null where it was not asked. */
  readonly seen: RazorpayPaymentLink | null;
}

/** A link Razorpay would not close, or a reference it would not look under. */
type Unclosed = { readonly id: string } | { readonly reference: string };

/** What settling a row came to: done; to be tried again, with nothing to tell; or what Razorpay cannot say of. */
type Settled = "settled" | "waits" | { readonly open: readonly Unclosed[]; readonly reason: string };

const unclosedKey = (appointmentId: string) => `paid_elsewhere_link:${appointmentId}`;

/**
 * The links Razorpay lists under one reference that are the visit's. One by hand carries the visit's ID whatever it is
 * for: with an add-on's link at the visit too, it is the visit's only at the visit's own amount, and not the add-on's.
 */
async function linksUnder(deps: ClosingDeps, row: Row, reference: string): Promise<Link[]> {
  const addOns = JSON.parse(row.add_ons) as number[];
  const isVisits = (amount: number) =>
    reference !== row.appointment_id || addOns.length === 0 || (amount === row.amount && !addOns.includes(amount));
  return (await deps.payments.linksUnder(reference))
    .filter((each) => each.reference_id === reference && each.id !== row.razorpay_link_id && isVisits(each.amount))
    .map((each) => ({ id: each.id, seen: each }));
}

/** How a link ended: shut with nothing paid on it, paid, or paid in part, which Razorpay then refuses to cancel. */
type Ended = { readonly is: "shut" | "paid" | "part"; readonly orderId: string | null };

const endedAs = (seen: RazorpayPaymentLink): Ended | null => {
  const orderId = seen.order_id ?? null;
  if (seen.status === "paid") return { is: "paid", orderId };
  if (seen.status === "partially_paid" || (seen.amount_paid ?? 0) > 0) return { is: "part", orderId };
  return seen.status === "cancelled" || seen.status === "expired" ? { is: "shut", orderId } : null;
};

/** Closes one link; where Razorpay will not, what it holds it as now. Throws why where it cannot say. */
async function close(deps: ClosingDeps, { id, seen }: Link, budget: CallBudget): Promise<Ended | "waits"> {
  const ended = seen === null ? null : endedAs(seen);
  if (ended !== null) return ended;
  if (!budget.spend(1)) return "waits";
  try {
    await deps.payments.cancelPaymentLink(id);
  } catch (error) {
    if (!budget.spend(1)) return "waits";
    const now = await deps.payments.paymentLink(id).catch(() => null);
    const held = now === null ? null : endedAs(now);
    if (held === null) throw error;
    return held;
  }
  return { is: "shut", orderId: null };
}

async function settle(
  db: D1Database,
  deps: ClosingDeps,
  row: Row,
  { budget, now }: { readonly budget: CallBudget; readonly now: Date },
): Promise<Settled> {
  const open: Unclosed[] = [];
  let reason = "";
  const links: Link[] = [];
  if (row.razorpay_link_id !== null) links.push({ id: row.razorpay_link_id, seen: null });
  // Ops make one by hand whenever the client needs it, a run-out link's among them, so it is always looked for.
  const references = new Set([...(row.razorpay_link_id === null ? [row.reference] : []), row.appointment_id]);
  for (const reference of references) {
    if (!budget.spend(1)) return "waits";
    try {
      links.push(...(await linksUnder(deps, row, reference)));
    } catch (error) {
      reason = failureReason(error);
      open.push({ reference });
    }
  }
  for (const link of links) {
    const ended = await close(deps, link, budget).catch((error: unknown) => {
      reason = failureReason(error);
      open.push({ id: link.id });
      return null;
    });
    if (ended === "waits") return "waits";
    if (ended === null || ended.is === "shut") continue;
    const paid = { appointmentId: row.appointment_id, linkId: link.id, orderId: ended.orderId };
    await tellPaidTwice(db, deps, { ...paid, isPart: ended.is === "part" });
  }
  if (open.length > 0) return { open, reason };
  if (row.razorpay_link_id === null && now.getTime() - Date.parse(row.paid_at) < MAKING_MS) return "waits";
  const keys = [refusedKey(row.appointment_id), failedKey(row.appointment_id), unclosedKey(row.appointment_id)];
  await db.batch([
    // One that landed since it was read is asked about by its own ID next.
    db
      .prepare(
        "UPDATE payment_links SET razorpay_cancelled_at = ?2, updated_at = ?2 WHERE id = ?1 AND razorpay_link_id IS ?3",
      )
      .bind(row.id, now.toISOString(), row.razorpay_link_id),
    resolveAlertsWhen(db, keys, { sql: "1", binds: [] }, now),
  ]);
  deps.log.info("payment_link_settled", { appointment_id: row.appointment_id, links: links.length });
  return "settled";
}

/** One visit's row settled now, if it is paid another way; never throws, as the cron settles what this cannot. */
export async function settleVisitLink(
  db: D1Database,
  deps: ClosingDeps,
  appointmentId: string,
  now: Date,
): Promise<void> {
  if (!takesPaymentsOnline(deps.payments)) return;
  try {
    const row = await db.prepare(`${UNSETTLED} AND l.appointment_id = ?1`).bind(appointmentId).first<Row>();
    if (row !== null) await settle(db, deps, row, { budget: createCallBudget(CALLS_PER_PRESS), now });
  } catch (error) {
    deps.log.warn("payment_link_not_settled", { appointment_id: appointmentId, reason: failureReason(error) });
  }
}

/** The rows paid another way and not settled, the least lately asked about first, a few a run. How many were settled. */
export async function settlePaidAnotherWay(
  db: D1Database,
  deps: ClosingDeps,
  now: Date,
  budget: CallBudget,
): Promise<number> {
  if (!takesPaymentsOnline(deps.payments)) return 0;
  const { results } = await db
    .prepare(`${UNSETTLED} AND l.paid_at > ?1 ORDER BY l.payment_checked_at LIMIT ?2`)
    .bind(new Date(now.getTime() - ASKED_FOR_MS).toISOString(), ROWS_PER_PASS)
    .all<Row>();
  let count = 0;
  for (const row of results) {
    if (budget.left() === 0) break;
    try {
      await db
        .prepare("UPDATE payment_links SET payment_checked_at = ?2 WHERE id = ?1")
        .bind(row.id, now.toISOString())
        .run();
      const settled = await settle(db, deps, row, { budget, now });
      if (settled === "settled") count += 1;
      else if (settled !== "waits") await tellUnclosed(db, deps, row, { ...settled, now });
    } catch (error) {
      deps.log.warn("payment_link_not_settled", { appointment_id: row.appointment_id, reason: failureReason(error) });
    }
  }
  return count;
}

/** Ops told of the links Razorpay will not close; taken back where the row was settled as they were. */
async function tellUnclosed(
  db: D1Database,
  deps: ClosingDeps,
  row: Row,
  { open, reason, now }: Exclude<Settled, string> & { readonly now: Date },
): Promise<void> {
  const still = await db.prepare(`${UNSETTLED} AND l.id = ?1`).bind(row.id).first();
  if (still === null) return;
  deps.log.warn("payment_link_not_cancelled", { appointment_id: row.appointment_id, reason });
  const key = unclosedKey(row.appointment_id);
  await deps.alertOnce({
    key,
    message: ALERT_WORDS.paid_elsewhere_link({ visit: row.appointment_id, links: open, reason }),
    link: paymentsTab(row.person_id),
  });
  const settledSince = "EXISTS (SELECT 1 FROM payment_links WHERE id = ?3 AND razorpay_cancelled_at IS NOT NULL)";
  await resolveAlertsWhen(db, [key], { sql: settledSince, binds: [row.id] }, now).run();
}

/**
 * Ops told, once ever for a link, that the client paid it as well as by UPI, and once that they paid part of it; not
 * where all that was paid on it has gone back. What ops send back by UPI is written down nowhere, so the words ask them
 * to look first. `byHand` is what a link made by hand asked for, which is an add-on's where that is an add-on's amount.
 */
export async function tellPaidTwice(
  db: D1Database,
  deps: Pick<ClosingDeps, "alertOnce">,
  paid: {
    readonly appointmentId: string;
    readonly linkId: string;
    readonly orderId: string | null;
    readonly byHand?: number | null;
    readonly isPart?: boolean;
  },
): Promise<void> {
  const isPart = paid.isPart === true;
  const key = `paid_elsewhere_link:${paid.linkId}${isPart ? ":part" : ""}`;
  const personId = await db
    .prepare(
      `SELECT a.person_id FROM appointments a WHERE a.id = ?1
         AND EXISTS (SELECT 1 FROM payments u WHERE u.appointment_id = a.id AND u.razorpay_payment_id LIKE '${UPI_MARK}%')
         AND (NOT EXISTS (SELECT 1 FROM payments p WHERE p.razorpay_order_id = ?2 AND ${GIVEN_BACK} >= p.amount)
           OR EXISTS (SELECT 1 FROM payments p WHERE p.razorpay_order_id = ?2 AND ${statusIn("p.status", PAYMENT_HELD)}
             AND ${GIVEN_BACK} < p.amount))
         AND NOT EXISTS (SELECT 1 FROM payment_links o WHERE o.add_on_appointment_id = a.id AND o.amount = ?3)
         AND NOT EXISTS (SELECT 1 FROM alerts w WHERE w.key = ?4 AND w.told_at IS NOT NULL)`,
    )
    .bind(paid.appointmentId, paid.orderId, paid.byHand ?? null, key)
    .first<string>("person_id");
  if (personId === null) return;
  await deps.alertOnce({
    key,
    message: ALERT_WORDS.paid_link_too({ visit: paid.appointmentId, link: paid.linkId, isPart }),
    link: paymentsTab(personId),
  });
}
