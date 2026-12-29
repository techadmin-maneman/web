// Leave entered in Frappe HR keeps the console's days (docs/hr/frappe-hr-design.md, "Leave"). An application submitted
// there for a linked technician is recorded as ops record leave, so booking and dispatch keep off those days and the
// jobs on them wait on Tasks to be moved; one for a Care member is their leave on the Care team. Half a day keeps the
// whole day, since Frappe does not say which half. Each is linked (hr_leave_links), so it is recorded once however
// often it arrives, and cancelling it in Frappe takes it back here.

import { careTeam } from "../care/care-people.ts";
import { addLeave, deleteLeave } from "../care/cover.ts";
import { cancelLeave, recordLeave } from "../dispatch/leave.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { HrEmployee, HrLeave } from "../../providers/hr/index.ts";
import { requeueOverlapping, type LeaveKind, type PushContext } from "./leave-push.ts";
import { LEAVE_STATEMENTS, unlink } from "./leave-statements.ts";
import { FRAPPE } from "./tasks.ts";

export type PullOutcome = "recorded" | "cancelled" | "ignored";

interface Owner {
  readonly kind: LeaveKind;
  /** The technician's ID, or the Care member's e-mail. */
  readonly key: string;
}

/** Whose leave it is in the console: a linked, active technician, or a member of the Care team. */
async function ownerOf(context: PushContext, employee: HrEmployee): Promise<Owner | null> {
  const { db } = context;
  if (employee.role === "technician") {
    const technician = await db
      .prepare("SELECT id FROM technicians WHERE hr_employee = ?1 AND active = 1")
      .bind(employee.id)
      .first<{ id: string }>();
    return technician === null ? null : { kind: "technician", key: technician.id };
  }
  const email = employee.email?.toLowerCase() ?? null;
  if (email === null || !(await careTeam(db)).some((member) => member.email === email)) return null;
  return { kind: "care", key: email };
}

/** Records the leave as from Frappe, which holds it already; its ID in the console, or null where it could not be. */
async function record(context: PushContext, owner: Owner, leave: HrLeave): Promise<string | null> {
  const { db, now } = context;
  if (owner.kind === "care") {
    const change = { actor: FRAPPE, requestId: `frappe:${leave.id}`, now };
    return addLeave(db, {
      ...change,
      email: owner.key,
      from: leave.from,
      to: leave.to,
      leaveType: leave.type,
      fromHr: true,
    });
  }
  const recorded = await recordLeave({
    db,
    leave: {
      technicianId: owner.key,
      from: leave.from,
      to: leave.to,
      fromTime: null,
      toTime: null,
      note: null,
      actor: FRAPPE.id,
      leaveType: leave.type,
      fromHr: true,
    },
    today: indiaDate(now),
    now,
    audit: {
      surface: "ops",
      actor: FRAPPE,
      action: "technician.leave",
      subject: { kind: "technician", id: owner.key },
      requestId: null,
      detail: { from: leave.from, to: leave.to },
    },
  });
  return recorded.kind === "recorded" ? recorded.id : null;
}

/**
 * Takes the console's leave back once every application it is in Frappe has been cancelled there; the person's other
 * leave over those days goes to Frappe again, as the days may now be its to send.
 */
async function takeBack(
  context: PushContext,
  linked: { readonly leave_kind: LeaveKind; readonly leave_id: string },
  leave: HrLeave,
): Promise<PullOutcome> {
  const { db, hr, now } = context;
  const others = await db
    .prepare("SELECT application FROM hr_leave_links WHERE leave_kind = ?1 AND leave_id = ?2 AND application != ?3")
    .bind(linked.leave_kind, linked.leave_id, leave.id)
    .all<{ application: string }>();
  for (const { application } of others.results) {
    if ((await hr.leave(application))?.cancelled !== true) return "ignored";
  }
  const days = { except: linked.leave_id, from: leave.from, to: leave.to };
  if (linked.leave_kind === "care") {
    const email = await db
      .prepare("SELECT email FROM care_leave WHERE id = ?1")
      .bind(linked.leave_id)
      .first<string>("email");
    await deleteLeave(db, { actor: FRAPPE, requestId: `frappe:${leave.id}`, now, id: linked.leave_id });
    await db
      .prepare("DELETE FROM hr_leave_links WHERE leave_kind = 'care' AND leave_id = ?1")
      .bind(linked.leave_id)
      .run();
    if (email !== null) await requeueOverlapping(context, "care", { ...days, who: email });
    return "cancelled";
  }
  const standing = await db
    .prepare("SELECT technician_id FROM technician_leave WHERE id = ?1 AND cancelled_at IS NULL")
    .bind(linked.leave_id)
    .first<{ technician_id: string }>();
  if (standing === null) return "ignored";
  const audit = {
    surface: "ops",
    actor: FRAPPE,
    action: "technician.leave_cancelled",
    subject: { kind: "technician", id: standing.technician_id },
    requestId: null,
    detail: { leave_id: linked.leave_id },
  } as const;
  await cancelLeave(
    db,
    { technicianId: standing.technician_id, leaveId: linked.leave_id, actor: FRAPPE.id, audit },
    now,
  );
  // Frappe cancelled it already: nothing waits to be sent there.
  await db
    .prepare("UPDATE technician_leave SET hr_synced_at = ?2 WHERE id = ?1")
    .bind(linked.leave_id, now.toISOString())
    .run();
  // Every application is cancelled there: leave put back here is then not taken off again by the same news.
  await unlink(db, [leave.id, ...others.results.map((other) => other.application)]).run();
  await requeueOverlapping(context, "technician", { ...days, who: standing.technician_id });
  return "cancelled";
}

/**
 * Frappe's news of a cancel of our own (./leave-push.ts), whose answer we may never have had. It takes no leave off: the
 * leave goes again if it has been put back, as does the person's other leave over those days, which the application may
 * have covered. The link goes last, so news that fails here is told again.
 */
async function heardOurCancel(
  context: PushContext,
  { leave_kind: kind, leave_id: id }: { readonly leave_kind: LeaveKind; readonly leave_id: string },
  leave: HrLeave,
): Promise<PullOutcome> {
  const { db, hr, now } = context;
  const who =
    kind === "technician"
      ? await db
          .prepare("SELECT technician_id FROM technician_leave WHERE id = ?1")
          .bind(id)
          .first<string>("technician_id")
      : ((await hr.employee(leave.employeeId))?.email?.toLowerCase() ?? null);
  if (who !== null) await requeueOverlapping(context, kind, { who, except: id, from: leave.from, to: leave.to });
  await LEAVE_STATEMENTS[kind].requeueStanding(db, id, now.toISOString()).run();
  await unlink(db, [leave.id]).run();
  return "ignored";
}

/** What the console makes of an application Frappe sent. */
export async function applyFrappeLeave(context: PushContext, leave: HrLeave): Promise<PullOutcome> {
  const { db, hr, now } = context;
  const linked = await db
    .prepare("SELECT leave_kind, leave_id FROM hr_leave_links WHERE application = ?1")
    .bind(leave.id)
    .first<{ leave_kind: LeaveKind; leave_id: string }>();
  if (linked !== null) {
    if (!leave.cancelled) return "ignored";
    return leave.cancelledByUs ? heardOurCancel(context, linked, leave) : takeBack(context, linked, leave);
  }
  if (leave.byIntegration || leave.cancelled) return "ignored";
  // The hourly pass may hold a copy read before the console cancelled it, whose link went with the cancel.
  const held = await hr.leave(leave.id);
  if (held === null || held.cancelled) return "ignored";
  const employee = await hr.employee(leave.employeeId);
  const owner = employee === null ? null : await ownerOf(context, employee);
  if (owner === null) return "ignored";
  // Claimed first, so the same application arriving twice at once is recorded once.
  const claimed = await db
    .prepare(
      `INSERT OR IGNORE INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at)
       VALUES (?1, ?2, '', ?3, 1, ?4)`,
    )
    .bind(leave.id, owner.kind, leave.type === "unpaid" ? "unpaid" : "typed", now.toISOString())
    .run();
  if (claimed.meta.changes === 0) return "ignored";
  const id = await record(context, owner, leave).catch(async (error: unknown) => {
    await db.prepare("DELETE FROM hr_leave_links WHERE application = ?1").bind(leave.id).run();
    throw error;
  });
  if (id === null) {
    await db.prepare("DELETE FROM hr_leave_links WHERE application = ?1").bind(leave.id).run();
    return "ignored";
  }
  await db.prepare("UPDATE hr_leave_links SET leave_id = ?2 WHERE application = ?1").bind(leave.id, id).run();
  return "recorded";
}
