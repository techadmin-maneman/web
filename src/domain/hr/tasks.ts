// What the HR sync cannot settle alone goes to Operations as a task on Tasks (src/domain/ops/staff-tasks.ts), written
// by "frappe". The same words are not written twice while one is open: Frappe's webhooks and the hourly pass meet the
// same employee, and the same waiting leave, again and again.

import { staffTaskGroup, writeStaffTask } from "../ops/staff-tasks.ts";

export const FRAPPE = { kind: "system", id: "frappe" } as const;

/** A task for Operations, once while it is open; `city` places it for staff who see a city or a zone. */
export async function taskOnce(db: D1Database, now: Date, what: string, city: string | null): Promise<void> {
  const open = await db.prepare("SELECT 1 FROM staff_tasks WHERE done_at IS NULL AND what = ?1").bind(what).first();
  if (open !== null) return;
  await writeStaffTask(
    db,
    { what, department: "operations", personId: null, city, dueAt: now, owner: null },
    {
      by: FRAPPE.id,
      now,
      audit: {
        surface: "ops",
        actor: FRAPPE,
        action: "task.write",
        requestId: null,
        detail: { group: staffTaskGroup("operations") },
      },
    },
  );
}
