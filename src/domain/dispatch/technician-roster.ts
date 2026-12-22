// Ops add a technician, change their name, number, zone or city, and switch them off or back on
// (src/routes/ops/technicians.ts).
//
// A technician added here gets an ID of our own, written as their FSM ID too (docs/schema.md). Two active technicians
// never share a number: the number is how they sign in (src/domain/dispatch/technicians.ts).
//
// A technician added by mistake is deleted, with their leave, phones, sign-in codes and sessions, but only while nothing
// records any work of theirs; one who has worked is switched off instead, and stays on record.
//
// Switching a technician off ends their sessions at once and takes their visits still to come off them, so they wait in
// the dispatch board's tray. Their phone is not revoked: it keeps the work it has not sent, should they be switched back
// on (src/http/technician-session.ts).

import { failedForeignKey } from "../../lib/d1-errors.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { initialsOf } from "../../lib/names.ts";
import {
  auditStatement,
  auditStatementIfDeleted,
  auditStatementIfWritten,
  type AuditEntry,
} from "../platform/audit.ts";
import { visitBegun } from "../visits/visit-begun.ts";
import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { boardMoved } from "../visits/visit-upkeep.ts";

/** A technician as the console lists them. */
export interface RosterTechnician {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly zone: string | null;
  /** One of our cities, which staff access by place reads; null for none, reached only nationally. */
  readonly city: string | null;
  readonly mobile: string | null;
  readonly active: boolean;
  /** When a revoked phone stopped them signing in; null while they may (src/domain/dispatch/technicians.ts). */
  readonly signInStoppedAt: string | null;
  /** Trained to fit, which a first fit needs (docs/decisions/0119-blackouts-by-city-and-trained-fitters.md). */
  readonly fitsTrained: boolean;
  /** The day their training is expected to end; null when they are not in training (ADR 0278). */
  readonly trainingEndDate: string | null;
  /** The day they started with us; null where it was never given (ADR 0305). */
  readonly startDate: string | null;
}

interface RosterRow {
  id: string;
  name: string;
  initials: string;
  zone: string | null;
  city: string | null;
  mobile_e164: string | null;
  active: number;
  sign_in_stopped_at: string | null;
  fits_trained: number;
  training_end_date: string | null;
  start_date: string | null;
}

const rosterTechnicianOf = (row: RosterRow): RosterTechnician => ({
  id: row.id,
  name: row.name,
  initials: row.initials,
  zone: row.zone,
  city: row.city,
  mobile: row.mobile_e164,
  active: row.active === 1,
  signInStoppedAt: row.sign_in_stopped_at,
  fitsTrained: row.fits_trained === 1,
  trainingEndDate: row.training_end_date,
  startDate: row.start_date,
});

const ROSTER_COLUMNS =
  "id, name, initials, zone, city, mobile_e164, active, sign_in_stopped_at, fits_trained, training_end_date, start_date";

/** Every technician, active or switched off, by name. */
export async function roster(db: D1Database): Promise<RosterTechnician[]> {
  const { results } = await db.prepare(`SELECT ${ROSTER_COLUMNS} FROM technicians ORDER BY name`).all<RosterRow>();
  return results.map(rosterTechnicianOf);
}

export async function rosterTechnician(db: D1Database, id: string): Promise<RosterTechnician | null> {
  const row = await db.prepare(`SELECT ${ROSTER_COLUMNS} FROM technicians WHERE id = ?1`).bind(id).first<RosterRow>();
  return row === null ? null : rosterTechnicianOf(row);
}

/** Whether another active technician signs in with this number. */
const NUMBER_TAKEN = "EXISTS (SELECT 1 FROM technicians WHERE mobile_e164 = ?2 AND active = 1 AND id <> ?1)";

interface NewTechnician {
  readonly id: string;
  readonly name: string;
  readonly mobileE164: string;
  readonly zone: string | null;
  readonly city: string | null;
  readonly fitsTrained: boolean;
  readonly trainingEndDate: string | null;
  readonly startDate: string | null;
  /** Whether a technician so named, added here, is a test record (testRecordAtCreation, src/policy/staging-test-records.ts). */
  readonly testRecord: boolean;
}

/** Adds an active technician, unless another active technician has their number. */
export async function addTechnician(
  db: D1Database,
  technician: NewTechnician,
  audit: AuditEntry,
  now: Date,
): Promise<"added" | "number_in_use"> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO technicians (id, fsm_id, name, initials, active, zone, city, mobile_e164, updated_at, hand_written,
           fits_trained, test_record, training_end_date, start_date)
         SELECT ?1, ?1, ?3, ?4, 1, ?5, ?7, ?2, ?6, 1, ?8, ?9, ?10, ?11 WHERE NOT ${NUMBER_TAKEN}`,
      )
      .bind(
        technician.id,
        technician.mobileE164,
        technician.name,
        initialsOf(technician.name),
        technician.zone,
        now.toISOString(),
        technician.city,
        technician.fitsTrained ? 1 : 0,
        technician.testRecord ? 1 : 0,
        technician.trainingEndDate,
        technician.startDate,
      ),
    auditStatementIfWritten(db, audit, now, { table: "technicians", id: technician.id }),
  ]);
  const added = await db.prepare("SELECT 1 FROM technicians WHERE id = ?1").bind(technician.id).first();
  return added === null ? "number_in_use" : "added";
}

/** Whether another active technician goes by `name`, however it is cased: two of one name can't be told apart. */
export async function nameTaken(db: D1Database, name: string, except: string | null = null): Promise<boolean> {
  const found = await db
    .prepare("SELECT 1 FROM technicians WHERE active = 1 AND lower(name) = lower(?1) AND id IS NOT ?2")
    .bind(name.trim(), except)
    .first();
  return found !== null;
}

/** What ops change of a technician; a field left out is kept. */
interface TechnicianChange {
  readonly name?: string;
  readonly mobileE164?: string;
  readonly zone?: string | null;
  readonly city?: string | null;
  readonly fitsTrained?: boolean;
  /** Null marks their training done. */
  readonly trainingEndDate?: string | null;
  /** Null says it is not known. */
  readonly startDate?: string | null;
}

/** Changes what was sent, unless the new number is another active technician's. */
export async function changeTechnician({
  db,
  current,
  change,
  audit,
  now,
}: {
  db: D1Database;
  current: RosterTechnician;
  change: TechnicianChange;
  audit: AuditEntry;
  now: Date;
}): Promise<"changed" | "number_in_use"> {
  const name = change.name ?? current.name;
  const mobile = change.mobileE164 ?? current.mobile;
  const zone = change.zone === undefined ? current.zone : change.zone;
  const city = change.city === undefined ? current.city : change.city;
  const fitsTrained = change.fitsTrained ?? current.fitsTrained;
  const trainingEndDate = change.trainingEndDate === undefined ? current.trainingEndDate : change.trainingEndDate;
  const startDate = change.startDate === undefined ? current.startDate : change.startDate;
  if (mobile !== null && (await numberTaken(db, current.id, mobile))) return "number_in_use";
  await db.batch([
    db
      .prepare(
        `UPDATE technicians SET name = ?2, initials = ?3, mobile_e164 = ?4, zone = ?5, city = ?6, updated_at = ?7,
           fits_trained = ?8, training_end_date = ?9, start_date = ?10
         WHERE id = ?1`,
      )
      .bind(
        current.id,
        name,
        initialsOf(name),
        mobile,
        zone,
        city,
        now.toISOString(),
        fitsTrained ? 1 : 0,
        trainingEndDate,
        startDate,
      ),
    auditStatement(db, audit, now),
  ]);
  return "changed";
}

async function numberTaken(db: D1Database, technicianId: string, mobileE164: string): Promise<boolean> {
  const taken = await db
    .prepare(`SELECT ${NUMBER_TAKEN} AS taken`)
    .bind(technicianId, mobileE164)
    .first<number>("taken");
  return taken === 1;
}

/** A visit a technician switched off no longer holds, as the console lists it. */
interface ReturnedVisit {
  readonly appointment_id: string;
  readonly starts_at: string;
  readonly type: VisitType | null;
  /** The client's name; null for one erased. */
  readonly client: string | null;
}

/** Their visits still to come: live, not begun, and starting from now. A visit already under way stays theirs. */
const STILL_TO_COME = `a.technician_id = ?1 AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_NOT_BEGUN)}
  AND a.window_start >= ?2 AND NOT ${visitBegun("a")}`;

/**
 * Switches an active technician off: their sessions end, and their visits still to come are given back unassigned,
 * all in one batch with the audit entry. Answers the visits given back, soonest first.
 */
export async function deactivateTechnician(
  db: D1Database,
  technicianId: string,
  audit: AuditEntry,
  now: Date,
): Promise<ReturnedVisit[]> {
  const at = now.toISOString();
  const { results: visits } = await db
    .prepare(
      `SELECT a.id AS appointment_id, a.window_start AS starts_at, a.type, p.name AS client
       FROM appointments a LEFT JOIN people p ON p.id = a.person_id AND p.erased_at IS NULL
       WHERE ${STILL_TO_COME} ORDER BY a.window_start`,
    )
    .bind(technicianId, at)
    .all<ReturnedVisit>();
  const visitIds = JSON.stringify(visits.map((visit) => visit.appointment_id));

  await db.batch([
    db.prepare("UPDATE technicians SET active = 0, updated_at = ?2 WHERE id = ?1").bind(technicianId, at),
    db
      .prepare(
        `UPDATE sessions SET revoked_at = ?2
         WHERE subject_kind = 'technician' AND subject_id = ?1 AND revoked_at IS NULL`,
      )
      .bind(technicianId, at),
    db
      .prepare(
        `UPDATE appointments AS a SET technician_id = NULL
         WHERE a.id IN (SELECT value FROM json_each(?3)) AND ${STILL_TO_COME}`,
      )
      .bind(technicianId, at, visitIds),
    boardMoved(db),
    auditStatement(db, { ...audit, detail: { visits_unassigned: visits.length } }, now),
  ]);
  return visits;
}

/** Switches a technician back on, unless another active technician has their number meanwhile. */
export async function reactivateTechnician(
  db: D1Database,
  technician: RosterTechnician,
  audit: AuditEntry,
  now: Date,
): Promise<"reactivated" | "number_in_use"> {
  if (technician.mobile !== null && (await numberTaken(db, technician.id, technician.mobile))) return "number_in_use";
  await db.batch([
    db
      .prepare("UPDATE technicians SET active = 1, updated_at = ?2 WHERE id = ?1")
      .bind(technician.id, now.toISOString()),
    auditStatement(db, audit, now),
  ]);
  return "reactivated";
}

/**
 * Whether anything records work of theirs: a visit, a hold, a step, a check-in, a move or one asked, a claim, stock,
 * their kit or items sent, an SOS, or an ask of ops for kit or to move a visit. A hair profile names its technician too; it is never read here, and its foreign key refuses the delete
 * instead.
 */
const HAS_WORK = `(EXISTS (SELECT 1 FROM appointments WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM slot_holds WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM job_events WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM checkins WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM dispatch_moves WHERE was_technician_id = ?1 OR now_technician_id = ?1)
  OR EXISTS (SELECT 1 FROM move_proposals WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM slot_claims WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM stock_movements WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM sos_alerts WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM kit_deliveries WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM kit_requests WHERE technician_id = ?1)
  OR EXISTS (SELECT 1 FROM reschedule_requests WHERE technician_id = ?1))`;

/**
 * Deletes a technician nothing records any work of, with what is theirs alone, all in one batch with the audit entry.
 * Every statement asks the same question, so a technician who has worked keeps everything.
 */
export async function deleteTechnician(
  db: D1Database,
  technicianId: string,
  audit: AuditEntry,
  now: Date,
): Promise<"deleted" | "has_work"> {
  const theirs = (statement: string, ...more: unknown[]) =>
    db.prepare(`${statement} AND NOT ${HAS_WORK}`).bind(technicianId, ...more);
  try {
    await db.batch([
      // What Tasks' Done keeps of them, their name and what they said of their leave, before the asks it is found by.
      theirs(
        `UPDATE task_exits SET subject = NULL, reason = NULL, facts = NULL WHERE task_group = 'leave_request'
           AND subject_id IN (SELECT id FROM leave_requests WHERE technician_id = ?1)`,
      ),
      theirs(
        `UPDATE task_exits SET subject = NULL, reason = NULL, facts = NULL
          WHERE task_group IN ('kit_to_issue', 'items_missing') AND subject_id = ?1`,
      ),
      // Their asks for leave first, as an approved one names the leave it recorded.
      theirs("DELETE FROM leave_requests WHERE technician_id = ?1"),
      // The leave the console sent Frappe HR waits to be cancelled there (src/domain/hr/leave-push.ts); what HR entered
      // in Frappe is HR's.
      theirs(
        `UPDATE hr_leave_links SET cancel_queued_at = ?2 WHERE leave_kind = 'technician' AND from_frappe = 0
           AND leave_id IN (SELECT id FROM technician_leave WHERE technician_id = ?1)`,
        now.toISOString(),
      ),
      theirs("DELETE FROM technician_leave WHERE technician_id = ?1"),
      theirs("DELETE FROM technician_hours WHERE technician_id = ?1"),
      theirs("DELETE FROM technician_grades WHERE technician_id = ?1"),
      // Their alerts, the kinds they turned off, and their phones' pushes, before the phones.
      theirs("DELETE FROM tech_alerts WHERE technician_id = ?1"),
      theirs("DELETE FROM tech_alert_kinds_off WHERE technician_id = ?1"),
      theirs(
        "DELETE FROM push_subscriptions WHERE device_id IN (SELECT id FROM technician_devices WHERE technician_id = ?1)",
      ),
      theirs("DELETE FROM technician_devices WHERE technician_id = ?1"),
      theirs("DELETE FROM visit_positions WHERE technician_id = ?1"),
      theirs("DELETE FROM otp_challenges WHERE technician_id = ?1"),
      theirs("DELETE FROM sessions WHERE subject_kind = 'technician' AND subject_id = ?1"),
      theirs("DELETE FROM stock_places WHERE id = ?1 AND kind = 'kit'"),
      theirs("DELETE FROM technicians WHERE id = ?1"),
      auditStatementIfDeleted(db, audit, now, { table: "technicians", column: "id", value: technicianId }),
    ]);
  } catch (error) {
    // A row the question missed still names them; the foreign key refuses the whole batch, and nothing changes.
    if (failedForeignKey(error)) return "has_work";
    throw error;
  }
  const kept = await db.prepare("SELECT 1 FROM technicians WHERE id = ?1").bind(technicianId).first();
  return kept === null ? "deleted" : "has_work";
}

/**
 * A renamed zone's technicians moved to its new name, in the rename's batch (src/routes/ops/zones.ts), which fails as a
 * whole where the rename cannot be made, so a rename that did not happen moves no one.
 */
export const technicianZoneMoved = (db: D1Database, from: string, to: string): D1PreparedStatement =>
  db.prepare("UPDATE technicians SET zone = ?2 WHERE zone = ?1").bind(from, to);

/**
 * A technician's Frappe HR employee and the day Frappe says they leave, as the HR sync links and follows them
 * (src/domain/hr/employees.ts); `at` stamps the change where it is the link itself.
 */
export const hrLinkStatement = (
  db: D1Database,
  link: { technicianId: string; employeeId: string; relievingDate: string | null; at: string | null },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE technicians SET hr_employee = ?2, hr_relieving_date = ?3, updated_at = COALESCE(?4, updated_at)
       WHERE id = ?1`,
    )
    .bind(link.technicianId, link.employeeId, link.relievingDate, link.at);

/** Each technician linked to a Frappe employee, by technician. */
export async function hrEmployees(db: D1Database): Promise<Map<string, string>> {
  const { results } = await db
    .prepare("SELECT id, hr_employee FROM technicians WHERE hr_employee IS NOT NULL")
    .all<{ id: string; hr_employee: string }>();
  return new Map(results.map((row) => [row.id, row.hr_employee]));
}

/** The technician's Frappe HR employee; null for one Frappe does not know. */
export const hrEmployeeOf = (db: D1Database, technicianId: string): Promise<string | null> =>
  db
    .prepare("SELECT hr_employee FROM technicians WHERE id = ?1")
    .bind(technicianId)
    .first<string | null>("hr_employee");
