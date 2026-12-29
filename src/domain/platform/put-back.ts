// What staff took off put back by Undo (docs/decisions/0478-what-is-taken-off-is-put-back.md): one update and its audit
// entry, in one batch. The update holds every reason the thing may not go back in its own WHERE, so what lands between
// a read and the write cannot slip past it.

import { auditStatementWhen, type AuditEntry } from "./audit.ts";

/** "not_found": nothing taken off by that ID, one already back included; "not_changeable": it can no longer go back. */
export type PutBack = "restored" | "not_found" | "not_changeable";

/** The entry of the statement just before it in its batch, written only where that changed a row. */
export const auditIfChanged = (db: D1Database, entry: AuditEntry, now: Date): D1PreparedStatement =>
  auditStatementWhen(db, entry, now, { sql: "changes() > 0", binds: [] });

/** `update` puts it back; `takenOff` finds the row still taken off; `after` runs in the same batch, last. */
export async function putBack(
  db: D1Database,
  given: {
    readonly update: D1PreparedStatement;
    readonly takenOff: D1PreparedStatement;
    readonly entry: AuditEntry;
    readonly now: Date;
    readonly after?: readonly D1PreparedStatement[];
  },
): Promise<PutBack> {
  const [updated] = await db.batch([given.update, auditIfChanged(db, given.entry, given.now), ...(given.after ?? [])]);
  if ((updated?.meta.changes ?? 0) > 0) return "restored";
  return (await given.takenOff.first()) === null ? "not_found" : "not_changeable";
}
