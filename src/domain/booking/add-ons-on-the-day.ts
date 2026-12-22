// Add-ons added by the technician at a visit under way (docs/decisions/0431-add-ons.md), as a demo is changed into a
// service (./demo-to-service.ts): the add-on is written at once, the visit's end grows by its minutes, and only the
// add-on itself waits for the client to agree in their app, whose payment link then goes. A visit a credit pays for
// pays for its add-ons too; a discount code that takes a share off the visit takes the same share off each, up to one
// limit for them and the visit together, and one of a fixed amount, already used, takes nothing more.

import { statusIn, VISIT_LIVE, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { ADD_ON_VISITS } from "../../policy/add-ons.ts";
import { amountOff } from "../../policy/discount-codes.ts";
import {
  addOnPriceUnder,
  codeAsRead,
  codeOnVisit,
  limitLeft,
  takenByAddOns,
  takenOffAddOns,
  type VisitCode,
} from "../money/discount-code-uses.ts";
import { addOnGrowsVisitStatement } from "../visits/add-on-grows-visit.ts";
import { creditSpentOn } from "../visits/visit-facts.ts";
import { visitUpkeep } from "../visits/visit-upkeep.ts";
import { addOnsFor, type AddOn } from "./add-ons.ts";
import { visitPriceOf } from "./client-prices.ts";
import { roomFromNow, type Asked, type DemoRow } from "./demo-to-service.ts";

/** A visit under way that takes add-ons, worked and not closed: its own row, as SQL on appointments `a`. */
export const VISIT_UNDER_WAY = `a.type IN (${ADD_ON_VISITS.map((kind) => `'${kind}'`).join(", ")})
  AND a.status = 'in_progress' AND a.deleted_at IS NULL AND a.technician_draft = 0
  AND NOT EXISTS (SELECT 1 FROM visit_outcomes o WHERE o.appointment_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM job_events e WHERE e.appointment_id = a.id AND e.kind = 'outcome' AND e.superseded = 0)`;

interface VisitRow extends DemoRow {
  readonly type: "first_fit" | "service" | "replacement";
  readonly tier: string | null;
  readonly window_end: string;
  readonly technician_id: string;
  /** 1 where a credit pays for the visit: booked on one, or a demo changed into it and agreed on a free visit. */
  readonly use_credit: number;
  /** Set on a demo and fit in one visit, whose add-ons are booked with it, never added on the day. */
  readonly one_visit: string | null;
}

/** This technician's visit under way that takes add-ons; null for none. */
function visitUnderWay(db: D1Database, { jobId, technicianId }: Asked): Promise<VisitRow | null> {
  return db
    .prepare(
      `SELECT a.person_id, a.window_start, a.window_end, a.service_pincode, a.service_city, a.type, a.tier,
              a.technician_id, a.one_visit,
              (COALESCE((SELECT MAX(h.use_credit) FROM slot_holds h
                         WHERE h.appointment_id = a.id AND h.state = 'booked'), 0) = 1
                OR ${creditSpentOn("a.id")}) AS use_credit
       FROM appointments a WHERE a.id = ?1 AND a.technician_id = ?2 AND ${VISIT_UNDER_WAY}`,
    )
    .bind(jobId, technicianId)
    .first<VisitRow>();
}

/** An add-on the technician may add now: its price to the client, and what it means for the kit and the day. */
export interface AddOnOffer extends AddOn {
  /** How many of the consumable it uses are in the technician's kit; null for an add-on that uses none. */
  readonly inKit: number | null;
  /** Whether it would run past the end of the day or into the drive to the next visit; it may be added all the same. */
  readonly late: boolean;
  /** When the technician's next visit today starts, where it would run into it; null otherwise. */
  readonly nextAt: string | null;
}

/** An add-on on the visit, booked with it or added at it, and where its payment stands. */
export interface AddedAddOn {
  readonly code: string;
  readonly name: string;
  readonly minutes: number;
  /** In paise, GST included: what the client pays for it, 0 where a credit or code covers it. */
  readonly price: number;
  readonly from: "booking" | "visit";
  readonly agreed: boolean;
  /** Its own payment link, once the client agreed to a price; null before, or where there is nothing to pay. */
  readonly link: { readonly url: string | null; readonly sent: boolean; readonly paid: boolean } | null;
}

/** The add-ons on the visit, in the order ops added them; none taken off. */
export async function addedAddOns(db: D1Database, jobId: string): Promise<AddedAddOn[]> {
  const { results } = await db
    .prepare(
      `SELECT d.add_on AS code, o.name, d.minutes, d.amount AS price, d.added_from, d.agreed_at,
              l.id AS link_id, l.short_url, l.sent_at, l.paid_at
       FROM appointment_add_ons d
       JOIN add_ons o ON o.code = d.add_on
       LEFT JOIN payment_links l ON l.add_on_appointment_id = d.appointment_id AND l.add_on = d.add_on
       WHERE d.appointment_id = ?1 AND d.removed_at IS NULL
       ORDER BY o.created_at, o.code`,
    )
    .bind(jobId)
    .all<{
      code: string;
      name: string;
      minutes: number;
      price: number;
      added_from: "booking" | "visit";
      agreed_at: string | null;
      link_id: string | null;
      short_url: string | null;
      sent_at: string | null;
      paid_at: string | null;
    }>();
  return results.map((row) => ({
    code: row.code,
    name: row.name,
    minutes: row.minutes,
    price: row.price,
    from: row.added_from,
    agreed: row.agreed_at !== null,
    link: row.link_id === null ? null : { url: row.short_url, sent: row.sent_at !== null, paid: row.paid_at !== null },
  }));
}

/** How many of each consumable are in the technician's kit. */
async function kitCounts(db: D1Database, technicianId: string, codes: readonly string[]): Promise<Map<string, number>> {
  if (codes.length === 0) return new Map();
  const { results } = await db
    .prepare(
      `SELECT consumable_code AS code, SUM(quantity) AS count FROM stock_movements
       WHERE location = 'kit' AND technician_id = ?1 AND consumable_code IN (SELECT value FROM json_each(?2))
       GROUP BY consumable_code`,
    )
    .bind(technicianId, JSON.stringify(codes))
    .all<{ code: string; count: number }>();
  return new Map(results.map((row) => [row.code, Math.max(0, row.count)]));
}

/** Minutes from now to the visit's end as planned, at least none. */
const minutesLeft = (visit: VisitRow, now: Date) =>
  Math.max(0, Math.ceil((new Date(visit.window_end).getTime() - now.getTime()) / 60_000));

/** What the code takes off the visit itself, before GST: as fixed on it, or, not fixed yet, as its price stands. */
async function takenOffVisit(
  db: D1Database,
  visit: VisitRow & { readonly id: string; readonly tier: string },
  code: VisitCode,
): Promise<number> {
  if (code.amountOff !== null) return code.amountOff;
  const { type, tier, service_city: city, person_id: personId } = visit;
  const changedAt = await db
    .prepare("SELECT amount_ex_gst FROM changed_demos WHERE appointment_id = ?1")
    .bind(visit.id)
    .first<{ amount_ex_gst: number }>();
  const price =
    changedAt ?? (await visitPriceOf(db, { type, tier, on: indiaDate(new Date(visit.window_start)), city, personId }));
  return price === null ? 0 : amountOff(code.terms, price.amount_ex_gst);
}

/** What the visit's code took off the add-ons added at it so far, and what is left of its limit for one more. */
async function limitOnAddOns(
  db: D1Database,
  visit: VisitRow & { readonly id: string; readonly tier: string },
  code: VisitCode | null,
): Promise<{ readonly taken: number; readonly left: number }> {
  if (code === null || limitLeft(code, 0) === Infinity) return { taken: 0, left: Infinity };
  const [onVisit, taken] = await Promise.all([takenOffVisit(db, visit, code), takenByAddOns(db, visit.id, code)]);
  return { taken, left: limitLeft(code, onVisit + taken) };
}

/**
 * The add-ons offered with the visit at its price and length today, none already on it, and none at a demo and fit in
 * one visit; null for no visit under way.
 */
async function offeredOnTheVisit(db: D1Database, asked: Asked) {
  const visit = await visitUnderWay(db, asked);
  const tier = visit?.tier ?? null;
  if (visit === null || tier === null) return null;
  const on = indiaDate(new Date(visit.window_start));
  const [offered, { results: onIt }] = await Promise.all([
    visit.one_visit === null ? addOnsFor(db, { kind: visit.type, tier }, { on, city: visit.service_city }) : [],
    db
      .prepare("SELECT add_on FROM appointment_add_ons WHERE appointment_id = ?1")
      .bind(asked.jobId)
      .all<{ add_on: string }>(),
  ]);
  const taken = new Set(onIt.map((row) => row.add_on));
  const row = { ...visit, id: asked.jobId };
  const withCredit = row.use_credit === 1;
  const code = withCredit ? null : await codeOnVisit(db, row.id);
  const { taken: takenByCode, left } = await limitOnAddOns(db, { ...row, tier }, code);
  const priced = offered
    .filter((addOn) => !taken.has(addOn.code))
    .map((addOn) => ({ ...addOn, listed: addOn.price, price: addOnPriceUnder(code, withCredit, addOn.price, left) }));
  const limited = left === Infinity ? null : takenByCode;
  return { visit: row, offered: priced, useId: code?.useId ?? null, limited };
}

/**
 * The add-ons the technician may add to their visit under way, each with its kit count and whether it would run late;
 * null where it is not their visit under way, or not one that takes add-ons.
 */
export async function addOnsOnTheDay(db: D1Database, asked: Asked): Promise<AddOnOffer[] | null> {
  const found = await offeredOnTheVisit(db, asked);
  if (found === null) return null;
  const { visit, offered } = found;
  const consumables = await db
    .prepare(
      `SELECT code, consumable FROM add_ons
       WHERE consumable IS NOT NULL AND code IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(offered.map((addOn) => addOn.code)))
    .all<{ code: string; consumable: string }>();
  const usesOf = new Map(consumables.results.map((row) => [row.code, row.consumable]));
  const kit = await kitCounts(db, asked.technicianId, [...new Set(usesOf.values())]);
  const left = minutesLeft(visit, asked.now);
  const next = await nextVisitToday(db, visit, asked);
  return Promise.all(
    offered.map(async (addOn) => {
      const uses = usesOf.get(addOn.code);
      const late = !(await roomFromNow(db, visit, asked, left + addOn.minutes));
      return { ...addOn, inKit: uses === undefined ? null : (kit.get(uses) ?? 0), late, nextAt: late ? next : null };
    }),
  );
}

/** When the technician's next visit after this one starts today, as the Tasks board finds it (../dispatch/late-for-next.ts). */
async function nextVisitToday(
  db: D1Database,
  visit: VisitRow & { readonly id: string },
  asked: Asked,
): Promise<string | null> {
  const tomorrow = indiaInstant(addDays(indiaDate(asked.now), 1), "00:00").toISOString();
  return db
    .prepare(
      `SELECT x.window_start FROM appointments x
       WHERE x.technician_id = ?1 AND x.id <> ?2 AND x.deleted_at IS NULL
         AND ${statusIn("x.status", VISIT_LIVE)} AND ${statusIn("x.status", VISIT_NOT_BEGUN)}
         AND x.window_start >= ?3 AND x.window_start < ?4
       ORDER BY x.window_start LIMIT 1`,
    )
    .bind(asked.technicianId, visit.id, visit.window_start, tomorrow)
    .first<string>("window_start");
}

/** Why an add-on may not be added: not this technician's visit under way, or not offered with it, or on it already. */
export type AddOnRefusal = "not_offered";

/**
 * The add-on added to the visit, once: asked again, as a tap after the phone stopped waiting for the first, it is
 * answered as added. It waits for the client's agreement; the visit's end grows by its minutes at once. One that runs
 * into the technician's next visit is still added, and kept as late, for ops (../dispatch/late-for-next.ts).
 */
export async function addOnTheDay(
  db: D1Database,
  asked: Asked & { readonly code: string },
): Promise<{ readonly ok: true; readonly added: AddedAddOn } | { readonly ok: false; readonly refusal: AddOnRefusal }> {
  const before = await addedByTechnician(db, asked);
  if (before !== null) return { ok: true, added: before };
  const found = await offeredOnTheVisit(db, asked);
  const addOn = found?.offered.find((each) => each.code === asked.code);
  if (found === null || addOn === undefined) return { ok: false, refusal: "not_offered" };
  const { jobId, technicianId, now } = asked;
  const at = now.toISOString();
  const late = !(await roomFromNow(db, found.visit, asked, minutesLeft(found.visit, now) + addOn.minutes));
  const { amount, amount_ex_gst: exGst, gst_percent: gst } = addOn.price;
  const listed = [addOn.listed.amount, addOn.listed.amount_ex_gst] as const;
  // Written only while the visit's code is the one it was priced under, and a code's limit has as much left: one entered
  // or taken off meanwhile, or another add-on added under it, changes the price.
  await db.batch([
    db
      .prepare(
        `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
           gst_percent, late, listed_amount, listed_amount_ex_gst, code_use_id)
         SELECT a.id, ?2, ?3, 'visit', ?5, ?6, ?7, ?8, ?9, ?11, ?12, ?10 FROM appointments a
         WHERE a.id = ?1 AND a.technician_id = ?4 AND ${VISIT_UNDER_WAY} AND ${codeAsRead("?1", "?10")}
           AND (?13 IS NULL OR ${takenOffAddOns("?1", "?10")} = ?13)
         ON CONFLICT (appointment_id, add_on) DO NOTHING`,
      )
      .bind(
        jobId,
        asked.code,
        at,
        technicianId,
        addOn.minutes,
        amount,
        exGst,
        gst,
        late ? 1 : 0,
        found.useId,
        ...listed,
        found.limited,
      ),
    addOnGrowsVisitStatement(db, { visitId: jobId, addOn: asked.code, at, minutes: addOn.minutes }),
    ...visitUpkeep(db, { visits: [jobId] }, at),
  ]);
  // Lost to the visit's close, or to another tap of the same add-on, which added it.
  const made = await addedByTechnician(db, asked);
  return made === null ? { ok: false, refusal: "not_offered" } : { ok: true, added: made };
}

/** The add-on as the technician added it to their visit, standing; null for none. */
async function addedByTechnician(db: D1Database, asked: Asked & { readonly code: string }) {
  const mine = await db
    .prepare(
      `SELECT 1 FROM appointment_add_ons d JOIN appointments a ON a.id = d.appointment_id
       WHERE d.appointment_id = ?1 AND d.add_on = ?2 AND d.added_from = 'visit' AND d.removed_at IS NULL
         AND a.technician_id = ?3`,
    )
    .bind(asked.jobId, asked.code, asked.technicianId)
    .first();
  if (mine === null) return null;
  return (await addedAddOns(db, asked.jobId)).find((added) => added.code === asked.code) ?? null;
}
