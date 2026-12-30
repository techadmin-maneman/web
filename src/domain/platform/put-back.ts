// What staff took off put back by Undo (docs/decisions/0478-what-is-taken-off-is-put-back.md): one update and its audit
// entry, in one batch. The update holds every reason the thing may not go back in its own WHERE, so what lands between
// a read and the write cannot slip past it. A removal answers what it took as `undo`, which its Undo sends back untouched:
// the put-back is held to that, never to what a page had read, and no time is compared as earlier or later.

import { type AuditAction, auditStatementWhen, type AuditEntry } from "./audit.ts";

/** The day or time a removal set, and the day that stood before it; null for none. */
export interface TakenOff {
  readonly from: string;
  readonly was: string | null;
}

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

/**
 * `update` puts back what a removal answered it took; `stands`, last in its batch, reads whether the thing is `same` as
 * it was before that. One put back already is as well as one put back now, and writes nothing.
 */
export async function putBackAsTaken(
  db: D1Database,
  given: {
    readonly update: D1PreparedStatement;
    readonly stands: D1PreparedStatement;
    /** A statement of its own where it is worked out of the rows written, none where none were. */
    readonly entry: AuditEntry | D1PreparedStatement;
    readonly now: Date;
  },
): Promise<PutBack> {
  const [updated, , now] = await db.batch<{ same: number }>([
    given.update,
    "action" in given.entry ? auditIfChanged(db, given.entry, given.now) : given.entry,
    given.stands,
  ]);
  if ((updated?.meta.changes ?? 0) > 0) return "restored";
  const stands = now?.results[0];
  if (stands === undefined) return "not_found";
  return stands.same === 1 ? "restored" : "not_changeable";
}

/** Each thing that goes from a day or a time: the column that says so, and those that note the change. */
const GOES_BY = {
  consumables: { column: "retired_date", noted: "updated_at = ?3" },
  services: { column: "retired_date", noted: "updated_at = ?3, updated_by = ?4" },
  referral_channels: { column: "paused_at", noted: "changed_at = ?3, changed_by = ?4" },
  suppliers: { column: "retired_at", noted: "updated_at = ?3" },
} as const;

/**
 * Takes a retirement or a pause back, where the day or time it set still stands. A day before it, past by now, comes
 * back only as the retirement's own entry, `took`, says it stood.
 */
export function dayPutBack(
  db: D1Database,
  given: {
    readonly table: keyof typeof GOES_BY;
    /** The row's key, by column. */
    readonly key: Readonly<Record<string, string>>;
    readonly took: AuditAction;
    readonly undo: TakenOff;
    readonly entry: AuditEntry & Required<Pick<AuditEntry, "subject">>;
    readonly now: Date;
  },
): Promise<PutBack> {
  const { table, undo, entry, now } = given;
  const { column, noted } = GOES_BY[table];
  const keys = Object.values(given.key);
  const isIt = (first: number) => Object.keys(given.key).map((name, at) => `${name} = ?${String(first + at)}`);
  return putBackAsTaken(db, {
    update: db
      .prepare(
        `UPDATE ${table} SET ${column} = ?1, ${noted}
          WHERE ${column} = ?2 AND ${isIt(8).join(" AND ")}
            AND (?1 IS NULL OR EXISTS (SELECT 1 FROM audit_log WHERE subject_kind = ?5 AND subject_id = ?6 AND action = ?7
                   AND json_extract(detail, '$.from') = ?2 AND json_extract(detail, '$.was') = ?1))`,
      )
      .bind(
        undo.was,
        undo.from,
        now.toISOString(),
        entry.actor.id,
        entry.subject.kind,
        entry.subject.id,
        given.took,
        ...keys,
      ),
    stands: db
      .prepare(`SELECT ${column} IS ?1 AS same FROM ${table} WHERE ${isIt(2).join(" AND ")}`)
      .bind(undo.was, ...keys),
    entry,
    now,
  });
}
