// The hourly pass (docs/hr/frappe-hr-design.md): Frappe's webhooks are retried three times within seconds and then
// dropped, so every hour the console reads what Frappe changed since it last read, employees and leave, and applies
// it; then sends again the leave Frappe refused. Each kind's mark moves only past what was applied, so a failure
// part-way is read again next hour.

import { applyEmployee } from "./employees.ts";
import { applyFrappeLeave } from "./leave-pull.ts";
import { firstOfLastMonth, pushPending, type PushContext } from "./leave-push.ts";

type MarkKind = "employees" | "leave";

/** Where each kind's pass reads from: its mark, or the first day of last month for a pass that has never run. */
async function marksOf(context: PushContext): Promise<Record<MarkKind, string>> {
  const { results } = await context.db
    .prepare("SELECT kind, seen_until FROM hr_sync_marks")
    .all<{ kind: MarkKind; seen_until: string }>();
  const first = `${firstOfLastMonth(context.now)} 00:00:00`;
  const mark = (kind: MarkKind) => results.find((row) => row.kind === kind)?.seen_until ?? first;
  return { employees: mark("employees"), leave: mark("leave") };
}

const setMark = (db: D1Database, kind: MarkKind, seenUntil: string) =>
  db
    .prepare(
      `INSERT INTO hr_sync_marks (kind, seen_until) VALUES (?1, ?2)
       ON CONFLICT (kind) DO UPDATE SET seen_until = excluded.seen_until WHERE excluded.seen_until > seen_until`,
    )
    .bind(kind, seenUntil)
    .run();

/** Applies each change in order, moving the mark past each one applied; how many were read. */
async function applyAll<T extends { readonly modified: string }>(
  context: PushContext,
  kind: MarkKind,
  changes: readonly T[],
  apply: (change: T) => Promise<unknown>,
): Promise<number> {
  for (const change of changes) {
    await apply(change);
    await setMark(context.db, kind, change.modified);
  }
  return changes.length;
}

export async function reconcile(context: PushContext): Promise<{ employees: number; leave: number; sent: number }> {
  const { hr } = context;
  const marks = await marksOf(context);
  const employees = await applyAll(context, "employees", await hr.employeesChangedSince(marks.employees), (employee) =>
    applyEmployee(context, employee),
  );
  const leave = await applyAll(context, "leave", await hr.leaveChangedSince(marks.leave), (application) =>
    applyFrappeLeave(context, application),
  );
  return { employees, leave, sent: await pushPending(context, { errored: true }) };
}
