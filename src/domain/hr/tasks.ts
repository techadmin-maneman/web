// What the HR sync cannot settle alone goes to Operations as a task on Tasks (src/domain/ops/staff-tasks.ts), written
// by "frappe". A task is not written twice while one about the same thing is open: Frappe's webhooks and the hourly
// pass meet the same employee, and the same waiting leave, again and again. One the sync settles itself it closes.

import { markStaffTaskDone, staffTaskGroup, writeStaffTask } from "../ops/staff-tasks.ts";

export const FRAPPE = { kind: "system", id: "frappe" } as const;

const GROUP = staffTaskGroup("operations");

/** Operations' open tasks whose words begin so. */
const openTasks = (db: D1Database, about: string) =>
  db
    .prepare(
      `SELECT id FROM staff_tasks
       WHERE department = 'operations' AND done_at IS NULL AND substr(what, 1, length(?1)) = ?1`,
    )
    .bind(about)
    .all<{ id: string }>();

/**
 * A task for Operations, unless one is open whose words begin with `about`, all of `what` where not given: the reason
 * a leave waits may change between tries, and it is still one task. `city` places it for staff who see a city.
 */
export async function taskOnce(
  db: D1Database,
  now: Date,
  task: { readonly what: string; readonly city: string | null; readonly about?: string },
): Promise<void> {
  if ((await openTasks(db, task.about ?? task.what)).results.length > 0) return;
  // A task's words are 200 characters at most; Frappe's reason, at the end, is what gives way.
  const what = task.what.length > 200 ? `${task.what.slice(0, 199)}…` : task.what;
  await writeStaffTask(
    db,
    { what, department: "operations", personId: null, city: task.city, dueAt: now, owner: null },
    {
      by: FRAPPE.id,
      now,
      audit: { surface: "ops", actor: FRAPPE, action: "task.write", requestId: null, detail: { group: GROUP } },
    },
  );
}

/** Closes Operations' open tasks whose words begin with `about`: what they asked for has happened. */
export async function closeTasks(db: D1Database, now: Date, about: string): Promise<void> {
  for (const { id } of (await openTasks(db, about)).results) {
    await markStaffTaskDone(db, id, {
      by: FRAPPE.id,
      now,
      audit: {
        surface: "ops",
        actor: FRAPPE,
        action: "task.done",
        subject: { kind: "task", id },
        requestId: null,
        detail: { group: GROUP },
      },
    });
  }
}
