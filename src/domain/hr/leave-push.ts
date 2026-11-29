// Leave recorded in the console reaches Frappe HR (docs/hr/frappe-hr-design.md, "Leave"): as an approved, submitted
// application of its kind; part of a day as half a day once it covers 4 hours of that day's working hours, and not at
// all for less; the days past what is left of its kind as unpaid leave; and cancelled once the console takes it back.
// Each application is linked to the leave (hr_leave_links), so a second push submits nothing. Leave Frappe already
// holds for the same days is linked, not sent again.

import { rangeEnds } from "@maneman/web-kit/dates";
import { addDays, indiaDate, monthOf, weekdayOf } from "../../lib/india-time.ts";
import { hoursOfCity, type WorkingHours } from "../../policy/start-times.ts";
import { HrRefused, leaveTypeOf, type NewHrLeave } from "../../providers/hr/index.ts";
import type { HrContext } from "./employees.ts";
import { taskOnce } from "./tasks.ts";

export interface PushContext extends HrContext {
  /** The working day of a technician with no week of their own (ops' setting). */
  readonly hours: WorkingHours;
}

export type LeaveKind = "technician" | "care";
export type PushOutcome = "sent" | "not_sent" | "error";

/** India's first day of last month: leave that ended before it is past payroll's reach. */
export const firstOfLastMonth = (now: Date): string => `${monthOf(addDays(`${monthOf(indiaDate(now))}-01`, -1))}-01`;

/** Part of a day of this much of its working hours, or more, is half a day's leave in Frappe. */
const HALF_DAY_MINUTES = 240;

const HOUR_MS = 60 * 60 * 1000;

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Leave over whole days, half a day, or too little of the day to count. */
export function halfDayOf(
  period: { readonly from_time: string | null; readonly to_time: string | null },
  day: { readonly starts: string; readonly ends: string },
): "whole" | "half" | "none" {
  if (period.from_time === null || period.to_time === null) return "whole";
  const covered =
    Math.min(minutesOf(period.to_time), minutesOf(day.ends)) -
    Math.max(minutesOf(period.from_time), minutesOf(day.starts));
  return covered >= HALF_DAY_MINUTES ? "half" : "none";
}

interface Waiting {
  readonly from_date: string;
  readonly to_date: string;
  readonly from_time: string | null;
  readonly to_time: string | null;
  readonly leave_type: string | null;
  readonly cancelled: number;
  readonly hr_queued_at: string | null;
  readonly hr_error: string | null;
  /** Their name, for a task. */
  readonly who: string;
  /** The technician's Frappe employee, or the Care member's e-mail. */
  readonly key: string | null;
  readonly technician_id: string | null;
  readonly city: string | null;
}

/**
 * Each kind's statements, written out for its own table so each can be planned from the source. The waiting rows are
 * read through each table's partial index of leave not yet sent; the pass sends 20 of each kind a run at most.
 */
const STATEMENTS = {
  technician: {
    read: (db: D1Database, id: string) =>
      db
        .prepare(
          `SELECT l.from_date, l.to_date, l.from_time, l.to_time, l.leave_type, l.cancelled_at IS NOT NULL AS cancelled,
             l.hr_queued_at, l.hr_error, t.name AS who, t.hr_employee AS key, t.id AS technician_id, t.city
           FROM technician_leave l JOIN technicians t ON t.id = l.technician_id WHERE l.id = ?1`,
        )
        .bind(id),
    sent: (db: D1Database, id: string, at: string) =>
      db.prepare("UPDATE technician_leave SET hr_synced_at = ?2, hr_error = NULL WHERE id = ?1").bind(id, at),
    refused: (db: D1Database, id: string, error: string) =>
      db.prepare("UPDATE technician_leave SET hr_error = ?2 WHERE id = ?1").bind(id, error),
    pastReach: (db: D1Database, oldest: string, at: string) =>
      db
        .prepare(
          `UPDATE technician_leave SET hr_synced_at = ?2
           WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND to_date < ?1`,
        )
        .bind(oldest, at),
    waiting: (db: D1Database, errored: number) =>
      db
        .prepare(
          `SELECT id FROM technician_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL
             AND (hr_error IS NULL OR ?1 = 1) ORDER BY hr_queued_at LIMIT 20`,
        )
        .bind(errored),
    stale: (db: D1Database, before: string) =>
      db
        .prepare(
          `SELECT id FROM technician_leave
           WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND hr_queued_at < ?1`,
        )
        .bind(before),
  },
  care: {
    read: (db: D1Database, id: string) =>
      db
        .prepare(
          `SELECT l.from_date, l.to_date, NULL AS from_time, NULL AS to_time, l.leave_type, 0 AS cancelled,
             l.hr_queued_at, l.hr_error, COALESCE(n.name, l.email) AS who, l.email AS key, NULL AS technician_id,
             NULL AS city
           FROM care_leave l LEFT JOIN care_names n ON n.email = l.email WHERE l.id = ?1`,
        )
        .bind(id),
    sent: (db: D1Database, id: string, at: string) =>
      db.prepare("UPDATE care_leave SET hr_synced_at = ?2, hr_error = NULL WHERE id = ?1").bind(id, at),
    refused: (db: D1Database, id: string, error: string) =>
      db.prepare("UPDATE care_leave SET hr_error = ?2 WHERE id = ?1").bind(id, error),
    pastReach: (db: D1Database, oldest: string, at: string) =>
      db
        .prepare(
          `UPDATE care_leave SET hr_synced_at = ?2
           WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND to_date < ?1`,
        )
        .bind(oldest, at),
    waiting: (db: D1Database, errored: number) =>
      db
        .prepare(
          `SELECT id FROM care_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL
             AND (hr_error IS NULL OR ?1 = 1) ORDER BY hr_queued_at LIMIT 20`,
        )
        .bind(errored),
    stale: (db: D1Database, before: string) =>
      db
        .prepare(
          `SELECT id FROM care_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND hr_queued_at < ?1`,
        )
        .bind(before),
  },
} as const;

const readLeave = (db: D1Database, kind: LeaveKind, id: string) => STATEMENTS[kind].read(db, id).first<Waiting>();

const linksOf = async (db: D1Database, kind: LeaveKind, id: string) =>
  (
    await db
      .prepare("SELECT application FROM hr_leave_links WHERE leave_kind = ?1 AND leave_id = ?2")
      .bind(kind, id)
      .all<{ application: string }>()
  ).results.map((row) => row.application);

const link = (
  db: D1Database,
  kind: LeaveKind,
  id: string,
  made: { application: string; part: string; fromFrappe: boolean; now: Date },
) =>
  db
    .prepare(
      `INSERT OR IGNORE INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
    .bind(made.application, kind, id, made.part, made.fromFrappe ? 1 : 0, made.now.toISOString())
    .run();

/** Marks the leave sent, and clears what Frappe last said; or keeps what Frappe said, for the next pass and the task. */
async function mark(
  context: Pick<PushContext, "db" | "now">,
  kind: LeaveKind,
  id: string,
  error: string | null,
): Promise<void> {
  const { db, now } = context;
  const statement =
    error === null ? STATEMENTS[kind].sent(db, id, now.toISOString()) : STATEMENTS[kind].refused(db, id, error);
  await statement.run();
}

/** A technician's working day on a date: their own week's, none on a day it leaves out, or their city's. */
async function dayOf(context: PushContext, technicianId: string, date: string) {
  const { results } = await context.db
    .prepare("SELECT weekday, starts, ends FROM technician_hours WHERE technician_id = ?1")
    .bind(technicianId)
    .all<{ weekday: number; starts: string; ends: string }>();
  if (results.length === 0) return hoursOfCity(context.hours);
  return results.find((day) => day.weekday === weekdayOf(date)) ?? { starts: "00:00", ends: "00:00" };
}

/** The leave as Frappe takes it: of its kind while a balance covers it, the days after as unpaid. */
async function partsOf(
  context: PushContext,
  leave: NewHrLeave,
  days: number,
): Promise<(NewHrLeave & { part: string })[]> {
  const { hr } = context;
  const available = await hr.available(leave.employeeId, leave.type, leave.from, leave.to);
  if (available >= days) return [{ ...leave, part: "typed" }];
  const covered = Math.floor(available);
  if (covered <= 0 || leave.halfDayOn !== null) return [{ ...leave, type: "unpaid", part: "unpaid" }];
  let end = leave.from;
  while ((await hr.leaveDays({ ...leave, to: end })) < covered && end < leave.to) end = addDays(end, 1);
  const rest = { ...leave, type: "unpaid" as const, from: addDays(end, 1) };
  const restDays = rest.from > leave.to ? 0 : await hr.leaveDays(rest);
  return [{ ...leave, to: end, part: "typed" }, ...(restDays > 0 ? [{ ...rest, part: "unpaid" }] : [])];
}

/** Sends leave Frappe does not yet hold; "not_sent" where there is nothing to send. */
async function send(
  context: PushContext,
  target: { readonly kind: LeaveKind; readonly id: string },
  leave: Waiting,
  employeeId: string,
): Promise<PushOutcome> {
  const { db, hr, now } = context;
  const { kind, id } = target;
  const day =
    leave.technician_id === null
      ? "whole"
      : halfDayOf(leave, await dayOf(context, leave.technician_id, leave.from_date));
  if (day === "none") return "not_sent";
  const wanted: NewHrLeave = {
    employeeId,
    type: leaveTypeOf(leave.leave_type) ?? "casual",
    from: leave.from_date,
    to: leave.to_date,
    halfDayOn: day === "half" ? leave.from_date : null,
  };
  const held = await hr.leaveOn(employeeId, wanted.from, wanted.to);
  const same = held.find((application) => application.from === wanted.from && application.to === wanted.to);
  if (same !== undefined) {
    await link(db, kind, id, { application: same.id, part: "typed", fromFrappe: true, now });
    return "sent";
  }
  if (held.length > 0) throw new HrRefused("validation", "Frappe holds other leave on some of these days");
  const days = await hr.leaveDays(wanted);
  if (days <= 0) return "not_sent";
  const made: string[] = [];
  try {
    for (const { part, ...application } of await partsOf(context, wanted, days)) {
      const name = await hr.submitLeave(application);
      made.push(name);
      await link(db, kind, id, { application: name, part, fromFrappe: false, now });
    }
  } catch (error) {
    // All of it or none: what went is taken back, so the next push sends the whole leave again.
    for (const name of made) await hr.cancelLeave(name).catch(() => undefined);
    await db
      .prepare(`DELETE FROM hr_leave_links WHERE application IN (SELECT value FROM json_each(?1))`)
      .bind(JSON.stringify(made))
      .run();
    throw error;
  }
  return "sent";
}

/** Sends the leave, or its taking back, to Frappe; it is marked sent, or keeps Frappe's reason for the next pass. */
export async function pushLeave(context: PushContext, kind: LeaveKind, leaveId: string): Promise<PushOutcome> {
  const { db, hr } = context;
  const leave = await readLeave(db, kind, leaveId);
  const applications = await linksOf(db, kind, leaveId);
  try {
    if (leave === null || leave.cancelled === 1) {
      for (const application of applications) await hr.cancelLeave(application);
      if (leave === null) {
        await db
          .prepare("DELETE FROM hr_leave_links WHERE leave_kind = ?1 AND leave_id = ?2")
          .bind(kind, leaveId)
          .run();
      } else await mark(context, kind, leaveId, null);
      return applications.length > 0 ? "sent" : "not_sent";
    }
    if (applications.length > 0) {
      await mark(context, kind, leaveId, null);
      return "sent";
    }
    const employeeId = kind === "technician" ? leave.key : ((await hr.employeeByEmail(leave.key ?? ""))?.id ?? null);
    const outcome = employeeId === null ? "not_sent" : await send(context, { kind, id: leaveId }, leave, employeeId);
    await mark(context, kind, leaveId, null);
    return outcome;
  } catch (error) {
    // Staging's guard: a real employee's leave is not staging's to send.
    if (error instanceof HrRefused && error.reason === "not_test") {
      if (leave !== null) await mark(context, kind, leaveId, null);
      return "not_sent";
    }
    if (leave !== null) await mark(context, kind, leaveId, error instanceof Error ? error.message : String(error));
    return "error";
  }
}

/** Leave waiting a day without reaching Frappe, one task each, naming why. */
async function tellOfStale(context: PushContext, kind: LeaveKind): Promise<void> {
  const { db, now } = context;
  const before = new Date(now.getTime() - 24 * HOUR_MS).toISOString();
  const { results } = await STATEMENTS[kind].stale(db, before).all<{ id: string }>();
  for (const { id } of results) {
    const leave = await readLeave(db, kind, id);
    if (leave === null) continue;
    const [from, to] = rangeEnds(leave.from_date, leave.to_date, Number(leave.from_date.slice(0, 4)));
    const days = from === to ? `on ${to}` : `from ${from} to ${to}`;
    const why = leave.hr_error ?? "it is still waiting";
    await taskOnce(db, now, `${leave.who}'s leave ${days} hasn't reached Frappe: ${why}`, leave.city);
  }
}

/**
 * Sends the leave waiting to reach Frappe, and Care leave deleted since it was sent. Leave Frappe refused waits for
 * the hourly pass (`errored`), so a refusal is not asked again every five minutes. Leave that ended before last month
 * began is past payroll's reach and is marked without being sent. How many were sent.
 */
export async function pushPending(context: PushContext, options: { errored?: boolean } = {}): Promise<number> {
  const { db, now } = context;
  // One look first: a run with nothing waiting, as most are, reads no more than this.
  const waits = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM technician_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL) AS technician,
         EXISTS (SELECT 1 FROM care_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL) AS care,
         EXISTS (SELECT 1 FROM hr_leave_links WHERE leave_kind = 'care' AND leave_id NOT IN (SELECT id FROM care_leave))
           AS deleted`,
    )
    .first<{ technician: number; care: number; deleted: number }>();
  const oldest = firstOfLastMonth(now);
  let sent = 0;
  for (const kind of ["technician", "care"] as const) {
    if (waits?.[kind] !== 1) continue;
    await STATEMENTS[kind].pastReach(db, oldest, now.toISOString()).run();
    const waiting = STATEMENTS[kind].waiting(db, options.errored === true ? 1 : 0);
    const { results } = await waiting.all<{ id: string }>();
    for (const { id } of results) if ((await pushLeave(context, kind, id)) === "sent") sent += 1;
    await tellOfStale(context, kind);
  }
  if (waits?.deleted !== 1) return sent;
  const { results: deleted } = await db
    .prepare(
      `SELECT DISTINCT leave_id FROM hr_leave_links WHERE leave_kind = 'care'
         AND leave_id NOT IN (SELECT id FROM care_leave)`,
    )
    .all<{ leave_id: string }>();
  for (const { leave_id: id } of deleted) if ((await pushLeave(context, "care", id)) === "sent") sent += 1;
  return sent;
}
