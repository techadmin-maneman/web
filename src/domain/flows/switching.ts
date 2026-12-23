// A flow switched off and on again from the console (docs/decisions/0437-locked-flows.md). Off, it takes nobody new, and
// whoever is in it finishes, or is stopped with it where ops say so. On again, it takes who starts from then on: what
// came about while it was off stays unsent.

import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { NO_PLACE } from "./runs.ts";

interface Switch extends Written {
  readonly id: string;
  readonly on: boolean;
  /** Whether whoever is in it as it goes off is stopped. */
  readonly stop_them: boolean;
}

/** `moved` where it is so already. */
export async function switchFlow(
  db: D1Database,
  change: Switch,
): Promise<{ readonly kind: "done" | "gone" | "locked" | "moved" }> {
  const { id, on, stop_them, now } = change;
  const locked = await db.prepare("SELECT locked FROM flows WHERE id = ?1").bind(id).first<number>("locked");
  if (locked === null) return { kind: "gone" };
  if (locked === 1) return { kind: "locked" };
  const at = now.toISOString();
  const stops = !on && stop_them;
  const entry = opsEntry(
    change,
    on ? "flow.on" : "flow.off",
    { kind: "flow", id },
    on ? {} : { stopped: stops ? 1 : 0 },
  );
  const [done] = await db.batch([
    db
      .prepare(
        `UPDATE flows SET is_on = ?2, begins_at = CASE WHEN ?2 = 1 THEN ?3 ELSE begins_at END
         WHERE id = ?1 AND is_on <> ?2 AND locked = 0`,
      )
      .bind(id, on ? 1 : 0, at),
    auditStatementWhen(db, entry, now, { sql: "changes() = 1", binds: [] }),
    // Held to the flow being off: one switched on by another in between stops nobody.
    ...(stops
      ? [
          db
            .prepare(
              `UPDATE flow_runs SET ended_at = ?2, outcome = 'left', ${NO_PLACE}
               WHERE flow_id = ?1 AND ended_at IS NULL AND (SELECT f.is_on FROM flows f WHERE f.id = ?1) = 0`,
            )
            .bind(id, at),
        ]
      : []),
  ]);
  return { kind: done?.meta.changes === 1 ? "done" : "moved" };
}
