// A demo changed into a service of the client's own hair patch, as it is paid for
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): at the price it was changed at, whatever the price
// book says since, as any visit is: free with a free service visit the client holds, else less a discount code ops
// enter on it before the client agrees. The client agrees to that price in their app, and the agreement and its payment
// link are written together, so neither stands without the other; Razorpay is then asked for the link
// (./payment-links.ts). With nothing to pay, no link goes.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import {
  acceptanceOf,
  askedRowOf,
  type ChangedPrice,
  type OwnPatchAcceptance,
  type OwnPatchAsked,
} from "../clients/own-patch.ts";
import { redeemCreditForChange, spendableCredits } from "./credits.ts";
import { addOnsFor } from "../booking/add-ons.ts";
import { addOnPriceOnVisit, codeAsRead, priceAfterCode } from "./discount-code-uses.ts";
import type { Price } from "./price-lookup.ts";
import { referenceLink } from "./payments.ts";

/** The kind of service a payment link `l` is for, as SQL: a first fit, or the service of the client's own hair patch. */
export const LINK_KIND = `CASE l.tier WHEN '${OWN_PATCH_TIER}' THEN 'service' ELSE 'first_fit' END`;

/** What the client pays for a demo changed into the service, until they agree to it. */
export interface Owed {
  readonly price: Price;
  /** One of their free service visits pays for it. */
  readonly withCredit: boolean;
  /** The use of the code on the visit that was read, for `codeAsRead`; null for none. */
  readonly useId: string | null;
  /** What fixes what the code took, where that was not yet known, to run with the agreement. */
  readonly fix: D1PreparedStatement[];
}

/**
 * What the client pays for the service their demo was changed into, at the price it was changed at (`listed`): nothing
 * where they hold a free service visit, which it then uses, else that price less the discount code on the visit.
 */
export async function owedForChange(
  db: D1Database,
  change: { readonly visitId: string; readonly personId: string; readonly listed: Price; readonly now: Date },
): Promise<Owed> {
  const { visitId, personId, listed, now } = change;
  if ((await spendableCredits(db, personId, now)).visits > 0) {
    const free = { amount: 0, amount_ex_gst: 0, gst_percent: listed.gst_percent };
    return { price: free, withCredit: true, useId: null, fix: [] };
  }
  const { price, useId, fix } = await priceAfterCode(db, visitId, listed);
  return { price, withCredit: false, useId, fix };
}

interface Unagreed {
  readonly appointment_id: string;
  readonly amount: number;
  readonly amount_ex_gst: number;
  readonly gst_percent: number;
}

/** The demo changed into the service on the client's visit, still waiting for their word; null for none. */
const unagreed = (db: D1Database, personId: string) =>
  db
    .prepare(
      `SELECT c.appointment_id, c.amount, c.amount_ex_gst, c.gst_percent
       FROM changed_demos c JOIN appointments a ON a.id = c.appointment_id
       WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_LIVE)} AND c.agreed_at IS NULL
       LIMIT 1`,
    )
    .bind(personId)
    .first<Unagreed>();

/** The visit agreed to now, and whether a payment link was written with it, which Razorpay is then asked for. */
export interface Agreed {
  readonly appointmentId: string;
  readonly windowStart: string;
  readonly linked: boolean;
}

/**
 * The client agrees to what their changed demo costs them, with the line: kept on the visit under way, once, and only
 * for the price their app showed, with the link it is paid by where there is something to pay, or the free service
 * visit it uses. Null where nothing was agreed now.
 */
export async function agreeToPrice(
  db: D1Database,
  agreed: { readonly personId: string; readonly price: number; readonly now: Date },
): Promise<Agreed | null> {
  const { personId, now } = agreed;
  const change = await unagreed(db, personId);
  if (change === null) return null;
  const visitId = change.appointment_id;
  const owed = await owedForChange(db, { visitId, personId, listed: change, now });
  if (owed.price.amount !== agreed.price) return null;
  const linkId = crypto.randomUUID();
  const at = now.toISOString();
  // Agreed while the visit is the client's and live, at the price it was changed at, and the code on it as read where
  // the price is less a code: a free service visit leaves a code nothing to take off.
  const stands = `c.appointment_id = ?1 AND c.agreed_at IS NULL AND c.amount = ?3
    AND EXISTS (SELECT 1 FROM appointments a WHERE a.id = ?1 AND a.person_id = ?2 AND a.deleted_at IS NULL
      AND ${statusIn("a.status", VISIT_LIVE)})
    AND ${owed.withCredit ? "?4 IS NULL" : codeAsRead("?1", "?4")}`;
  const values = [visitId, personId, change.amount, owed.useId] as const;
  const { amount, amount_ex_gst: exGst, gst_percent: gst } = owed.price;
  const paidBy = owed.withCredit
    ? [redeemCreditForChange(db, { personId, appointmentId: visitId, listed: change.amount, now })]
    : [
        db
          .prepare(
            `INSERT INTO payment_links (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, created_at, updated_at)
             SELECT ?5, c.appointment_id, '${OWN_PATCH_TIER}', ?6, ?7, ?8, ?9, ?9 FROM changed_demos c
             WHERE ${stands} AND ?6 > 0
             ON CONFLICT (appointment_id) WHERE add_on IS NULL DO NOTHING`,
          )
          .bind(...values, linkId, amount, exGst, gst, at),
        referenceLink(db, linkId, now),
      ];
  // Paid by what was written above: the link, the free service visit, or nothing left after the code.
  const paid = owed.withCredit
    ? "EXISTS (SELECT 1 FROM credit_ledger r WHERE r.kind = 'redeem' AND r.source_id = ?1 AND r.created_at = ?6)"
    : "(?5 = 0 OR EXISTS (SELECT 1 FROM payment_links WHERE id = ?7))";
  const before = [...paidBy, ...owed.fix];
  const written = await db.batch<{ appointmentId: string; windowStart: string }>([
    ...before,
    db
      .prepare(
        `UPDATE changed_demos AS c SET agreed_at = ?6 WHERE ${stands} AND ${paid}
         RETURNING appointment_id AS appointmentId,
           (SELECT window_start FROM appointments WHERE id = appointment_id) AS windowStart`,
      )
      .bind(...values, amount, at, ...(owed.withCredit ? [] : [linkId])),
    ...(await addOnsAsAgreed(db, { visitId, withCredit: owed.withCredit, at })),
  ]);
  const row = written[before.length]?.results[0];
  return row === undefined ? null : { ...row, linked: amount > 0 };
}

/**
 * The add-ons the technician added before the client agreed to the change, priced again as the agreement pays for the
 * visit, as one added after it is: free with the free service visit it uses, else less the code's share. Each is written
 * only where the agreement was, and while the client has not yet agreed to the add-on at its old price.
 */
async function addOnsAsAgreed(
  db: D1Database,
  agreed: { readonly visitId: string; readonly withCredit: boolean; readonly at: string },
): Promise<D1PreparedStatement[]> {
  const { visitId, withCredit, at } = agreed;
  const [visit, { results: added }] = await Promise.all([
    db
      .prepare("SELECT type, tier, window_start, service_city FROM appointments WHERE id = ?1")
      .bind(visitId)
      .first<{ type: VisitType; tier: string | null; window_start: string; service_city: string | null }>(),
    db
      .prepare(
        `SELECT add_on, amount, amount_ex_gst, gst_percent FROM appointment_add_ons
         WHERE appointment_id = ?1 AND added_from = 'visit' AND agreed_at IS NULL AND removed_at IS NULL`,
      )
      .bind(visitId)
      .all<{ add_on: string; amount: number; amount_ex_gst: number; gst_percent: number }>(),
  ]);
  const tier = visit?.tier ?? null;
  if (visit === null || tier === null || added.length === 0) return [];
  const listed = await addOnsFor(
    db,
    { kind: visit.type, tier },
    { on: indiaDate(new Date(visit.window_start)), city: visit.service_city },
  );
  const statements: D1PreparedStatement[] = [];
  for (const row of added) {
    // With a credit it is free whatever the list says; a code's share comes off its price as listed now, or as added
    // where it is listed no more.
    const listedNow = listed.find((each) => each.code === row.add_on)?.price;
    const base = listedNow ?? { amount: row.amount, amount_ex_gst: row.amount_ex_gst, gst_percent: row.gst_percent };
    const price = await addOnPriceOnVisit(db, { id: visitId, withCredit }, base);
    if (price.amount === row.amount) continue;
    statements.push(
      db
        .prepare(
          `UPDATE appointment_add_ons SET amount = ?3, amount_ex_gst = ?4, gst_percent = ?5
           WHERE appointment_id = ?1 AND add_on = ?2 AND added_from = 'visit' AND agreed_at IS NULL
             AND removed_at IS NULL AND amount = ?6
             AND EXISTS (SELECT 1 FROM changed_demos WHERE appointment_id = ?1 AND agreed_at = ?7)`,
        )
        .bind(visitId, row.add_on, price.amount, price.amount_ex_gst, price.gst_percent, row.amount, at),
    );
  }
  return statements;
}

/** What the client pays for the changed demo on the visit: agreed, what they agreed to; else what it costs them now. */
async function priceOfChange(
  db: D1Database,
  change: { readonly visitId: string; readonly personId: string; readonly now: Date },
  row: ChangedPrice,
): Promise<number> {
  if (row.agreed === 1) return row.linked ?? 0;
  return (await owedForChange(db, { ...change, listed: row })).price.amount;
}

/**
 * Where the client's acceptance stands on the visit (../clients/own-patch.ts), and whether they were asked for it at
 * this visit, with what a changed demo costs them.
 */
export async function ownPatchOf(
  db: D1Database,
  visit: { readonly personId: string; readonly appointmentId: string; readonly now: Date },
): Promise<OwnPatchAcceptance> {
  const row = await acceptanceOf(db, visit);
  if (row === null) return { accepted_at: null, asked_at: null, asks: 0, price: null };
  const { accepted_at, asked_at, asks } = row;
  const change = { visitId: visit.appointmentId, personId: visit.personId, now: visit.now };
  // A row with no changed demo has a null amount, whatever its type says.
  const changed = (row.amount as number | null) !== null;
  return { accepted_at, asked_at, asks, price: changed ? await priceOfChange(db, change, row) : null };
}

/** Whether they have accepted, and the price where it was a demo, the one under way first; null where none is. */
export async function ownPatchAsked(db: D1Database, personId: string, now: Date): Promise<OwnPatchAsked | null> {
  const row = await askedRowOf(db, personId, now);
  if (row === null) return null;
  const accepted = row.accepted === 1;
  if ((row.amount as number | null) === null) return { accepted, changed: null };
  const price = await priceOfChange(db, { visitId: row.id, personId, now }, row);
  const unpaid = row.url === null ? "no_link" : "to_pay";
  const owing = row.agreed === 1 && row.linked === null ? "free" : unpaid;
  const payment = row.paid_at === null ? owing : "paid";
  return { accepted, changed: { price, minutes: row.minutes ?? 0, payment, url: row.url } };
}
