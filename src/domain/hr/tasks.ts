// What the HR sync cannot settle alone goes to Operations as a task on Tasks (src/domain/ops/staff-tasks.ts), or to
// Finance where it is payroll's, written by "frappe". A task is not written twice while one about the same thing is open: Frappe's webhooks and the hourly
// pass meet the same employee, and the same waiting leave, again and again. One the sync settles itself it closes.

import type { Department } from "../../policy/access.ts";
import { markStaffTaskDone, staffTaskGroup, writeStaffTask } from "../ops/staff-tasks.ts";

export const FRAPPE = { kind: "system", id: "frappe" } as const;

/** A department's open tasks whose words begin so. */
const openTasks = (db: D1Database, about: string, department: Department) =>
  db
    .prepare(
      `SELECT id FROM staff_tasks
       WHERE department = ?2 AND done_at IS NULL AND substr(what, 1, length(?1)) = ?1`,
    )
    .bind(about, department)
    .all<{ id: string }>();

/**
 * A task for Operations, or the department named, unless one is open whose words begin with `about`, all of `what`
 * where not given: the reason a leave waits may change between tries, and it is still one task. `city` places it for
 * staff who see a city.
 */
export async function taskOnce(
  db: D1Database,
  now: Date,
  task: {
    readonly what: string;
    readonly city: string | null;
    readonly about?: string;
    readonly department?: Department;
  },
): Promise<void> {
  const department = task.department ?? "operations";
  if ((await openTasks(db, task.about ?? task.what, department)).results.length > 0) return;
  // A task's words are 200 characters at most; Frappe's reason, at the end, is what gives way.
  const what = task.what.length > 200 ? `${task.what.slice(0, 199)}…` : task.what;
  await writeStaffTask(
    db,
    { what, department, personId: null, city: task.city, dueAt: now, owner: null },
    {
      by: FRAPPE.id,
      now,
      audit: {
        surface: "ops",
        actor: FRAPPE,
        action: "task.write",
        requestId: null,
        detail: { group: staffTaskGroup(department) },
      },
    },
  );
}

/** What Finance is to settle: `about`, which one open task holds, then what to do. */
export interface Tell {
  readonly about: string;
  readonly what: string;
}

export async function tellFinance(db: D1Database, now: Date, tell: readonly Tell[]): Promise<void> {
  for (const { about, what } of tell) {
    await taskOnce(db, now, { what: `${about}. ${what}`, city: null, about, department: "finance" });
  }
}

/** Closes the department's open tasks whose words begin with `about`: what they asked for has happened. */
export async function closeTasks(
  db: D1Database,
  now: Date,
  about: string,
  department: Department = "operations",
): Promise<void> {
  for (const { id } of (await openTasks(db, about, department)).results) {
    await markStaffTaskDone(db, id, {
      by: FRAPPE.id,
      now,
      audit: {
        surface: "ops",
        actor: FRAPPE,
        action: "task.done",
        subject: { kind: "task", id },
        requestId: null,
        detail: { group: staffTaskGroup(department) },
      },
    });
  }
}
