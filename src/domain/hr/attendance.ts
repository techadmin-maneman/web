// Attendance reaches Frappe HR from the technicians' visits (docs/hr/frappe-hr-design.md, "Attendance"): each linked
// technician's day is a check-in at their first check-in at a door, where the phone stood, and a check-out when they
// closed their last visit. It is for information: pay follows leave, not attendance. Each log carries the console's
// name for it, so a second run over the same day logs nothing again.

import { addDays, indiaInstant } from "../../lib/india-time.ts";
import { HrRefused, type HrCheckin } from "../../providers/hr/index.ts";
import type { HrContext } from "./employees.ts";

/** The visits booked for the technician on the day: those its check-ins and closes are read from. */
const ON_THE_DAY = "a.technician_id = ?1 AND a.window_start >= ?2 AND a.window_start < ?3 AND a.deleted_at IS NULL";

const linked = (db: D1Database) =>
  db.prepare("SELECT id, hr_employee FROM technicians WHERE hr_employee IS NOT NULL ORDER BY hr_employee");

const firstCheckIn = (db: D1Database, technicianId: string, day: Day) =>
  db
    .prepare(
      `SELECT c.at, c.lat, c.lng FROM appointments a JOIN checkins c ON c.appointment_id = a.id
       WHERE ${ON_THE_DAY} ORDER BY c.at LIMIT 1`,
    )
    .bind(technicianId, day.from, day.to);

const lastClose = (db: D1Database, technicianId: string, day: Day) =>
  db
    .prepare(
      `SELECT MAX(e.occurred_at) AS at FROM appointments a
       JOIN job_events e ON e.appointment_id = a.id AND e.kind = 'outcome' AND e.superseded = 0
       WHERE ${ON_THE_DAY}`,
    )
    .bind(technicianId, day.from, day.to);

/** An India day as the instants it runs between. */
interface Day {
  readonly date: string;
  readonly from: string;
  readonly to: string;
}

/** The technician's check-in and check-out of the day, as Frappe takes them; none where they had no visit. */
async function logsOf(context: HrContext, technician: { id: string; employeeId: string }, day: Day) {
  const { db } = context;
  const marker = (logType: HrCheckin["logType"]) => `technician:${technician.id}:${day.date}:${logType}`;
  const arrived = await firstCheckIn(db, technician.id, day).first<{ at: string; lat: number; lng: number }>();
  const closed = await lastClose(db, technician.id, day).first<string | null>("at");
  const logs: HrCheckin[] = [];
  if (arrived !== null) {
    logs.push({
      employeeId: technician.employeeId,
      logType: "IN",
      at: arrived.at,
      latitude: arrived.lat,
      longitude: arrived.lng,
      marker: marker("IN"),
    });
  }
  if (closed !== null) {
    const out = { employeeId: technician.employeeId, logType: "OUT" as const, at: closed, marker: marker("OUT") };
    logs.push({ ...out, latitude: null, longitude: null });
  }
  return logs;
}

/**
 * Logs each linked technician's day in Frappe. One Frappe refuses does not keep the others from theirs, and staging's
 * guard passes over anyone not a Test employee. How many logs were made, and how many Frappe refused.
 */
export async function sendAttendance(context: HrContext, date: string): Promise<{ logged: number; refused: number }> {
  const day: Day = {
    date,
    from: indiaInstant(date, "00:00").toISOString(),
    to: indiaInstant(addDays(date, 1), "00:00").toISOString(),
  };
  const { results } = await linked(context.db).all<{ id: string; hr_employee: string }>();
  let logged = 0;
  let refused = 0;
  for (const { id, hr_employee: employeeId } of results) {
    try {
      for (const log of await logsOf(context, { id, employeeId }, day)) {
        if ((await context.hr.logCheckin(log)) === "logged") logged += 1;
      }
    } catch (error) {
      if (!(error instanceof HrRefused && error.reason === "not_test")) refused += 1;
    }
  }
  return { logged, refused };
}
