// Joiners and leavers come from Frappe HR (docs/hr/frappe-hr-design.md, "Employees"). A Technician added in Frappe
// appears in the console, or is linked to the console technician who already has their number; a change of name,
// number or branch follows; and a relieving date switches them off the day after it. What the console cannot settle
// alone (a number another technician holds, visits booked past someone's last day) is a task for Operations.

import type { EnvironmentName } from "../../config/environments.ts";
import { dayMonth } from "@maneman/web-kit/dates";
import { indiaDate } from "../../lib/india-time.ts";
import { toE164 } from "../../lib/mobile.ts";
import type { HrEmployee, HrProvider } from "../../providers/hr/index.ts";
import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import {
  addTechnician,
  changeTechnician,
  deactivateTechnician,
  hrLinkStatement,
  nameTaken,
  rosterTechnician,
} from "../dispatch/technician-roster.ts";
import { auditStatement, type AuditEntry } from "../platform/audit.ts";
import type { AuditAction } from "../platform/audit-actions.ts";
import { FRAPPE, taskOnce } from "./tasks.ts";

export interface HrContext {
  readonly db: D1Database;
  readonly hr: HrProvider;
  readonly environment: EnvironmentName;
  readonly now: Date;
}

/** What payroll's work is given besides: the time as it goes, since a send may run for minutes. */
export interface PayContext extends HrContext {
  readonly clock: () => Date;
}

export type EmployeeOutcome = "linked" | "created" | "updated" | "task" | "ignored";

const audit = (action: AuditAction, id: string, detail?: AuditEntry["detail"]): AuditEntry => ({
  surface: "ops",
  actor: FRAPPE,
  action,
  subject: { kind: "technician", id },
  requestId: null,
  ...(detail === undefined ? {} : { detail }),
});

/** A task for Operations, once while it is open (./tasks.ts). */
const taskFor = (context: HrContext, what: string, city: string | null) =>
  taskOnce(context.db, context.now, { what, city });

/** One of our cities, by the employee's branch; null for a branch that is none. */
async function cityOf(db: D1Database, branch: string | null): Promise<string | null> {
  if (branch === null) return null;
  const city = await db.prepare("SELECT name FROM cities WHERE name = ?1").bind(branch).first<{ name: string }>();
  return city?.name ?? null;
}

interface Linked {
  readonly id: string;
  readonly hr_employee: string | null;
  readonly hr_relieving_date: string | null;
  readonly city: string | null;
}

async function linkedTechnician(db: D1Database, employee: HrEmployee): Promise<Linked | null> {
  return db
    .prepare(
      `SELECT id, hr_employee, hr_relieving_date, city FROM technicians
       WHERE hr_employee = ?1 OR (?2 IS NOT NULL AND id = ?2 AND hr_employee IS NULL) LIMIT 1`,
    )
    .bind(employee.id, employee.technicianId)
    .first<Linked>();
}

/** Writes the link on our side, and the console technician's ID on Frappe's. */
async function link(context: HrContext, technicianId: string, employee: HrEmployee): Promise<void> {
  const { db, now } = context;
  await db.batch([
    hrLinkStatement(db, {
      technicianId,
      employeeId: employee.id,
      relievingDate: employee.relievingDate,
      at: now.toISOString(),
    }),
    auditStatement(db, audit("technician.change", technicianId, { fields: "hr_employee" }), now),
    // Their leave still to come, recorded before Frappe knew them, goes to Frappe now (./leave-push.ts).
    db
      .prepare(
        `UPDATE technician_leave SET hr_queued_at = ?2, hr_synced_at = NULL, hr_error = NULL
         WHERE technician_id = ?1 AND cancelled_at IS NULL AND to_date >= ?3
           AND id NOT IN (SELECT leave_id FROM hr_leave_links WHERE leave_kind = 'technician')`,
      )
      .bind(technicianId, now.toISOString(), indiaDate(now)),
  ]);
  await context.hr.linkTechnician(employee.id, technicianId);
}

const clash = (employee: HrEmployee) =>
  `Frappe's ${employee.name} has another technician's number. Correct it in Frappe.`;

async function join(context: HrContext, employee: HrEmployee): Promise<EmployeeOutcome> {
  const { db, environment, now } = context;
  if (!employee.active) return "ignored";
  const mobileE164 = toE164(employee.mobile ?? "");
  if (mobileE164 === null) {
    await taskFor(context, `Frappe's ${employee.name} has no mobile number to sign in with. Add one in Frappe.`, null);
    return "task";
  }
  const sameNumber = await db
    .prepare("SELECT id, hr_employee FROM technicians WHERE mobile_e164 = ?1 AND active = 1")
    .bind(mobileE164)
    .first<{ id: string; hr_employee: string | null }>();
  if (sameNumber !== null && sameNumber.hr_employee === null) {
    await link(context, sameNumber.id, employee);
    return "linked";
  }
  const city = await cityOf(db, employee.branch);
  if (sameNumber !== null || (await nameTaken(db, employee.name))) {
    await taskFor(
      context,
      sameNumber !== null
        ? clash(employee)
        : `Frappe's ${employee.name} shares a technician's name. Tell them apart in Frappe.`,
      city,
    );
    return "task";
  }
  const id = crypto.randomUUID();
  const technician = {
    id,
    name: employee.name,
    mobileE164,
    zone: null,
    city,
    fitsTrained: false,
    testRecord: environment === "staging" && employee.test,
    trainingEndDate: null,
    startDate: null,
  };
  if (
    (await addTechnician(db, technician, audit("technician.add", id, { hr_employee: employee.id }), now)) !== "added"
  ) {
    await taskFor(context, clash(employee), city);
    return "task";
  }
  await link(context, id, employee);
  return "created";
}

/** Visits booked for the technician after the day, not yet begun. */
async function visitsAfter(db: D1Database, technicianId: string, date: string): Promise<number> {
  const counted = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM appointments a WHERE a.technician_id = ?1 AND a.deleted_at IS NULL
         AND ${statusIn("a.status", VISIT_NOT_BEGUN)} AND date(a.window_start, '+330 minutes') > ?2`,
    )
    .bind(technicianId, date)
    .first<{ n: number }>();
  return counted?.n ?? 0;
}

async function follow(context: HrContext, employee: HrEmployee, linked: Linked): Promise<EmployeeOutcome> {
  const { db, now } = context;
  const current = await rosterTechnician(db, linked.id);
  if (current === null) return "ignored";
  // Frappe's copy of the link, written when they were linked; written again where that write did not land. One Frappe
  // refuses is tried again the next time the employee comes, and keeps nothing else from following them meanwhile.
  if (employee.technicianId !== linked.id) {
    await context.hr.linkTechnician(employee.id, linked.id).catch(() => undefined);
  }
  if (linked.hr_employee === null || linked.hr_relieving_date !== employee.relievingDate) {
    await hrLinkStatement(db, {
      technicianId: linked.id,
      employeeId: employee.id,
      relievingDate: employee.relievingDate,
      at: null,
    }).run();
  }
  const leaving = employee.relievingDate;
  if (leaving !== null && leaving >= indiaDate(now) && current.active) {
    const visits = await visitsAfter(db, linked.id, leaving);
    if (visits > 0) {
      const what = `${current.name} leaves on ${dayMonth(leaving)}. ${String(visits)} visit${visits === 1 ? "" : "s"} after then to move.`;
      await taskFor(context, what, current.city);
    }
  }
  const mobileE164 = toE164(employee.mobile ?? "");
  const city = (await cityOf(db, employee.branch)) ?? current.city;
  const change = {
    ...(employee.name === current.name ? {} : { name: employee.name }),
    ...(mobileE164 === null || mobileE164 === current.mobile ? {} : { mobileE164 }),
    ...(city === current.city ? {} : { city }),
  };
  const fields = Object.keys(change);
  if (fields.length === 0) return "updated";
  const changed = await changeTechnician({
    db,
    current,
    change,
    audit: audit("technician.change", linked.id, { fields: fields.join(",") }),
    now,
  });
  if (changed === "number_in_use") {
    await taskFor(context, clash(employee), current.city);
    return "task";
  }
  return "updated";
}

/** What the console makes of an employee Frappe sent: only a Technician is the console's to keep. */
export async function applyEmployee(context: HrContext, employee: HrEmployee): Promise<EmployeeOutcome> {
  if (employee.role !== "technician") return "ignored";
  const linked = await linkedTechnician(context.db, employee);
  return linked === null ? join(context, employee) : follow(context, employee, linked);
}

/** Switches off every technician whose relieving date has passed; how many. */
export async function switchOffRelieved(db: D1Database, today: string, now: Date): Promise<number> {
  const { results } = await db
    .prepare("SELECT id FROM technicians WHERE active = 1 AND hr_relieving_date IS NOT NULL AND hr_relieving_date < ?1")
    .bind(today)
    .all<{ id: string }>();
  for (const { id } of results) {
    await deactivateTechnician(db, id, audit("technician.deactivate", id, { reason: "relieved" }), now);
  }
  return results.length;
}
