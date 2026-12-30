// The audit log (migrations/0005_audit.sql, docs/decisions/0031-access-and-audit.md).
// An entry goes in one batch with the action it records, so both happen or
// neither: nothing audited happens unaudited, and nothing is recorded that did
// not happen. What only reads, an export or a photograph viewed, writes its
// entry first, and a failed write stops the read.
//
// Each call to the ops console is recorded as it arrives by auditCall, with the
// member of staff behind it and whose record it opened, in src/http/audit.ts; and
// so is each change a signed-in client or technician makes, by auditSessionCall.

import type { Surface } from "../../config/environments.ts";

export { AUDIT_ACTIONS, type AuditAction } from "./audit-actions.ts";
import type { AuditAction } from "./audit-actions.ts";

export type AuditActor = {
  readonly kind: "staff" | "service" | "client" | "technician" | "system";
  readonly id: string;
};

/** Who writes a change, for which request, and when: what each change's audit entry names. */
export interface Written {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/** A change made in the console: its audit entry, naming the record it changed, with IDs, counts and codes. */
export function opsEntry(
  written: Written,
  action: AuditAction,
  subject: { readonly kind: string; readonly id: string },
  detail: AuditEntry["detail"] = {},
): AuditEntry & Required<Pick<AuditEntry, "subject">> {
  return { surface: "ops", actor: written.actor, action, subject, requestId: written.requestId, detail };
}

export interface AuditEntry {
  readonly surface: Surface;
  readonly actor: AuditActor;
  readonly action: AuditAction;
  readonly subject?: { readonly kind: string; readonly id: string };
  readonly requestId: string | null;
  /** IDs, counts and codes, and what a deleted record was called. Never a person's name, a mobile number or an image. */
  readonly detail?: Readonly<Record<string, string | number | boolean | null>>;
}

const COLUMNS = "at, surface, actor_kind, actor, action, subject_kind, subject_id, request_id, detail";

function valuesOf(entry: AuditEntry, now: Date) {
  return [
    now.toISOString(),
    entry.surface,
    entry.actor.kind,
    entry.actor.id,
    entry.action,
    entry.subject?.kind ?? null,
    entry.subject?.id ?? null,
    entry.requestId,
    entry.detail === undefined ? null : JSON.stringify(entry.detail),
  ];
}

/** The entry as a statement, to run in one batch with the action it records: both happen, or neither. */
export function auditStatement(db: D1Database, entry: AuditEntry, now: Date): D1PreparedStatement {
  return db
    .prepare(`INSERT INTO audit_log (${COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`)
    .bind(...valuesOf(entry, now));
}

/**
 * The entry for a change earlier in the same batch that may change nothing, as a transfer another request settled
 * first: written only while `condition`, an SQL test whose placeholders start at ?10 and take `binds`, holds.
 */
export function auditStatementWhen(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  condition: { readonly sql: string; readonly binds: readonly (string | number | null)[] },
): D1PreparedStatement {
  return db
    .prepare(`INSERT INTO audit_log (${COLUMNS}) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE ${condition.sql}`)
    .bind(...valuesOf(entry, now), ...condition.binds);
}

/**
 * The entry for a change of several rows, its detail worked out of the rows themselves: `rows` selects them, its
 * placeholders from ?10 taking `binds`, and `detail` is what json_set adds. Written only where there are any.
 */
export function auditStatementOver(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  over: { readonly rows: string; readonly detail: string; readonly binds: readonly (string | null)[] },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, json_set(?9, ${over.detail}) FROM (${over.rows}) HAVING COUNT(*) > 0`,
    )
    .bind(...valuesOf(entry, now), ...over.binds);
}

/**
 * The entry for an insert earlier in the same batch that may write nothing, as
 * one that skips a duplicate, or a stock count whose place moved since it was
 * read, does: it is written only if that insert's row, `id` in `table`, is there.
 */
export function auditStatementIfWritten(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  written: {
    readonly table:
      | "grievances"
      | "consents"
      | "count_tasks"
      | "referral_attributions"
      | "stock_movements"
      | "task_closures"
      | "no_show_disputes"
      | "hair_profiles"
      | "staff_notes"
      | "client_alerts"
      | "lead_contacts"
      | "discount_code_uses"
      | "partner_payouts"
      | "slot_times"
      | "technicians"
      | "step_send_backs"
      | "visit_changes";
    readonly id: string;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE EXISTS (SELECT 1 FROM ${written.table} WHERE id = ?10)`,
    )
    .bind(...valuesOf(entry, now), written.id);
}

/**
 * The entry for a delete earlier in the same batch that may delete nothing, as one refused because something came to
 * depend on the row: it is written only if the row, `column` = `value` in `table`, is gone.
 */
export function auditStatementIfDeleted(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  deleted:
    | {
        readonly table:
          "technicians" | "discount_codes" | "partner_payouts" | "slot_times" | "qc_points" | "campaign_links";
        readonly column: "id";
        readonly value: string;
      }
    | { readonly table: "staff"; readonly column: "email"; readonly value: string }
    | { readonly table: "consumables"; readonly column: "code"; readonly value: string }
    | { readonly table: "cities" | "zones"; readonly column: "name"; readonly value: string }
    | { readonly table: "serviceable_pincodes"; readonly column: "pincode"; readonly value: string },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
       WHERE NOT EXISTS (SELECT 1 FROM ${deleted.table} WHERE ${deleted.column} = ?10)`,
    )
    .bind(...valuesOf(entry, now), deleted.value);
}

/**
 * The entry for a cohort's sends inserted earlier in the same batch, each of which may write nothing, as one held back
 * by the same send confirmed a moment before: its detail's `sent` counts those of `sendIds` that are there, and a send
 * that wrote none has no entry.
 */
export function auditStatementCountingSends(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  sendIds: readonly string[],
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
         json_set(?9, '$.sent', (SELECT COUNT(*) FROM cohort_sends WHERE id IN (SELECT value FROM json_each(?10))))
       WHERE EXISTS (SELECT 1 FROM cohort_sends WHERE id IN (SELECT value FROM json_each(?10)))`,
    )
    .bind(...valuesOf(entry, now), JSON.stringify(sendIds));
}

/** A launch's entry, which counts the alerts its batch queued, of those with these IDs. */
export const auditStatementCountingAlerts = (
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  messageIds: readonly string[],
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, json_set(COALESCE(?9, '{}'), '$.alerts',
         (SELECT COUNT(*) FROM outbound_messages WHERE id IN (SELECT value FROM json_each(?10))))`,
    )
    .bind(...valuesOf(entry, now), JSON.stringify(messageIds));

/** A ruling made once, as this request made it: the row it ruled on, and the ruling ID it wrote there. */
export interface RulingClaim {
  readonly table: "no_show_cases" | "no_show_disputes";
  readonly id: string;
  readonly rulingId: string;
}

/**
 * The entry for a ruling made once earlier in the same batch: written only if it is this request's ruling
 * (src/domain/no-shows/ruling-claims.ts).
 */
export function auditStatementIfRuled(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  ruled: RulingClaim,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
       WHERE EXISTS (SELECT 1 FROM ${ruled.table} WHERE id = ?10 AND ruling_id = ?11)`,
    )
    .bind(...valuesOf(entry, now), ruled.id, ruled.rulingId);
}

/**
 * The entry for a row stamped earlier in the same batch, by a statement that stamps nothing when another request
 * stamped it a moment before: written only if the row carries this entry's own time. A discount code switched off,
 * a use taken off its booking, or a task written by hand marked done.
 */
export function auditStatementIfStamped(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  stamped:
    | { readonly table: "discount_codes"; readonly column: "switched_off_at"; readonly id: string }
    | { readonly table: "discount_code_uses"; readonly column: "removed_at"; readonly id: string }
    | { readonly table: "referral_attributions"; readonly column: "updated_at"; readonly id: string }
    | { readonly table: "staff_tasks"; readonly column: "done_at"; readonly id: string },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
       WHERE EXISTS (SELECT 1 FROM ${stamped.table} WHERE id = ?10 AND ${stamped.column} = ?1)`,
    )
    .bind(...valuesOf(entry, now), stamped.id);
}

/**
 * The entry for a visit closed by hand earlier in the same batch, by a statement that writes nothing when the visit was
 * closed a moment before: written only if its visits row is this close's, by this entry's actor at this entry's time.
 */
export function auditStatementIfClosed(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  appointmentId: string,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
       WHERE EXISTS (SELECT 1 FROM visit_outcomes WHERE appointment_id = ?10 AND closed_by = ?4 AND updated_at = ?1)`,
    )
    .bind(...valuesOf(entry, now), appointmentId);
}

/**
 * The entry, unless its actor wrote one with the same action, subject and detail after `since`: a board polling, or a
 * record opened again and again, is one entry for the stretch.
 */
export function auditStatementUnlessRepeated(
  db: D1Database,
  entry: AuditEntry,
  now: Date,
  since: Date,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (${COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
       WHERE NOT EXISTS (
         SELECT 1 FROM audit_log
         WHERE actor_kind = ?3 AND actor = ?4 AND at > ?10 AND action = ?5 AND subject_id IS ?7 AND detail IS ?9
       )`,
    )
    .bind(...valuesOf(entry, now), since.toISOString());
}

export async function recordAudit(db: D1Database, entry: AuditEntry, now: Date): Promise<void> {
  await auditStatement(db, entry, now).run();
}
