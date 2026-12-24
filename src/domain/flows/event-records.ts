// What says each thing that may start a flow has happened (docs/decisions/0436-flows-as-data.md): the record it left, each
// found by an index on when that was, so a look costs only what is new since.

import type { StartEvent } from "../../policy/flow-starts.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { MANUAL_MARK } from "../../policy/upi.ts";
import { cadenceRange } from "../booking/packages.ts";
import { GRANT_REMAINING } from "../money/credits.ts";
import { bookedSinceSql, SERVICE_FOLLOWS } from "../visits/next-visit.ts";
import { cameToEndFrom } from "./credits-ending.ts";
import { cameDueFrom } from "./next-service.ts";
import type { Pass } from "./pass.ts";

/** Where a record is, in SQL. */
interface Kept {
  readonly person: string;
  /** What it is about, as its table is named, and its ID: never one thing for two people, who would be one start. */
  readonly about: readonly [kind: string, id: string];
  /** When it was recorded, which nothing writes again. */
  readonly came: string;
  readonly from: string;
  readonly where?: string;
}

/** The records from instant ?5 on, up to now, ?6. */
const kept = ({ person, about: [kind, id], came, from, where = "1 = 1" }: Kept): string =>
  `SELECT ${person} AS person_id, '${kind}' AS subject_kind, ${id} AS subject_id, ${came} AS counted_from, ${came} AS came_at
   FROM ${from} WHERE ${came} >= ?5 AND ${where}`;

const aLead = (where: string): string =>
  kept({ person: "l.person_id", about: ["lead", "l.id"], came: "l.created_at", from: "leads l", where });

/** What a message alone records: its own row, since whom it is about, a person or a pincode, may be told again. */
const told = (...kinds: readonly string[]): string =>
  kept({
    person: "m.person_id",
    about: ["outbound_message", "m.id"],
    came: "m.created_at",
    from: "outbound_messages m",
    where: `m.kind IN (${kinds.map((kind) => `'${kind}'`).join(", ")}) AND m.flow_run_id IS NULL`,
  });

/** Something of a visit `a`, kept in the table `from` names. */
const ofVisit = (came: string, from: string, where?: string): string =>
  kept({
    person: "a.person_id",
    about: ["appointment", "a.id"],
    came,
    from,
    ...(where === undefined ? {} : { where: `${where} AND a.deleted_at IS NULL` }),
  });

/** The technician's word, but for one that reached us too late or was said just before, which no client is told of. */
const theWord = (preset: string): string =>
  ofVisit(
    "u.created_at",
    "technician_updates u JOIN appointments a ON a.id = u.appointment_id",
    `u.preset = '${preset}' AND NOT EXISTS (SELECT 1 FROM outbound_messages m
       WHERE m.subject_id = u.id AND m.subject_kind = 'technician_update' AND m.queued_at IS NULL)`,
  );

/** A visit closed as done. A demo with its fit is one or the other only once its close has said which. */
const done = (which: string): string =>
  ofVisit(
    "a.synced_at",
    "appointments a",
    `a.status = 'completed' AND ${which} AND a.one_visit IS NOT 'booked'
     AND COALESCE((SELECT v.outcome FROM visit_outcomes v WHERE v.appointment_id = a.id), 'done') = 'done'`,
  );

/** Each side of a client's referral: whoever referred, about the referral, and the friend, about their fit. */
const bothSides = (record: Pick<Kept, "came"> & { readonly where: string }): string[] => [
  kept({
    ...record,
    person: "c.person_id",
    about: ["referral", "r.id"],
    from: "referral_attributions r JOIN referral_codes c ON c.code = r.code",
  }),
  kept({
    ...record,
    person: "r.referred_person_id",
    about: ["appointment", "r.first_fit_appointment_id"],
    from: "referral_attributions r",
    where: `${record.where} AND r.first_fit_appointment_id IS NOT NULL`,
  }),
];

/** Paid for a booking, or for one held on a link whose payment has yet to be matched to it. */
const FOR_A_BOOKING = `EXISTS (SELECT 1 FROM slot_holds h WHERE h.razorpay_order_id = pay.razorpay_order_id
    OR (h.person_id = pay.person_id AND h.pay_by_link = 1 AND h.razorpay_order_id IS NULL AND h.state = 'held'
      AND h.amount = pay.amount))`;

/** Each start's records, for the look every minute makes. */
export const RECORDS: Readonly<Record<Exclude<StartEvent, DayEvent>, readonly string[]>> = {
  number_left: [aLead("l.source IN ('form', 'waitlist', 'phone', 'tryon')")],
  // Someone new alone: whoever we know already is made no lead by writing.
  messaged_us: [aLead("l.source = 'whatsapp'")],
  tryon_done: [told("tryon_result")],
  // By its pincode: a place by city alone is one staff gave them, some of them all at once.
  area_not_served: [
    kept({
      person: "w.person_id",
      about: ["waitlist_entry", "w.id"],
      came: "w.created_at",
      from: "waitlist_entries w",
      where: "w.pincode IS NOT NULL",
    }),
  ],
  area_opened: [told("launch_alert")],
  site_booking_answered: [told("consultation_exists", "book_in_app", "address_on_account", "address_not_served")],
  // One that takes the place of another is a visit moved.
  visit_booked: [
    ofVisit(
      "a.first_seen_at",
      "appointments a",
      "NOT EXISTS (SELECT 1 FROM slot_holds h WHERE h.appointment_id = a.id AND h.move_kind = 'replace')",
    ),
  ],
  visit_moved: [
    ofVisit(
      "c.created_at",
      `visit_changes c LEFT JOIN slot_holds h ON c.kind = 'replaced' AND h.id = c.hold_id
         JOIN appointments a ON a.id = COALESCE(h.appointment_id, c.appointment_id)`,
      "c.kind IN ('moved', 'replaced')",
    ),
    ofVisit(
      "d.created_at",
      "dispatch_moves d JOIN appointments a ON a.id = d.appointment_id",
      "d.now_start <> d.was_start AND d.write_state = 'written'",
    ),
  ],
  move_proposed: [ofVisit("o.created_at", "move_proposals o JOIN appointments a ON a.id = o.appointment_id", "1 = 1")],
  visit_cancelled: [
    ofVisit("c.created_at", "visit_changes c JOIN appointments a ON a.id = c.appointment_id", "c.kind = 'cancelled'"),
  ],
  booking_given_back: [told("booking_refunded")],
  technician_on_the_way: [theWord("on_the_way")],
  technician_at_gate: [theWord("at_gate")],
  technician_running_late: [theWord("running_late")],
  technician_arrived: [
    ofVisit("k.created_at", "checkins k JOIN appointments a ON a.id = k.appointment_id", "k.passed = 1"),
  ],
  client_not_home: [ofVisit("n.created_at", "no_show_cases n JOIN appointments a ON a.id = n.appointment_id", "1 = 1")],
  no_show_ruled: [
    ofVisit(
      "n.decided_at",
      "no_show_cases n JOIN appointments a ON a.id = n.appointment_id",
      "n.decision <> 'undecided'",
    ),
  ],
  dispute_ruled: [
    ofVisit(
      "q.ruled_at",
      "no_show_disputes q JOIN no_show_cases n ON n.id = q.case_id JOIN appointments a ON a.id = n.appointment_id",
      "q.ruling IS NOT NULL",
    ),
  ],
  demo_done: [done("a.type = 'consultation'")],
  fit_done: [done("a.type IN ('first_fit', 'replacement')")],
  service_done: [done("a.type = 'service'")],
  own_patch_service_done: [done(`a.type = 'service' AND a.tier = '${OWN_PATCH_TIER}'`)],
  payment_asked: [kept({ person: "l.person_id", about: ["pay_link", "l.id"], came: "l.made_at", from: "pay_links l" })],
  // The later of its two times: one typed in by hand is captured on a day gone by, and Razorpay's is made before we hear.
  payment_made: [
    kept({
      person: "pay.person_id",
      about: ["payment", "pay.id"],
      came: "MAX(pay.created_at, pay.captured_at)",
      from: "payments pay",
      where: `NOT ${FOR_A_BOOKING}`,
    }),
  ],
  nothing_to_pay: [ofVisit("a.nothing_owed_at", "appointments a", "1 = 1")],
  // Once Razorpay says it was made: one asked for may yet fail. A refund typed in by hand is dated the day the money left,
  // and its order when it was typed in.
  refund_made: [
    kept({
      person: "pay.person_id",
      about: ["refund", "b.id"],
      came: "b.processed_at",
      from: "refunds b JOIN payments pay ON pay.id = b.payment_id",
      where: `b.status = 'processed' AND b.razorpay_refund_id NOT LIKE '${MANUAL_MARK}%'`,
    }),
    kept({
      person: "k.person_id",
      about: ["refund", "b.id"],
      came: "k.refunded_at",
      from: "custom_orders k JOIN refunds b ON b.razorpay_refund_id = k.razorpay_refund_id",
      where: `k.razorpay_refund_id LIKE '${MANUAL_MARK}%'`,
    }),
  ],
  friend_fitted: [
    ...bothSides({ came: "r.granted_at", where: "r.grant_state IN ('granted', 'approved')" }),
    // A partner's friend, whose partner is no client.
    kept({
      person: "g.referred_person_id",
      about: ["appointment", "g.first_fit_appointment_id"],
      came: "g.granted_at",
      from: "channel_attributions g",
      where: "g.grant_state = 'granted' AND g.first_fit_appointment_id IS NOT NULL",
    }),
  ],
  referral_ruled: bothSides({ came: "r.reviewed_at", where: "1 = 1" }),
  // The first row that says so: a patch put right, or changed for another, adds one more.
  own_patch_marked: [
    kept({
      person: "w.person_id",
      about: ["current_patch", "w.id"],
      came: "w.recorded_at",
      from: "current_patches w",
      where: `w.kind <> 'none' AND NOT EXISTS (SELECT 1 FROM current_patches was
        WHERE was.person_id = w.person_id AND was.replaced_at = w.recorded_at AND was.kind <> 'none')`,
    }),
  ],
  // Once a client, however many pieces of the batch they wear.
  batch_recalled: [
    kept({
      person: "w.person_id",
      about: ["piece", "w.id"],
      came: "c.raised_at",
      from: "recalls c JOIN recall_pieces rp ON rp.recall_id = c.id JOIN pieces w ON w.id = rp.piece_id",
      where: `NOT EXISTS (SELECT 1 FROM recall_pieces o JOIN pieces other ON other.id = o.piece_id
        WHERE o.recall_id = c.id AND other.person_id = w.person_id AND o.piece_id < rp.piece_id)`,
    }),
  ],
};

/** What comes with a day, at the hour our reminders go: read once an hour, since finding it means working it out. */
export const DAY_EVENTS = ["service_due", "credits_ending"] as const satisfies readonly StartEvent[];
export type DayEvent = (typeof DAY_EVENTS)[number];

/** So many days from the instant `from` names, as the instants kept are written. */
const daysFrom = (from: string, days: number): string =>
  `strftime('%Y-%m-%dT%H:%M:%fZ', ${from}, '${days < 0 ? "" : "+"}${String(days)} days')`;

/** The days ahead ops set, and what they were, and until when, where ops changed them since a look's start. */
interface Ahead {
  readonly now: number;
  readonly was: { readonly days: number; readonly until: string } | null;
}

/** The days a setting holds under `key`, as they stand and as they stood at `from`, the start of a look. */
async function aheadOf({ db, valueOf }: Pass, setting: string, key: string, from: Date): Promise<Ahead> {
  const changed = await db
    .prepare(
      `SELECT at, detail ->> '$.from' ->> ?2 AS days FROM audit_log
       WHERE subject_kind = 'setting' AND subject_id = ?1 AND at >= ?3 AND action = 'setting.change' ORDER BY at LIMIT 1`,
    )
    .bind(setting, key, from.toISOString())
    .first<{ at: string; days: unknown }>();
  const was = typeof changed?.days === "number" ? { days: changed.days, until: changed.at } : null;
  return { now: valueOf({ setting, key }) ?? 0, was };
}

/**
 * When someone came by a day so many days ahead, `came` in SQL. More days ahead bring that day before the change itself:
 * whoever had not come by the days as they were comes as ops change them, or no flow would ever take them.
 */
const cameBy = ({ now, was }: Ahead, came: (days: number) => string): string =>
  was === null ? came(now) : `MAX(${came(now)}, MIN(${came(was.days)}, '${was.until}'))`;

export const DAY_RECORDS: Readonly<Record<DayEvent, (pass: Pass, from: Date) => Promise<string>>> = {
  // Only visits whose service can have come due since, by the shortest and the longest any client's is.
  service_due: async (pass, from) => {
    const { least, most } = await cadenceRange(pass.db);
    const ahead = await aheadOf(pass, "booking_days", "reminder_before_due", from);
    const fewest = Math.min(ahead.now, ahead.was?.days ?? ahead.now);
    const came = cameBy(ahead, (days) => cameDueFrom(days, nationalHour(pass)));
    return `SELECT * FROM (SELECT a.person_id, 'appointment' AS subject_kind, a.id AS subject_id,
        a.window_start AS counted_from, ${came} AS came_at
      FROM appointments a JOIN people p ON p.id = a.person_id
      WHERE ${SERVICE_FOLLOWS} AND a.window_start >= ${daysFrom("?5", fewest - most - 1)}
        AND a.window_start < ${daysFrom("?6", ahead.now - least + 1)} AND NOT ${bookedSinceSql("?6")})
      WHERE came_at >= ?5`;
  },
  // Those that end on one day are one start, named by the first of them whether or not it is spent, or by whichever the
  // flow knows them by: one given since, or merged in, may come before it.
  credits_ending: async (pass, from) => {
    const ahead = await aheadOf(pass, "credit_reminder_days", "first", from);
    const came = cameBy(ahead, (days) => cameToEndFrom(days, nationalHour(pass)));
    return `SELECT g.person_id, 'credit_ledger' AS subject_kind,
        (SELECT COALESCE(MIN(had.subject_id), MIN(also.id)) FROM credit_ledger also
          LEFT JOIN flow_runs had ON had.flow_id = ?1 AND had.subject_id = also.id
          WHERE also.person_id = g.person_id AND also.kind = 'grant' AND also.expires_at = g.expires_at) AS subject_id,
        g.expires_at AS counted_from, ${came} AS came_at
      FROM credit_ledger g
      WHERE g.kind = 'grant' AND g.expires_at > ?6 AND g.expires_at < ${daysFrom("?6", ahead.now + 1)} AND ${GRANT_REMAINING} > 0
      GROUP BY g.person_id, g.expires_at HAVING came_at >= ?5`;
  },
};

const nationalHour = ({ hours }: Pass): number => (typeof hours === "number" ? hours : hours.national);
