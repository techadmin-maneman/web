// An add-on the technician added at the visit, as the client agrees to it in their app (docs/decisions/0430-add-ons.md),
// as a demo changed into a service is agreed to (./changed-demos.ts): at the price it was added at, whatever the price
// book says since. The agreement and the add-on's own payment link are written together, so neither stands without the
// other; Razorpay is then asked for the link (./payment-links.ts). One a credit or a discount code leaves free is agreed
// to with no link.

import { VISIT_UNDER_WAY } from "../booking/add-ons-on-the-day.ts";
import { referenceLink } from "./payments.ts";

/** The add-on agreed to now: the visit it is on, and whether a link was written to pay for it. */
export interface AgreedAddOn {
  readonly windowStart: string;
  readonly linked: boolean;
}

/**
 * A demo changed to a service waits for the client's yes before any add-on on it: what pays for the change (a free
 * service visit, a code) decides what the add-ons cost, so they are asked for, and agreed to, only after it.
 */
const NO_CHANGE_WAITING = `NOT EXISTS (SELECT 1 FROM changed_demos c WHERE c.appointment_id = a.id AND c.agreed_at IS NULL)`;

/**
 * The client agrees to an add-on added at their visit under way: once, and only at the price their app showed, with the
 * link it is paid by where there is anything to pay. Null where nothing was agreed: not theirs, not waiting for them,
 * the visit closed, or the price not the one shown.
 */
export async function agreeToAddOn(
  db: D1Database,
  agreed: {
    readonly personId: string;
    readonly appointmentId: string;
    readonly code: string;
    readonly price: number;
    readonly now: Date;
  },
): Promise<AgreedAddOn | null> {
  const linkId = crypto.randomUUID();
  const at = agreed.now.toISOString();
  const theirs = `a.id = ?2 AND a.person_id = ?4 AND ${VISIT_UNDER_WAY} AND ${NO_CHANGE_WAITING}`;
  const written = await db.batch<{ windowStart: string; amount: number }>([
    db
      .prepare(
        `INSERT INTO payment_links (id, add_on_appointment_id, tier, add_on, amount, amount_ex_gst, gst_percent,
           created_at, updated_at)
         SELECT ?1, d.appointment_id, a.tier, d.add_on, d.amount, d.amount_ex_gst, d.gst_percent, ?6, ?6
         FROM appointment_add_ons d JOIN appointments a ON a.id = d.appointment_id
         WHERE d.appointment_id = ?2 AND d.add_on = ?3 AND d.added_from = 'visit' AND d.removed_at IS NULL
           AND d.agreed_at IS NULL AND d.amount = ?5 AND d.amount > 0 AND ${theirs}
         ON CONFLICT (add_on_appointment_id, add_on) DO NOTHING`,
      )
      .bind(linkId, agreed.appointmentId, agreed.code, agreed.personId, agreed.price, at),
    referenceLink(db, linkId, agreed.now),
    db
      .prepare(
        `UPDATE appointment_add_ons SET agreed_at = ?6
         WHERE appointment_id = ?2 AND add_on = ?3 AND added_from = 'visit' AND removed_at IS NULL
           AND agreed_at IS NULL AND amount = ?5
           AND (amount = 0 OR EXISTS (SELECT 1 FROM payment_links WHERE id = ?1))
           AND EXISTS (SELECT 1 FROM appointments a WHERE ${theirs})
         RETURNING amount, (SELECT window_start FROM appointments WHERE id = appointment_id) AS windowStart`,
      )
      .bind(linkId, agreed.appointmentId, agreed.code, agreed.personId, agreed.price, at),
  ]);
  const row = written[2]?.results[0];
  return row === undefined ? null : { windowStart: row.windowStart, linked: row.amount > 0 };
}

/** Whether the client agreed to the add-on before, and it still stands: a second tap is answered as the first. */
export async function agreedBefore(
  db: D1Database,
  asked: { readonly personId: string; readonly appointmentId: string; readonly code: string },
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM appointment_add_ons d JOIN appointments a ON a.id = d.appointment_id
       WHERE d.appointment_id = ?1 AND d.add_on = ?2 AND a.person_id = ?3 AND a.deleted_at IS NULL
         AND d.agreed_at IS NOT NULL AND d.removed_at IS NULL`,
    )
    .bind(asked.appointmentId, asked.code, asked.personId)
    .first();
  return row !== null;
}

/** Where an add-on agreed to at the visit stands: its link to pay, still to be made, paid, or nothing to pay. */
export const ADD_ON_PAYMENTS = ["to_pay", "no_link", "paid", "free"] as const;

/** An add-on Home asks the client to agree to, or to pay for once agreed. */
export interface AddOnAsked {
  readonly appointment_id: string;
  readonly code: string;
  readonly name: string;
  readonly minutes: number;
  /** In paise, GST included: 0 where a credit or code covers it. */
  readonly price: number;
  readonly agreed: boolean;
  /** Null until they agree. */
  readonly payment: (typeof ADD_ON_PAYMENTS)[number] | null;
  /** The link, while it takes payment. */
  readonly url: string | null;
}

/** The add-ons the technician added at the client's visit under way, none taken off, in the order ops added them. */
export async function addOnsAsked(db: D1Database, personId: string, now: Date): Promise<AddOnAsked[]> {
  const { results } = await db
    .prepare(
      `SELECT d.appointment_id, d.add_on AS code, o.name, d.minutes, d.amount AS price, d.agreed_at,
         CASE WHEN l.closes_at > ?2 AND l.cancelled_at IS NULL THEN l.short_url END AS url, l.paid_at
       FROM appointment_add_ons d JOIN appointments a ON a.id = d.appointment_id JOIN add_ons o ON o.code = d.add_on
         LEFT JOIN payment_links l ON l.add_on_appointment_id = d.appointment_id AND l.add_on = d.add_on
       WHERE a.person_id = ?1 AND ${VISIT_UNDER_WAY} AND d.added_from = 'visit' AND d.removed_at IS NULL
         AND ${NO_CHANGE_WAITING}
       ORDER BY o.created_at, o.code`,
    )
    .bind(personId, now.toISOString())
    .all<{
      appointment_id: string;
      code: string;
      name: string;
      minutes: number;
      price: number;
      agreed_at: string | null;
      url: string | null;
      paid_at: string | null;
    }>();
  return results.map(({ agreed_at: agreedAt, paid_at: paidAt, ...row }) => ({
    ...row,
    agreed: agreedAt !== null,
    payment: agreedAt === null ? null : paymentOf(row.price, row.url, paidAt),
  }));
}

function paymentOf(price: number, url: string | null, paidAt: string | null): (typeof ADD_ON_PAYMENTS)[number] {
  if (price === 0) return "free";
  if (paidAt !== null) return "paid";
  return url === null ? "no_link" : "to_pay";
}

/** The link of an add-on on the visit, by the add-on's code; null where none has been made for it. */
export async function linkOfAddOn(db: D1Database, appointmentId: string, code: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM payment_links WHERE add_on_appointment_id = ?1 AND add_on = ?2")
    .bind(appointmentId, code)
    .first<{ id: string }>();
  return row?.id ?? null;
}
