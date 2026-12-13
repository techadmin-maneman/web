// The name a booking needs (docs/decisions/0396-whoever-writes-is-a-lead.md): someone who wrote to us may have given
// none, so staff type it as they book for them. It becomes theirs in the write that makes the booking stand, so a
// booking refused keeps nothing of it. Audited.

import { hasName } from "../../lib/person-name.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";

/** A name typed for a client who has none. */
export interface NameForBooking {
  readonly name: string;
  /** The writes that make it theirs, for the batch that confirms their hold or gives it its payment link. */
  readonly keptWith: (holdId: string) => D1PreparedStatement[];
}

/** That the person ?`person` has no name and the hold ?`hold` stands for them: confirmed, or its link made. */
const standsForNameless = (person: number, hold: number): string =>
  `EXISTS (SELECT 1 FROM slot_holds h JOIN people p ON p.id = h.person_id
     WHERE h.id = ?${String(hold)} AND p.id = ?${String(person)} AND p.name = ''
       AND (h.confirmed_at IS NOT NULL OR h.payment_link_id IS NOT NULL))`;

/**
 * What a booking does about the client's name: "missing" where they have none and none was typed; null where theirs is
 * on record, which nothing typed replaces; else the one typed, to keep with the booking.
 */
export async function nameForBooking(
  db: D1Database,
  typed: Written & { readonly personId: string; readonly name: string | undefined },
): Promise<NameForBooking | "missing" | null> {
  const { personId, name } = typed;
  const held = await db.prepare("SELECT name FROM people WHERE id = ?1").bind(personId).first<string>("name");
  if (held === null || hasName(held)) return null;
  if (name === undefined) return "missing";
  return {
    name,
    keptWith: (holdId) => [
      auditStatementWhen(db, opsEntry(typed, "client.named", { kind: "person", id: personId }), typed.now, {
        sql: standsForNameless(10, 11),
        binds: [personId, holdId],
      }),
      db
        .prepare(`UPDATE people SET name = ?2, name_unproved = 0 WHERE id = ?1 AND ${standsForNameless(1, 3)}`)
        .bind(personId, name, holdId),
    ],
  };
}
