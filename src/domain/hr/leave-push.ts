// Leave recorded in the console reaches Frappe HR (docs/hr/frappe-hr-design.md, "Leave"): as approved, submitted
// applications of its kind; part of a day as half a day once it covers ops' share of that day's working hours, and not
// at all for less; the days past what is left of its kind as unpaid leave; and cancelled once the console takes it
// back. Only the days no other approved leave in Frappe covers are sent, since Frappe holds one leave a day; when that
// other leave is cancelled, the leave beside it goes again. Each application carries the console's leave and its first
// day, so a try that stopped part way is finished by the next, not repeated; each is linked to the leave
// (hr_leave_links).

import { dayMonth, rangeEnds } from "@maneman/web-kit/dates";
import { addDays, indiaDate, monthOf, weekdayOf } from "../../lib/india-time.ts";
import { hoursOfCity, type WorkingHours } from "../../policy/start-times.ts";
import { HrRefused, leaveTypeOf, type HrLeave, type NewHrLeave } from "../../providers/hr/index.ts";
import type { HrContext } from "./employees.ts";
import { closeTasks, taskOnce } from "./tasks.ts";
import { failureReason } from "../../log.ts";

export interface PushContext extends HrContext {
  /** The working day of a technician with no week of their own (ops' setting). */
  readonly hours: WorkingHours;
  /** Part of a day of this many minutes of its working hours, or more, is half a day's leave (ops' setting). */
  readonly halfDayMinutes: number;
}

export type LeaveKind = "technician" | "care";
export type PushOutcome = "sent" | "not_sent" | "error";

/** India's first day of last month: leave that ended before it is past payroll's reach. */
export const firstOfLastMonth = (now: Date): string => `${monthOf(addDays(`${monthOf(indiaDate(now))}-01`, -1))}-01`;

const HOUR_MS = 60 * 60 * 1000;

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Leave over whole days, half a day, or too little of the day to count. */
export function halfDayOf(
  period: { readonly from_time: string | null; readonly to_time: string | null },
  day: { readonly starts: string; readonly ends: string },
  halfDayMinutes: number,
): "whole" | "half" | "none" {
  if (period.from_time === null || period.to_time === null) return "whole";
  const covered =
    Math.min(minutesOf(period.to_time), minutesOf(day.ends)) -
    Math.max(minutesOf(period.from_time), minutesOf(day.starts));
  return covered >= halfDayMinutes ? "half" : "none";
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
    // A taking back is still sent: Frappe would otherwise keep leave the console no longer has.
    pastReach: (db: D1Database, oldest: string, at: string) =>
      db
        .prepare(
          `UPDATE technician_leave SET hr_synced_at = ?2
           WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND to_date < ?1 AND cancelled_at IS NULL`,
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
    requeue: (db: D1Database, over: Overlap) =>
      db
        .prepare(
          `UPDATE technician_leave SET hr_queued_at = ?5, hr_synced_at = NULL, hr_error = NULL
           WHERE technician_id = ?1 AND id != ?2 AND cancelled_at IS NULL AND hr_queued_at IS NOT NULL
             AND hr_synced_at IS NOT NULL AND from_date <= ?4 AND to_date >= ?3`,
        )
        .bind(over.who, over.except, over.from, over.to, over.at),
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
    requeue: (db: D1Database, over: Overlap) =>
      db
        .prepare(
          `UPDATE care_leave SET hr_queued_at = ?5, hr_synced_at = NULL, hr_error = NULL
           WHERE email = ?1 AND id != ?2 AND hr_queued_at IS NOT NULL AND hr_synced_at IS NOT NULL
             AND from_date <= ?4 AND to_date >= ?3`,
        )
        .bind(over.who, over.except, over.from, over.to, over.at),
  },
} as const;

/** Whose leave, the one leave left out, and the days whose leave goes again. */
interface Overlap {
  /** The technician's ID, or the Care member's e-mail. */
  readonly who: string;
  readonly except: string;
  readonly from: string;
  readonly to: string;
  readonly at: string;
}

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
  made: { application: string; part: "typed" | "unpaid"; fromFrappe: boolean; now: Date },
) =>
  db
    .prepare(
      `INSERT OR IGNORE INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
    .bind(made.application, kind, id, made.part, made.fromFrappe ? 1 : 0, made.now.toISOString())
    .run();

/**
 * The person's other leave over those days, sent while this leave's applications covered them: it goes again, as
 * those days may now be its to send.
 */
export async function requeueOverlapping(
  context: Pick<PushContext, "db" | "now">,
  kind: LeaveKind,
  over: Omit<Overlap, "at">,
): Promise<void> {
  await STATEMENTS[kind].requeue(context.db, { ...over, at: context.now.toISOString() }).run();
}

/** The words a task about this leave waiting opens with, whatever Frappe last said. */
function waitingWords(leave: Waiting): string {
  const [from, to] = rangeEnds(leave.from_date, leave.to_date, Number(leave.from_date.slice(0, 4)));
  return `${leave.who}'s leave ${from === to ? `on ${to}` : `from ${from} to ${to}`} hasn't reached Frappe`;
}

/** Marks the leave sent, clears what Frappe last said, and closes the task about it waiting. */
async function settled(context: Pick<PushContext, "db" | "now">, kind: LeaveKind, id: string, leave: Waiting) {
  const { db, now } = context;
  await STATEMENTS[kind].sent(db, id, now.toISOString()).run();
  await closeTasks(db, now, waitingWords(leave));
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

/** The runs of days from `from` to `to` that none of `held` covers, in order. */
function uncovered(from: string, to: string, held: readonly HrLeave[]): { from: string; to: string }[] {
  const runs: { from: string; to: string }[] = [];
  let start: string | null = null;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const covered = held.some((application) => application.from <= day && day <= application.to);
    if (!covered && start === null) start = day;
    if (covered && start !== null) {
      runs.push({ from: start, to: addDays(day, -1) });
      start = null;
    }
  }
  if (start !== null) runs.push({ from: start, to });
  return runs;
}

/**
 * The run of days as Frappe takes it, as far as the allocation its first day falls in runs: of its kind while a
 * balance covers it, the days after as unpaid. Refused where nothing of its kind is allocated for that day, which is
 * not a balance spent: it waits until there is.
 */
async function partsUpTo(context: PushContext, leave: NewHrLeave): Promise<{ to: string; parts: NewHrLeave[] }> {
  const { hr } = context;
  const allowance = await hr.available(leave.employeeId, leave.type, leave.from, leave.to);
  if (allowance === null) {
    throw new HrRefused("validation", `no ${leave.type} leave is allocated in Frappe for ${dayMonth(leave.from)}`);
  }
  const piece = { ...leave, to: allowance.until < leave.to ? allowance.until : leave.to };
  const days = await hr.leaveDays(piece);
  if (days <= 0) return { to: piece.to, parts: [] };
  if (allowance.days >= days) return { to: piece.to, parts: [piece] };
  const covered = Math.floor(allowance.days);
  if (covered <= 0 || piece.halfDayOn !== null) return { to: piece.to, parts: [{ ...piece, type: "unpaid" }] };
  let end = piece.from;
  while ((await hr.leaveDays({ ...piece, to: end })) < covered && end < piece.to) end = addDays(end, 1);
  const rest = { ...piece, type: "unpaid" as const, from: addDays(end, 1) };
  const restDays = rest.from > piece.to ? 0 : await hr.leaveDays(rest);
  return { to: piece.to, parts: [{ ...piece, to: end }, ...(restDays > 0 ? [rest] : [])] };
}

/** Sends the days of the leave Frappe does not yet hold; "not_sent" where there is nothing to send. */
async function send(
  context: PushContext,
  target: { readonly kind: LeaveKind; readonly id: string; readonly linked: readonly string[] },
  leave: Waiting,
  employeeId: string,
): Promise<PushOutcome> {
  const { db, hr, now } = context;
  const { kind, id } = target;
  const day =
    leave.technician_id === null
      ? "whole"
      : halfDayOf(leave, await dayOf(context, leave.technician_id, leave.from_date), context.halfDayMinutes);
  if (day === "none") return "not_sent";
  const wanted: NewHrLeave = {
    employeeId,
    type: leaveTypeOf(leave.leave_type) ?? "casual",
    from: leave.from_date,
    to: leave.to_date,
    halfDayOn: day === "half" ? leave.from_date : null,
  };
  const marker = `${kind}:${id}:`;
  const partOf = (type: NewHrLeave["type"]) => (type === "unpaid" && wanted.type !== "unpaid" ? "unpaid" : "typed");
  const held = await hr.leaveOn(employeeId, wanted.from, wanted.to);
  for (const application of held) {
    // An earlier try's, linked where it stopped before it could be; or leave entered in Frappe for these very days,
    // which is this leave, so it is never recorded twice.
    const mine = application.marker?.startsWith(marker) === true;
    const same = application.from === wanted.from && application.to === wanted.to;
    if (mine || (same && !target.linked.includes(application.id))) {
      await link(db, kind, id, {
        application: application.id,
        part: partOf(application.type ?? wanted.type),
        fromFrappe: !mine,
        now,
      });
    }
  }
  if ((await hr.leaveDays(wanted)) <= 0) return "not_sent";
  let made = 0;
  for (const run of uncovered(wanted.from, wanted.to, held)) {
    for (let from = run.from; from <= run.to;) {
      const piece = await partsUpTo(context, { ...wanted, from, to: run.to });
      for (const part of piece.parts) {
        const application = await hr.submitLeave({ ...part, marker: `${marker}${part.from}` });
        await link(db, kind, id, { application, part: partOf(part.type), fromFrappe: false, now });
        made += 1;
      }
      from = addDays(piece.to, 1);
    }
  }
  return made > 0 || held.length > 0 ? "sent" : "not_sent";
}

/** Cancels the leave's applications, and sends again the person's other leave they covered. */
async function takeBack(context: PushContext, kind: LeaveKind, id: string, leave: Waiting | null) {
  const { db, hr } = context;
  const applications = await linksOf(db, kind, id);
  for (const application of applications) {
    const was = await hr.cancelLeave(application);
    if (was === null) continue;
    const who =
      kind === "technician"
        ? (leave?.technician_id ?? null)
        : ((await hr.employee(was.employeeId))?.email?.toLowerCase() ?? null);
    if (who !== null) await requeueOverlapping(context, kind, { who, except: id, from: was.from, to: was.to });
  }
  return applications.length;
}

/** Sends the leave, or its taking back, to Frappe; it is marked sent, or keeps Frappe's reason for the next pass. */
export async function pushLeave(context: PushContext, kind: LeaveKind, leaveId: string): Promise<PushOutcome> {
  const { db, hr } = context;
  const leave = await readLeave(db, kind, leaveId);
  try {
    if (leave === null || leave.cancelled === 1) {
      const cancelled = await takeBack(context, kind, leaveId, leave);
      if (leave === null) {
        await db
          .prepare("DELETE FROM hr_leave_links WHERE leave_kind = ?1 AND leave_id = ?2")
          .bind(kind, leaveId)
          .run();
      } else await settled(context, kind, leaveId, leave);
      return cancelled > 0 ? "sent" : "not_sent";
    }
    const linked = await linksOf(db, kind, leaveId);
    const employeeId = kind === "technician" ? leave.key : ((await hr.employeeByEmail(leave.key ?? ""))?.id ?? null);
    const outcome =
      employeeId === null ? "not_sent" : await send(context, { kind, id: leaveId, linked }, leave, employeeId);
    await settled(context, kind, leaveId, leave);
    return outcome;
  } catch (error) {
    // Staging's guard: a real employee's leave is not staging's to send.
    if (error instanceof HrRefused && error.reason === "not_test") {
      if (leave !== null) await settled(context, kind, leaveId, leave);
      return "not_sent";
    }
    // Scrubbed and cut short: Frappe's words may repeat an e-mail or a number, and they are kept and shown on Tasks.
    if (leave !== null) await STATEMENTS[kind].refused(db, leaveId, failureReason(error, 200)).run();
    return "error";
  }
}

/** Leave waiting a day without reaching Frappe: one task each, naming why, however often the reason changes. */
async function tellOfStale(context: PushContext, kind: LeaveKind): Promise<void> {
  const { db, now } = context;
  const before = new Date(now.getTime() - 24 * HOUR_MS).toISOString();
  const { results } = await STATEMENTS[kind].stale(db, before).all<{ id: string }>();
  for (const { id } of results) {
    const leave = await readLeave(db, kind, id);
    if (leave === null) continue;
    const about = waitingWords(leave);
    await taskOnce(db, now, { what: `${about}: ${leave.hr_error ?? "it is still waiting"}`, city: leave.city, about });
  }
}

/**
 * Sends Care leave deleted since it was sent, then the leave waiting to reach Frappe. Leave Frappe refused waits for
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
         EXISTS (SELECT 1 FROM hr_leave_links WHERE cancel_queued_at IS NOT NULL) AS deleted`,
    )
    .first<{ technician: number; care: number; deleted: number }>();
  let sent = 0;
  if (waits?.deleted === 1) {
    const { results } = await db
      .prepare("SELECT DISTINCT leave_kind, leave_id FROM hr_leave_links WHERE cancel_queued_at IS NOT NULL")
      .all<{ leave_kind: LeaveKind; leave_id: string }>();
    for (const { leave_kind: kind, leave_id: id } of results) {
      if ((await pushLeave(context, kind, id)) === "sent") sent += 1;
    }
  }
  const oldest = firstOfLastMonth(now);
  for (const kind of ["technician", "care"] as const) {
    if (waits?.[kind] !== 1) continue;
    await STATEMENTS[kind].pastReach(db, oldest, now.toISOString()).run();
    const waiting = STATEMENTS[kind].waiting(db, options.errored === true ? 1 : 0);
    const { results } = await waiting.all<{ id: string }>();
    for (const { id } of results) if ((await pushLeave(context, kind, id)) === "sent") sent += 1;
    await tellOfStale(context, kind);
  }
  return sent;
}
