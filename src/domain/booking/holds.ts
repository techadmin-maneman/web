// A client's hold, as the app shows it (docs/decisions/0045-self-serve-booking.md): the window held for ten
// minutes while they pay, the service it is for, what it costs, with the discount code entered on it
// (docs/decisions/0108-discount-codes.md), and what became of it. Letting one go, and what Checkout is opened with. A hold is made by holdSlot (src/domain/booking/hold-slot.ts) and booked by startBooking
// (src/domain/booking/bookings.ts).

import { withGst } from "../../config/gst.ts";
import type { BookingWindow } from "../../config/scheduling.ts";
import { windowTimesOf, type WindowTimes } from "../../policy/slot-times.ts";
import { VISIT_TYPE_NAMES, type VisitType } from "../../config/visit-types.ts";
import {
  FREE_CHANGE_NOTICE_HOURS,
  freeUntil,
  LATE_CHANGE_CHARGES,
  LATE_FEES,
  type Charge,
} from "../../policy/moving-a-visit.ts";
import { spendableCredits } from "../money/credits.ts";
import { holdDiscount } from "../money/discount-code-holds.ts";
import { saidNoToVisits } from "../privacy/own-visit-messages.ts";
import { lateFeeOn, type Price } from "../money/price-book.ts";
import { paidInMoney } from "./booked-hold.ts";
import { holdFigures } from "./hold-figures.ts";
import { graceEndOf, graceEnds, ownAtCheckout, type HoldState } from "./hold-stages.ts";
import { heldMinutes, visitTimes } from "../visits/visit-times.ts";
import { loadSlotSchedule } from "./slot-times.ts";
import { paidNotBooked } from "./hold-stages.ts";
import { cityOfPincode } from "../cities/cities.ts";
import { bookedAsDraft, reminderHoursAt } from "./allotment-lock.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { addOnsKey, type AddOn } from "./add-ons.ts";

interface HoldRow {
  id: string;
  type: VisitType;
  one_visit: number;
  tier: string;
  minutes: number | null;
  /** The service's name as it is now; null only where no service is the hold's kind and tier. */
  service_name: string | null;
  date: string;
  window_label: BookingWindow;
  start_unit: number;
  /** The start booking by time chose (docs/decisions/0210-booking-by-start-time.md); null on a hold made before. */
  starts_at: string | null;
  amount: number;
  amount_ex_gst: number;
  gst_percent: number;
  /** The add-ons held with it, as a JSON array in the order offered: each its part of the minutes and amount. */
  add_ons: string;
  state: HoldState;
  expires_at: string;
  /** The grace it was made with; null for a hold made before holds kept one. */
  grace_seconds: number | null;
  confirmed_at: string | null;
  late_fee_ex_gst: number | null;
  late_fee_gst_percent: number | null;
  /** The notice it was sold under, and what its kind costs inside it; null for a hold made before holds kept them. */
  change_notice_hours: number | null;
  late_change_charge: Charge | null;
  technician_name: string;
  technician_initials: string;
  /** Once booked, whether its visit's technician is still a draft; null before. */
  visit_draft: number | null;
  /** 1 where ops chose the technician, who is then fixed, never a draft. */
  technician_chosen: number;
  /** For a move, whether the visit it moves is still a draft; null for a new visit. */
  moving_draft: number | null;
  appointment_id: string | null;
  moves_appointment_id: string | null;
  move_kind: "move" | "replace" | null;
  /** The advance its price is net of, GST included, and when it was paid; null for none. */
  advance_amount: number | null;
  advance_paid_at: string | null;
  use_credit: number;
  person_id: string;
  /** Where the visit is to be, whose own late fee comes before the book's. */
  pincode: string | null;
  paid: number;
}

/** A hold's add-ons, as a JSON array of each one's code, name, minutes and price, in the order ops added them. */
const HELD_ADD_ONS = `(SELECT json_group_array(json_object('code', x.add_on, 'name', x.name, 'minutes', x.minutes,
      'price', json_object('amount', x.amount, 'amount_ex_gst', x.amount_ex_gst, 'gst_percent', x.gst_percent)))
    FROM (SELECT y.add_on, o.name, y.minutes, y.amount, y.amount_ex_gst, y.gst_percent
          FROM slot_hold_add_ons y JOIN add_ons o ON o.code = y.add_on
          WHERE y.hold_id = h.id ORDER BY o.created_at, o.code) x)`;

const HOLD_QUERY = `SELECT h.id, h.type, h.tier, h.minutes, s.name AS service_name, h.date, h.window_label, h.start_unit, h.starts_at,
    h.amount, h.amount_ex_gst, h.gst_percent, ${HELD_ADD_ONS} AS add_ons, h.state, h.expires_at, h.grace_seconds, h.confirmed_at, h.late_fee_ex_gst,
    h.late_fee_gst_percent, h.change_notice_hours, h.late_change_charge, t.name AS technician_name, t.initials AS technician_initials, h.appointment_id,
    h.moves_appointment_id, h.move_kind, ad.amount AS advance_amount, ad.paid_at AS advance_paid_at, h.use_credit, h.person_id, h.pincode, h.one_visit, h.technician_chosen,
    (SELECT a.technician_draft FROM appointments a WHERE a.id = h.appointment_id) AS visit_draft,
    (SELECT m.technician_draft FROM appointments m WHERE m.id = h.moves_appointment_id) AS moving_draft,
    EXISTS (SELECT 1 FROM payments p WHERE p.razorpay_order_id = h.razorpay_order_id AND p.status = 'captured') AS paid
  FROM slot_holds h
  -- Once booked, whoever its visit is with now, which the evening's re-plan may have changed.
  JOIN technicians t ON t.id = COALESCE((SELECT a.technician_id FROM appointments a WHERE a.id = h.appointment_id),
                                        h.technician_id)
  LEFT JOIN services s ON s.kind = h.type AND s.tier = h.tier
  LEFT JOIN advance_links ad ON ad.id = h.advance_link_id
  WHERE h.id = ?1 AND h.person_id = ?2`;

/**
 * The late fee the hold was made under, where it was sold to charge one late; for a hold made before it kept one, the
 * price book's for its day.
 */
async function lateFeeOf(db: D1Database, row: HoldRow, charge: Charge): Promise<Price | null> {
  const item = LATE_FEES[row.type];
  if (item === undefined || charge !== "late_fee") return null;
  if (row.late_fee_ex_gst === null || row.late_fee_gst_percent === null) {
    return lateFeeOn(db, item, row.date, await cityOfPincode(db, row.pincode));
  }
  return {
    amount_ex_gst: row.late_fee_ex_gst,
    amount: withGst(row.late_fee_ex_gst, row.late_fee_gst_percent),
    gst_percent: row.late_fee_gst_percent,
  };
}

/** A hold not paid for and past its ten minutes: the client may no longer pay for it. */
const hasLapsed = (row: HoldRow, now: Date) =>
  row.state === "held" && row.confirmed_at === null && row.expires_at <= now.toISOString();

/**
 * Whether the client is told on WhatsApp once a hold is booked: always for a payment, whose receipt goes even after a no,
 * else unless they said no to WhatsApp about their visits.
 */
const isTold = async (db: D1Database, personId: string, hold: { amount: number; use_credit: number }) =>
  paidInMoney(hold) || !(await saidNoToVisits(db, personId));

/** A hold row as the app shows it. */
async function asTheAppShows(db: D1Database, row: HoldRow, now: Date) {
  const minutes = heldMinutes(row);
  const lateCharge = row.late_change_charge ?? LATE_CHANGE_CHARGES[row.type];
  const price = { amount_ex_gst: row.amount_ex_gst, amount: row.amount, gst_percent: row.gst_percent };
  const [schedule, lateFee, credit, discount, inputs, lockHours, city, told] = await Promise.all([
    loadSlotSchedule(db),
    lateFeeOf(db, row, lateCharge),
    creditOn(db, row, now),
    holdDiscount(db, { id: row.id, price }),
    readOpsInputs(db, now),
    reminderHoursAt(db, now),
    cityOfPincode(db, row.pincode),
    isTold(db, row.person_id, row),
  ]);
  const { start, end } =
    row.starts_at === null
      ? visitTimes(row.date, row.start_unit, minutes, schedule)
      : { start: new Date(row.starts_at), end: new Date(Date.parse(row.starts_at) + minutes * MINUTE_MS) };
  const hours = windowTimesOf(schedule.on(row.date))[row.window_label];
  const noticeHours = row.change_notice_hours ?? FREE_CHANGE_NOTICE_HOURS;
  // Named only once fixed, the evening before (./allotment-lock.ts): as its visit stands once booked; before, unless
  // ops chose who or it moves a visit already fixed (./move-in-place.ts).
  const draft =
    row.visit_draft === null
      ? row.technician_chosen === 0 && row.moving_draft !== 0 && bookedAsDraft(start, city, now, lockHours)
      : row.visit_draft === 1;
  const addOns = JSON.parse(row.add_ons) as AddOn[];
  const figures = await holdFigures(db, {
    ...{ type: row.type, tier: row.tier, date: row.date, city, personId: row.person_id },
    ...{ oneVisit: row.one_visit === 1, moveKind: row.move_kind, addOns },
    ...{ price, beforeCode: discount?.list_price ?? price },
    advance: row.advance_amount === null ? null : { amount: row.advance_amount, paidAt: row.advance_paid_at },
  });
  return {
    id: row.id,
    type: row.type,
    one_visit: row.one_visit === 1,
    service: { tier: row.tier, name: row.service_name ?? VISIT_TYPE_NAMES[row.type], minutes },
    date: row.date,
    window: row.window_label,
    hours,
    starts_at: start.toISOString(),
    ends_at: end.toISOString(),
    arrives_by: new Date(start.getTime() + inputs.bookingRules.arrival * MINUTE_MS).toISOString(),
    technician: draft ? null : { name: row.technician_name, initials: row.technician_initials },
    price,
    ...figures,
    late_fee: lateFee,
    free_until: freeUntil(start, noticeHours).toISOString(),
    change_notice_hours: noticeHours,
    late_change_charge: lateCharge,
    expires_at: row.expires_at,
    pay_by: graceEndOf(row).toISOString(),
    state: hasLapsed(row, now) ? ("expired" as const) : row.state,
    paid: row.paid === 1,
    told,
    under_way: row.state === "held" && row.confirmed_at !== null,
    visit_id: row.appointment_id,
    moves_visit_id: row.moves_appointment_id,
    move_kind: row.move_kind,
    credit,
    discount,
    add_ons: addOns,
  };
}

/**
 * The credit that pays for the hold, with the credits left once it is spent. Null when none does, including a hold not
 * yet confirmed whose credit another booking has taken since: booking it asks for payment.
 */
async function creditOn(db: D1Database, row: HoldRow, now: Date): Promise<{ remaining: number } | null> {
  if (row.use_credit !== 1) return null;
  const spendable = (await spendableCredits(db, row.person_id, now, row.id)).visits;
  if (row.state !== "held") return { remaining: spendable };
  if (row.confirmed_at === null && spendable === 0) return null;
  // Until the visit is booked, the credit it spends is still in the balance.
  return { remaining: Math.max(0, spendable - 1) };
}

/** One of the client's holds as the app shows it; null when there is no such hold of theirs. */
export async function clientHold(db: D1Database, holdId: string, personId: string, now: Date) {
  const row = await db.prepare(HOLD_QUERY).bind(holdId, personId).first<HoldRow>();
  return row === null ? null : asTheAppShows(db, row, now);
}

/**
 * The client's own hold already at Checkout for this service, day and window, with its countdown still running. Asked
 * for again, they are given it back, and its order, rather than a second technician's time. Null when there is none.
 */
export async function holdAtCheckout(
  db: D1Database,
  asked: {
    personId: string;
    type: VisitType;
    tier: string;
    date: string;
    window: BookingWindow;
    /** The start picked, where the app sends one: another start in the window is another time, not this hold's. */
    startsAt: Date | undefined;
    /** Where the visit is now: a hold made at another pincode is for somewhere else. */
    address: { readonly pincode: string } | null;
    /** The add-ons asked for with it: a hold with others, or none, is another visit. */
    addOns: readonly string[];
    now: Date;
  },
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT id FROM slot_holds
       WHERE ${ownAtCheckout("slot_holds", { person: "?1", type: "?2", tier: "?3", now: "?6" })}
         AND date = ?4 AND window_label = ?5 AND (?7 IS NULL OR starts_at = ?7) AND pincode IS ?8
         AND (SELECT group_concat(add_on) FROM (SELECT add_on FROM slot_hold_add_ons
              WHERE hold_id = slot_holds.id ORDER BY add_on)) IS ?9
       ORDER BY expires_at DESC LIMIT 1`,
    )
    .bind(
      asked.personId,
      asked.type,
      asked.tier,
      asked.date,
      asked.window,
      asked.now.toISOString(),
      asked.startsAt?.toISOString() ?? null,
      asked.address?.pincode ?? null,
      addOnsKey(asked.addOns) || null,
    )
    .first<{ id: string }>();
  return row?.id ?? null;
}

/**
 * Gives a client back their hold at Checkout, its countdown started again from `now`: the same order, and their own
 * time, so nothing else is held for longer. Its grace stays the one it was made with.
 */
export async function takeBackAtCheckout(
  db: D1Database,
  hold: { holdId: string; personId: string; now: Date; holdSeconds: number },
): Promise<void> {
  const expiresAt = new Date(hold.now.getTime() + hold.holdSeconds * 1000).toISOString();
  await db
    .prepare(
      `UPDATE slot_holds SET expires_at = ?3, updated_at = ?4
       WHERE id = ?1 AND person_id = ?2 AND state = 'held' AND confirmed_at IS NULL`,
    )
    .bind(hold.holdId, hold.personId, expiresAt, hold.now.toISOString())
    .run();
}

/**
 * Lets a client's hold go, with the time it held. Once paid for, or booked free, it is still to be booked, and only
 * a booking or a refund ends it. Once it has a Razorpay order, it keeps its time until its grace ends, since a payment
 * on that order may still land; the next hold anyone makes after that lets it go.
 */
export async function releaseHold(db: D1Database, hold: { holdId: string; personId: string; now: Date }) {
  const mine = `SELECT id FROM slot_holds WHERE id = ?1 AND person_id = ?2 AND state = 'held' AND confirmed_at IS NULL
    AND (razorpay_order_id IS NULL OR ${graceEnds("slot_holds")} <= ?3)`;
  const at = hold.now.toISOString();
  await db.batch([
    db.prepare(`DELETE FROM slot_claims WHERE hold_id IN (${mine})`).bind(hold.holdId, hold.personId, at),
    db
      .prepare(`UPDATE slot_holds SET state = 'released', updated_at = ?3 WHERE id IN (${mine})`)
      .bind(hold.holdId, hold.personId, at),
  ]);
}

/** A visit paid for and still to be booked, as Home shows it until it is. */
export interface BookingUnderWay {
  readonly holdId: string;
  readonly type: VisitType;
  readonly date: string;
  readonly window: BookingWindow;
  /** The window's hours that day. */
  readonly hours: WindowTimes;
  /** Paid for in money, rather than free or covered by a credit. */
  readonly paid: boolean;
  /** A consultation and fit in one visit. */
  readonly one_visit: boolean;
  /** Whether the client is told on WhatsApp once it is booked. */
  readonly told: boolean;
}

/**
 * The client's soonest visit paid for, or booked free, that is not booked yet. It is neither booked nor refunded, and
 * Home says so. A move is not one: the visit it moves is booked, and Home shows that. Null with none.
 */
export async function bookingUnderWay(db: D1Database, personId: string): Promise<BookingUnderWay | null> {
  const row = await db
    .prepare(
      `SELECT id, type, date, window_label, amount, use_credit, one_visit FROM slot_holds
       WHERE person_id = ?1 AND ${paidNotBooked("slot_holds")} AND moves_appointment_id IS NULL
       ORDER BY date, start_unit LIMIT 1`,
    )
    .bind(personId)
    .first<{
      id: string;
      type: VisitType;
      date: string;
      window_label: BookingWindow;
      amount: number;
      use_credit: number;
      one_visit: number;
    }>();
  if (row === null) return null;
  const [told, schedule] = await Promise.all([isTold(db, personId, row), loadSlotSchedule(db)]);
  return {
    holdId: row.id,
    type: row.type,
    date: row.date,
    window: row.window_label,
    hours: windowTimesOf(schedule.on(row.date))[row.window_label],
    paid: paidInMoney(row),
    one_visit: row.one_visit === 1,
    told,
  };
}

/** What Checkout names a hold's payment with, and prefills. */
interface CheckoutHold {
  readonly type: VisitType;
  /** The hold's service, by its name as it is now; null only where no service is the hold's kind and tier. */
  readonly service_name: string | null;
  /** The order it is to be paid on now; null once a code changed its price, until it is paid for again. */
  readonly razorpay_order_id: string | null;
  readonly date: string;
  readonly move_kind: "move" | "replace" | null;
  readonly name: string;
  readonly mobile_e164: string;
}

export function checkoutHold(db: D1Database, holdId: string): Promise<CheckoutHold | null> {
  return db
    .prepare(
      `SELECT h.type, s.name AS service_name, h.razorpay_order_id, h.date, h.move_kind, p.name, p.mobile_e164
       FROM slot_holds h JOIN people p ON p.id = h.person_id
       LEFT JOIN services s ON s.kind = h.type AND s.tier = h.tier
       WHERE h.id = ?1`,
    )
    .bind(holdId)
    .first<CheckoutHold>();
}
