// Add-ons on a service, such as dye (docs/decisions/0431-add-ons.md): each one offered with it, by its minutes and its
// price, the service's own where they differ, else the add-on's usual ones (add_ons.minutes, and the price book's
// `add_on:<code>`). An add-on switched off, or still without minutes or a price, is offered nowhere.

import { priceFrom, priceInForce, type Price } from "../money/price-lookup.ts";
import { PAYMENT_HELD, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { ADD_ON_VISITS, takesAddOns } from "../../policy/add-ons.ts";
import { cityOfPerson } from "../cities/cities.ts";

export interface AddOn {
  readonly code: string;
  readonly name: string;
  readonly minutes: number;
  readonly price: Price;
}

/**
 * The add-ons offered with a service of this kind and tier, on a day (India's date) in a city, in the order ops added
 * them: none for a demo, a service the table does not hold, or while none is offered.
 */
export async function addOnsFor(
  db: D1Database,
  service: { readonly kind: VisitType; readonly tier: string },
  at: { readonly on: string; readonly city: string | null },
): Promise<AddOn[]> {
  const [offered = []] = await addOnsForEach(db, [service], at);
  return offered;
}

/** Each service's add-ons, in the order given, in one read. */
export async function addOnsForEach(
  db: D1Database,
  services: readonly { readonly kind: VisitType; readonly tier: string }[],
  at: { readonly on: string; readonly city: string | null },
): Promise<AddOn[][]> {
  if (!services.some((service) => takesAddOns(service.kind))) return services.map(() => []);
  const kinds = ADD_ON_VISITS.map((kind) => `'${kind}'`).join(", ");
  const { results } = await db
    .prepare(
      `SELECT s.kind, s.tier, a.code, a.name, COALESCE(m.minutes, a.minutes) AS minutes,
              COALESCE(${priceInForce("'add_on:' || a.code || ':' || s.kind", "s.tier", "?1", "?2")},
                       ${priceInForce("'add_on:' || a.code", `'${STANDARD_TIER}'`, "?1", "?2")}) AS price
       FROM services s
       JOIN add_on_visits v ON v.kind = s.kind
       JOIN add_ons a ON a.code = v.add_on AND a.offered = 1
       LEFT JOIN add_on_minutes m ON m.add_on = a.code AND m.kind = s.kind AND m.tier = s.tier
       WHERE s.kind IN (${kinds})
       ORDER BY a.created_at, a.code`,
    )
    .bind(at.on, at.city)
    .all<AddOnRow>();
  const byService = new Map<string, AddOn[]>();
  for (const row of results) {
    const addOn = addOnOf(row);
    if (addOn === null) continue;
    const key = `${row.kind}/${row.tier}`;
    byService.set(key, [...(byService.get(key) ?? []), addOn]);
  }
  return services.map((service) => byService.get(`${service.kind}/${service.tier}`) ?? []);
}

interface AddOnRow {
  readonly kind: string;
  readonly tier: string;
  readonly code: string;
  readonly name: string;
  readonly minutes: number | null;
  readonly price: string | null;
}

/** An add-on from its row: null while it lacks minutes or a price. */
function addOnOf(row: AddOnRow): AddOn | null {
  const price = priceFrom(row.price);
  return row.minutes !== null && price !== null
    ? { code: row.code, name: row.name, minutes: row.minutes, price }
    : null;
}

/**
 * The add-ons asked for, from those offered, in the order offered; null where any asked is not offered. Each is asked
 * once: a code asked twice counts once.
 */
export function chosenAddOns(offered: readonly AddOn[], asked: readonly string[]): AddOn[] | null {
  const wanted = new Set(asked);
  const chosen = offered.filter((addOn) => wanted.has(addOn.code));
  return chosen.length === wanted.size ? chosen : null;
}

/** The add-ons asked for as one key, each once, in code order: "" for none. Two holds with the same key hold the same. */
export const addOnsKey = (codes: readonly string[]): string => [...new Set(codes)].sort().join(",");

/**
 * A service held with add-ons: its minutes and price grown by theirs, the whole that the hold keeps, and each add-on's
 * own part beside them for the visit's invoice and a refund of it alone.
 */
export function withAddOns(
  held: { readonly minutes: number; readonly price: Price },
  addOns: readonly AddOn[],
): { readonly minutes: number; readonly price: Price; readonly addOns: readonly AddOn[] } {
  return {
    minutes: addOns.reduce((sum, addOn) => sum + addOn.minutes, held.minutes),
    price: {
      amount: addOns.reduce((sum, addOn) => sum + addOn.price.amount, held.price.amount),
      amount_ex_gst: addOns.reduce((sum, addOn) => sum + addOn.price.amount_ex_gst, held.price.amount_ex_gst),
      gst_percent: held.price.gst_percent,
    },
    addOns,
  };
}

/**
 * A service as it is held: grown by the add-ons asked for, at their prices on the day in the client's city; null where
 * one asked for is not offered. A consultation and fit in one visit grows by their minutes only: nothing is paid at its
 * booking, and their prices are owed with the fit (`addOnsOwedWithFit`).
 */
export async function heldWithAddOns(
  db: D1Database,
  asked: {
    readonly personId: string;
    readonly type: VisitType;
    readonly date: string;
    readonly addOns: readonly string[];
    readonly oneVisit: boolean;
  },
  service: { readonly minutes: number; readonly price: Price; readonly tier: string },
): Promise<{ readonly minutes: number; readonly price: Price; readonly addOns: readonly AddOn[] } | null> {
  if (asked.addOns.length === 0) return { ...service, addOns: [] };
  const city = await cityOfPerson(db, asked.personId);
  const offered = await addOnsFor(db, { kind: asked.type, tier: service.tier }, { on: asked.date, city });
  const chosen = chosenAddOns(offered, asked.addOns);
  if (chosen === null) return null;
  const held = withAddOns(service, chosen);
  return asked.oneVisit ? { ...held, price: service.price } : held;
}

/** For the batch that writes a hold: each add-on held with it, its part of the hold's minutes and amount. */
export function heldAddOns(db: D1Database, holdId: string, addOns: readonly AddOn[]): D1PreparedStatement[] {
  return addOns.map((addOn) =>
    db
      .prepare(
        `INSERT INTO slot_hold_add_ons (hold_id, add_on, minutes, amount, amount_ex_gst, gst_percent)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(holdId, addOn.code, addOn.minutes, addOn.price.amount, addOn.price.amount_ex_gst, addOn.price.gst_percent),
  );
}

/**
 * For the batch that books a hold: the add-ons it was held with, now the visit's, agreed as it is booked; nothing for a
 * hold without any. A credit that pays for the visit pays for its add-ons too.
 */
export function bookedAddOns(db: D1Database, booked: { readonly holdId: string; readonly at: string }) {
  return db
    .prepare(
      `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
         gst_percent, agreed_at)
       SELECT s.appointment_id, h.add_on, ?2, 'booking', h.minutes, CASE WHEN s.use_credit = 1 THEN 0 ELSE h.amount END,
         CASE WHEN s.use_credit = 1 THEN 0 ELSE h.amount_ex_gst END, h.gst_percent, ?2
       FROM slot_hold_add_ons h JOIN slot_holds s ON s.id = h.hold_id
       WHERE h.hold_id = ?1 AND s.state = 'booked' AND s.appointment_id IS NOT NULL
       ON CONFLICT (appointment_id, add_on) DO NOTHING`,
    )
    .bind(booked.holdId, booked.at);
}

/**
 * Add-ons booked with a consultation and fit in one visit, owed with the fit once the client chooses their hair system
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): each at its price on the visit's day for the hair system
 * fitted, or as booked while it has no price that day. None for a visit without any, those taken off, or not a one
 * visit.
 */
export async function addOnsOwedWithFit(
  db: D1Database,
  visit: { readonly appointmentId: string; readonly tier: string; readonly day: string },
  city: string | null,
): Promise<AddOn[]> {
  const [{ results: booked }, priced] = await Promise.all([
    db
      .prepare(
        `SELECT d.add_on AS code, o.name, d.minutes, d.amount, d.amount_ex_gst, d.gst_percent
         FROM appointment_add_ons d
         JOIN appointments a ON a.id = d.appointment_id
         JOIN add_ons o ON o.code = d.add_on
         WHERE d.appointment_id = ?1 AND d.agreed_at IS NOT NULL AND d.removed_at IS NULL AND a.one_visit IS NOT NULL
         ORDER BY d.added_at, o.created_at, o.code`,
      )
      .bind(visit.appointmentId)
      .all<{
        code: string;
        name: string;
        minutes: number;
        amount: number;
        amount_ex_gst: number;
        gst_percent: number;
      }>(),
    addOnsFor(db, { kind: "first_fit", tier: visit.tier }, { on: visit.day, city }),
  ]);
  const today = new Map(priced.map((addOn) => [addOn.code, addOn.price]));
  return booked.map(({ code, name, minutes, amount, amount_ex_gst, gst_percent }) => ({
    code,
    name,
    minutes,
    price: today.get(code) ?? { amount, amount_ex_gst, gst_percent },
  }));
}

/**
 * For the batch that takes a booked add-on off a visit paid at the visit and not yet paid: what is asked for there drops
 * by what the add-on came to, never below nothing, where the add-on was taken off by this batch (`removal_id` =
 * `removalId`). Brought to nothing, nothing is collected there: the visit is paid at the visit no more.
 */
export function payAtVisitLess(
  db: D1Database,
  taken: {
    readonly visitId: string;
    readonly code: string;
    readonly at: string;
    readonly removalId: string;
    readonly part: Price;
  },
): D1PreparedStatement {
  const { visitId, code, at, removalId, part } = taken;
  return db
    .prepare(
      `UPDATE slot_holds SET amount = MAX(0, amount - ?4), amount_ex_gst = MAX(0, amount_ex_gst - ?5), updated_at = ?3,
         pay_at_visit = CASE WHEN amount - ?4 <= 0 THEN 0 ELSE pay_at_visit END
       WHERE appointment_id = ?1 AND pay_at_visit = 1 AND state = 'booked' AND ?4 > 0
         AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.appointment_id = ?1 AND ${visitOwnPayment("p")}
                           AND ${statusIn("p.status", PAYMENT_HELD)})
         AND EXISTS (SELECT 1 FROM appointment_add_ons WHERE appointment_id = ?1 AND add_on = ?2 AND removal_id = ?6)`,
    )
    .bind(visitId, code, at, part.amount, part.amount_ex_gst, removalId);
}

/** For the batch that closes a one visit that fitted nothing: its add-ons fall away with the fit, and nothing is owed. */
export function addOnsFallAway(db: D1Database, appointmentId: string, at: string): D1PreparedStatement {
  return db
    .prepare("UPDATE appointment_add_ons SET removed_at = COALESCE(removed_at, ?2) WHERE appointment_id = ?1")
    .bind(appointmentId, at);
}

/**
 * The minutes the visit's add-ons put on its window, every one it took: one taken off on the day leaves its minutes on
 * the visit.
 */
export async function addOnMinutesOf(db: D1Database, appointmentId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(minutes), 0) AS minutes FROM appointment_add_ons WHERE appointment_id = ?1")
    .bind(appointmentId)
    .first<{ minutes: number }>();
  return row?.minutes ?? 0;
}
