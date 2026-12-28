// What a client may book, and the days and windows still open to them, with who could take each.

import { addDays, indiaDate } from "../../lib/india-time.ts";
import { replacementOpens, replacementOpensOn, type NextVisitDays } from "../../policy/next-visit.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { steer } from "../../policy/steering.ts";
import { heldOnLink, paidNotBooked } from "./hold-stages.ts";
import { remakesOwed } from "./remakes.ts";
import { windowsFitting, type BookingWindow } from "../../config/scheduling.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { isOwnPatch, OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { unitsFor } from "../../policy/visit-length.ts";
import { windowTimesOf } from "../../policy/slot-times.ts";
import { startOffers, type StartOffer } from "./start-offers.ts";
import { FITTED, theirsDueOnSql } from "../clients/fitted.ts";
import { loadSlotSchedule } from "./slot-times.ts";
import { type Moving, type Technician } from "./occupancy.ts";
import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import type { Fitting } from "./occupancy.ts";
import { missedDayOver, todayStartsOf } from "../visits/visit-begun.ts";

/**
 * The client's visit `a` booked and still to happen: not one nobody arrived at, once its day is over (missedDayOver).
 * `todayStarts` is the start of today in India.
 */
export const stillToHappen = (
  person: string,
  todayStarts: string,
): string => `a.person_id = ${person} AND a.deleted_at IS NULL
  AND ${statusIn("a.status", VISIT_LIVE)} AND NOT ${missedDayOver("a", todayStarts)}`;
const STILL_TO_HAPPEN = stillToHappen("?1", "?2");

const PAID_HOLD = paidNotBooked("slot_holds");

/** India's day the hair system the client ?1 wears falls due; null while none is in wear with a day set. */
export const WORN_DUE_ON = `SELECT MIN(replacement_due_at) FROM pieces
  WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL AND replaced_at IS NULL
    AND replacement_due_at IS NOT NULL`;

/** What decides the types a client ?1 may book today, which began at ?2, at the moment ?3, in one statement. */
const STAGE = `SELECT
  ${FITTED} AS fitted,
  EXISTS (SELECT 1 FROM appointments WHERE person_id = ?1 AND deleted_at IS NULL AND status = 'completed'
    AND type = 'consultation') AS consulted,
  EXISTS (SELECT 1 FROM appointments a WHERE ${STILL_TO_HAPPEN}
      AND (a.type = 'consultation' OR a.one_visit = 'booked'))
    OR EXISTS (SELECT 1 FROM slot_holds WHERE person_id = ?1 AND ${PAID_HOLD}
      AND (type = 'consultation' OR one_visit = 1)) AS consultation_live,
  EXISTS (SELECT 1 FROM appointments a WHERE ${STILL_TO_HAPPEN} AND a.type = 'first_fit')
    OR EXISTS (SELECT 1 FROM slot_holds WHERE person_id = ?1 AND ${PAID_HOLD} AND type = 'first_fit')
    AS first_fit_live,
  EXISTS (SELECT 1 FROM appointments a WHERE ${STILL_TO_HAPPEN} AND a.type = 'replacement')
    OR EXISTS (SELECT 1 FROM slot_holds WHERE person_id = ?1 AND ${PAID_HOLD} AND type = 'replacement')
    AS replacement_live,
  EXISTS (SELECT 1 FROM appointments a WHERE ${STILL_TO_HAPPEN} AND a.type = 'service')
    OR EXISTS (SELECT 1 FROM slot_holds WHERE person_id = ?1 AND type = 'service'
      AND (${PAID_HOLD} OR ${heldOnLink("slot_holds", "?3")}))
    AS service_live,
  (${WORN_DUE_ON}) AS worn_due_on,
  ${theirsDueOnSql("?1")} AS theirs_due_on`;

interface StageRow {
  fitted: number;
  consulted: number;
  consultation_live: number;
  first_fit_live: number;
  /** A replacement booked and still to happen, or paid for and still to be booked. */
  replacement_live: number;
  /** A service visit the same, or on a payment link ops sent that is open: one we have not fitted has one at a time. */
  service_live: number;
  worn_due_on: string | null;
  /** The same of another brand's we have serviced (theirsDueOnSql). */
  theirs_due_on: string | null;
}

/**
 * The types a client may book: a consultation first, then a first fit, then service visits and replacements.
 * A consultation, a first fit or a service of their own patch is booked once at a time: not while one is still to
 * happen (liveVisitOf). A replacement only from the first day of the month the hair system in wear falls due, within how
 * far ahead a visit may be booked, and not while one is booked (ADR 0253). One owed free, by a remake or a recall, is
 * ops' to book. Where we service another brand's, a first fit from the month that falls due, consulted or not (ADR 0425).
 */
export async function bookableTypes(
  db: D1Database,
  personId: string,
  now: Date,
  days?: NextVisitDays,
): Promise<VisitType[]> {
  // A fit or a replacement owed free is booked by ops, its payment kept with it: the client is sold no other meanwhile.
  const [row, owed, inputs] = await Promise.all([
    db.prepare(STAGE).bind(personId, todayStartsOf(now), now.toISOString()).first<StageRow>(),
    remakesOwed(db, personId),
    days === undefined ? readOpsInputs(db, now).then((read) => read.nextVisitDays) : Promise.resolve(days),
  ]);
  const owes = (kind: "first_fit" | "replacement") => owed.some((remake) => remake.kind === kind);
  if (row?.fitted === 1)
    return replacementBookable(row, owes("replacement"), now, inputs) ? ["service", "replacement"] : ["service"];
  // Not fitted by us, they may have their own patch serviced meanwhile (docs/decisions/0406-service-your-own-patch.md).
  const ownPatch: VisitType[] = row?.service_live === 1 ? [] : ["service"];
  if (row?.consulted === 1)
    return row.first_fit_live === 1 || owes("first_fit") ? ownPatch : ["first_fit", ...ownPatch];
  const other: VisitType[] = row?.consultation_live === 1 ? ownPatch : ["consultation", ...ownPatch];
  const due = row === null || row.first_fit_live === 1 || owes("first_fit") ? null : row.theirs_due_on;
  return replacementOpens(due, addDays(indiaDate(now), 1), inputs) === null ? other : ["first_fit", ...other];
}

function replacementBookable(row: StageRow, owed: boolean, now: Date, days: NextVisitDays): boolean {
  if (owed || row.replacement_live === 1) return false;
  return replacementOpens(row.worn_due_on, addDays(indiaDate(now), 1), days) !== null;
}

/**
 * Whether the visit asked for may be booked, as far as a replacement goes: not while one is booked or paid for, and
 * only on or after the first day of the month the client's hair system falls due. Ops book one owed free, a remake or
 * a recall's (`covers`), whenever it suits; any other kind is not this rule's.
 */
export async function replacementOpenOn(
  db: D1Database,
  asked: {
    readonly kind: VisitType;
    readonly personId: string;
    readonly date: string;
    readonly covers?: unknown;
    readonly now: Date;
  },
): Promise<boolean> {
  if (asked.kind !== "replacement") return true;
  const row = await db
    .prepare(
      `SELECT (${WORN_DUE_ON}) AS due_on,
         EXISTS (SELECT 1 FROM appointments a WHERE ${STILL_TO_HAPPEN} AND a.type = 'replacement')
           OR EXISTS (SELECT 1 FROM slot_holds WHERE person_id = ?1 AND ${PAID_HOLD} AND type = 'replacement')
           AS booked`,
    )
    .bind(asked.personId, todayStartsOf(asked.now))
    .first<{ due_on: string | null; booked: number }>();
  if (row?.booked === 1) return false;
  if (asked.covers !== undefined) return true;
  const dueOn = row?.due_on ?? null;
  return dueOn !== null && asked.date >= replacementOpensOn(dueOn);
}

/** A visit asked about: its kind, and its service where that decides. */
interface AskedOf {
  readonly type: VisitType;
  readonly tier?: string | null;
}

/** Whether a client has one at a time: a consultation, a first fit, or a service of a patch we did not supply. */
export const oneAtATime = ({ type, tier = null }: AskedOf): boolean =>
  type === "consultation" || type === "first_fit" || isOwnPatch(type, tier);

/** Of the service visits, only those of a patch we did not supply count there (oneAtATime); `row` is the visit's. */
export const countsOnce = (row: string): string => `(${row}.type <> 'service' OR ${row}.tier = '${OWN_PATCH_TIER}')`;

export interface LiveVisit {
  readonly date: string;
  readonly window: BookingWindow;
  /** Its start; null for a hold paid for before holds kept their start. */
  readonly startsAt: Date | null;
}

/**
 * The client's visit of this kind still to happen: booked, or paid for and still to be booked, other than the
 * hold `exceptHoldId`. Null when there is none, and always for one a client may have several of. A consultation
 * and fit in one visit is the client's consultation still to happen as well as their first fit
 * (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).
 */
export async function liveVisitOf(
  db: D1Database,
  personId: string,
  { type, tier, now }: AskedOf & { readonly now: Date },
  exceptHoldId: string | null = null,
): Promise<LiveVisit | null> {
  if (!oneAtATime({ type, tier: tier ?? null })) return null;
  const [booked, paid] = await Promise.all([
    db
      .prepare(
        `SELECT a.window_start FROM appointments a
         WHERE ${STILL_TO_HAPPEN} AND (a.type = ?3 OR (?3 = 'consultation' AND a.one_visit = 'booked'))
           AND ${countsOnce("a")}
         ORDER BY a.window_start LIMIT 1`,
      )
      .bind(personId, todayStartsOf(now), type)
      .first<{ window_start: string }>(),
    db
      .prepare(
        `SELECT date, window_label, starts_at FROM slot_holds
         WHERE person_id = ?1 AND (type = ?2 OR (?2 = 'consultation' AND one_visit = 1)) AND ${PAID_HOLD}
           AND ${countsOnce("slot_holds")} AND id IS NOT ?3 LIMIT 1`,
      )
      .bind(personId, type, exceptHoldId)
      .first<{ date: string; window_label: BookingWindow; starts_at: string | null }>(),
  ]);
  if (booked !== null) {
    const { date, window } = (await loadSlotSchedule(db)).at(booked.window_start);
    return { date, window, startsAt: new Date(booked.window_start) };
  }
  if (paid === null) return null;
  return {
    date: paid.date,
    window: paid.window_label,
    startsAt: paid.starts_at === null ? null : new Date(paid.starts_at),
  };
}

/**
 * When the client's next visit of any kind starts, today's among them: booked, or paid for and still to be booked. One they
 * are moving is where it goes, not where it was, unless that day has gone by. Null for none, whatever is still open from a day gone by.
 */
export async function nextToCome(db: D1Database, personId: string, now: Date): Promise<Date | null> {
  const start = await db
    .prepare(
      `SELECT MIN(start) AS start FROM (
         SELECT a.window_start AS start FROM appointments a WHERE a.person_id = ?1 AND a.deleted_at IS NULL
           AND a.window_start >= ?2 AND ${statusIn("a.status", VISIT_LIVE)}
           AND NOT EXISTS (SELECT 1 FROM slot_holds h WHERE h.moves_appointment_id = a.id AND ${paidNotBooked("h")}
             AND h.starts_at >= ?2)
         UNION ALL SELECT starts_at FROM slot_holds WHERE person_id = ?1 AND starts_at >= ?2 AND ${PAID_HOLD})`,
    )
    .bind(personId, todayStartsOf(now))
    .first<string | null>("start");
  return start === null ? null : new Date(start);
}

/**
 * Whether the hold `hold`, of a demo or a one visit and no move, would be their second: another is to come, as liveVisitOf
 * reads it. Asked in the write that confirms the hold, since two bookings at one moment each find none before it.
 */
export const secondDemoSql = (hold: string, todayStarts: string): string => {
  const isDemo = (of: string): string => `(${of}.type = 'consultation' OR ${of}.one_visit = 1)`;
  return `(${hold}.moves_appointment_id IS NULL AND ${isDemo(hold)} AND (
    EXISTS (SELECT 1 FROM appointments a WHERE ${stillToHappen(`${hold}.person_id`, todayStarts)}
      AND (a.type = 'consultation' OR a.one_visit = 'booked'))
    OR EXISTS (SELECT 1 FROM slot_holds other WHERE other.person_id = ${hold}.person_id AND other.id <> ${hold}.id
      AND ${paidNotBooked("other")} AND ${isDemo("other")})))`;
};

/** Refuses the batch where the hold just made and confirmed would be their second demo: a hold is never without its person. */
export const noSecondDemo = (db: D1Database, holdId: string, now: Date): D1PreparedStatement =>
  db
    .prepare(`UPDATE slot_holds SET person_id = NULL WHERE id = ?1 AND ${secondDemoSql("slot_holds", "?2")}`)
    .bind(holdId, todayStartsOf(now));

interface WindowOffer {
  readonly window: BookingWindow;
  /** Whether a technician is free to take the visit in it: never the one who took the client's visit before or after. */
  readonly open: boolean;
}

/** A window of a day, and the technicians free to take the visit in it. */
interface WindowTechnicians {
  readonly window: BookingWindow;
  readonly technicians: Technician[];
}

/** A visit to place: how long it takes, and the day its service is retired from, if it is. */
interface VisitToPlace {
  /** Its kind, which decides whether it may be booked for today; left out, today is not offered. */
  readonly type?: VisitType | null;
  readonly minutes: number;
  readonly until?: string | null;
  /** A fit, which only a technician trained to fit takes (ADR 0119), and one who can reach its piece. */
  readonly fitting?: Fitting | null;
}

/** Whose visit it is, and what it stands in for: a move in place keeps its technician, a replaced visit gives way. */
interface Placing {
  readonly personId: string | null;
  /** A move in place: only its own technician may take it, and its own time is left out. */
  readonly moving?: Moving | null;
  /** The visit a charged move books this one in place of, which stands next to it no longer. */
  readonly replacing?: string | null;
  /** The client's own unpaid holds are left out, which the app's hold would let go. */
  readonly ownUnpaid?: boolean;
  /** The service of a new visit, whose window the client's own hold at Checkout leaves open to them. */
  readonly atCheckout?: { readonly type: string; readonly tier: string } | null;
  /** The pincode the visit is booked at, as the site's form gives it; left out, the client's current address. */
  readonly pincode?: string | null;
}

/** A start as a window offers it: who can take it, and, steered for a client, whether it is marked Recommended. */
type WindowStart = StartOffer & { readonly recommended?: boolean };

/**
 * Each window of each day from `from` that a visit this long can start in, and the technicians free to take it: those
 * who can take a start inside it (./start-offers.ts), best first. A window the visit is too long to start in, as a
 * first fit's evening, is left out. `steered`, as for a client, a start ops do not offer clients is left out, and the
 * day's cheapest marked (src/policy/steering.ts); ops see every start.
 */
async function windowsOf({
  db,
  placing,
  visit,
  range,
  now,
  steered = false,
}: {
  db: D1Database;
  placing: Placing;
  visit: VisitToPlace;
  range: { readonly from: string; readonly days: number };
  now: Date;
  steered?: boolean;
}): Promise<{ date: string; windows: WindowTechnicians[]; starts: readonly WindowStart[] }[]> {
  const { personId, moving = null, replacing = null, ownUnpaid = false, atCheckout = null, pincode = null } = placing;
  const [offers, schedule, inputs] = await Promise.all([
    startOffers({
      db,
      placing: {
        personId,
        moving,
        replacing,
        pincode,
        leaving: {
          ownUnpaidOf: ownUnpaid ? personId : null,
          ownCheckoutOf: atCheckout === null || personId === null ? null : { personId, ...atCheckout },
        },
      },
      visit,
      from: range.from,
      days: range.days,
      now,
    }),
    loadSlotSchedule(db),
    readOpsInputs(db, now),
  ]);
  const startable = windowsFitting(unitsFor(visit.minutes));
  return offers.map(({ date, starts: all }) => {
    const starts: readonly WindowStart[] = steered ? steer(all, inputs.steering, moving?.technicianId ?? null) : all;
    const hours = windowTimesOf(schedule.on(date));
    const windows = startable.map((window): WindowTechnicians => {
      const inside = starts.filter((start) => start.time >= hours[window].start && start.time < hours[window].end);
      const technicians = new Map<string, Technician>();
      for (const start of inside)
        for (const taker of start.takers) technicians.set(taker.technician.id, taker.technician);
      return { window, technicians: [...technicians.values()] };
    });
    return { date, windows, starts };
  });
}

/**
 * Each window of each day from `from` that a visit of this many minutes can start in, and whether anyone can take it.
 * A window the visit is too long to start in, as a first fit's evening, is left out. A day from `until` on, the day a
 * service is retired from, is offered to nobody. With no person, as for the site's form, nobody stands beside it.
 */
export async function availability({
  db,
  placing,
  visit,
  from,
  days,
  now,
}: {
  db: D1Database;
  placing: Placing;
  visit: VisitToPlace;
  from: string;
  days: number;
  now: Date;
}): Promise<{ date: string; windows: WindowOffer[]; starts: readonly OpenStart[] }[]> {
  const offered = await windowsOf({ db, placing, visit, range: { from, days }, now, steered: true });
  return offered.map(({ date, windows, starts }) => ({
    date,
    windows: windows.map(({ window, technicians }) => ({ window, open: technicians.length > 0 })),
    starts: starts.map(({ time, startsAt, recommended = false }) => ({ time, startsAt, recommended })),
  }));
}

/**
 * A start someone can take, on India's clock and as an instant (docs/decisions/0210-booking-by-start-time.md), and
 * whether it is one of the day's that cost least, marked Recommended.
 */
interface OpenStart {
  readonly time: string;
  readonly startsAt: Date;
  readonly recommended: boolean;
}

/**
 * Each window of each day from `from` that a visit this long can start in: the technicians free to take it, none who
 * took the client's visit before or after it, for ops to choose from as they book.
 */
export async function freeTechnicians({
  db,
  personId,
  visit,
  from,
  days,
  now,
}: {
  db: D1Database;
  personId: string;
  visit: VisitToPlace;
  from: string;
  days: number;
  now: Date;
}): Promise<{ date: string; windows: WindowTechnicians[]; starts: readonly StartOffer[] }[]> {
  return windowsOf({ db, placing: { personId }, visit, range: { from, days }, now });
}
