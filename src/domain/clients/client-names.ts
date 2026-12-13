// The name a booking needs (docs/decisions/0396-whoever-writes-is-a-lead.md): someone who wrote to us may have given
// none, so staff type it as they book for them. Audited.

import { hasName } from "../../lib/person-name.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { nameTyped } from "./people.ts";

/** Whether the client has a name: theirs on record, or the one now typed for them, which is kept. */
export async function isNamed(
  db: D1Database,
  typed: {
    readonly personId: string;
    readonly name: string | undefined;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<boolean> {
  const { personId, name, actor, requestId, now } = typed;
  const person = await db
    .prepare("SELECT name, mobile_e164 AS mobile FROM people WHERE id = ?1")
    .bind(personId)
    .first<{ name: string; mobile: string }>();
  if (person === null || hasName(person.name)) return true;
  if (name === undefined) return false;
  const subject = { kind: "person", id: personId } as const;
  await db.batch([
    nameTyped(db, { mobile: person.mobile, name, proved: true }),
    auditStatement(db, { surface: "ops", actor, action: "client.named", subject, requestId }, now),
  ]);
  return true;
}
