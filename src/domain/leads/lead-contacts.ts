// A contact with a lead, as staff log it (docs/decisions/0413-leads-for-growth.md): how, what came of it, a note, and when
// they are contacted next. What it told us of them, their patch, their city, that they are lost, is written with it by
// the route (src/routes/ops/leads.ts), each in its own place.

import type { ContactOutcome, ContactWay } from "../../policy/leads.ts";
import { auditStatementIfWritten, type AuditActor } from "../platform/audit.ts";

interface Contact {
  readonly personId: string;
  readonly way: ContactWay;
  readonly outcome: ContactOutcome;
  readonly note: string | null;
  /** When to contact them next; null for no follow-up, "as_set" to leave one already set, as a call they made us does. */
  readonly followUpAt: Date | null | "as_set";
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/** One a person: the follow-up before it goes, with why they were lost where they were tried again. */
const IN_PLACE_OF_THE_LAST = `ON CONFLICT (person_id) DO UPDATE SET at = excluded.at, why = excluded.why,
  set_by = excluded.set_by, set_at = excluded.set_at, lost_reason = excluded.lost_reason,
  lost_objection = excluded.lost_objection`;

const followUpStatement = (
  db: D1Database,
  next: { readonly personId: string; readonly at: string; readonly by: string },
  now: Date,
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at)
       SELECT id, ?2, 'contact', ?3, ?4 FROM people WHERE id = ?1 AND erased_at IS NULL ${IN_PLACE_OF_THE_LAST}`,
    )
    .bind(next.personId, next.at, next.by, now.toISOString());

/** No follow-up any more, as one is lost, or a contact is logged with none. */
export const noFollowUp = (db: D1Database, personId: string): D1PreparedStatement =>
  db.prepare("DELETE FROM lead_follow_ups WHERE person_id = ?1").bind(personId);

/**
 * The contact, with its follow-up in place of the one before and its audit entry, for a batch of the caller's; nothing
 * for someone erased meanwhile.
 */
export const contactStatements = (db: D1Database, contact: Contact): D1PreparedStatement[] => {
  const { personId, way, outcome, note, followUpAt, actor, now } = contact;
  const id = crypto.randomUUID();
  const next = (): D1PreparedStatement[] => {
    if (followUpAt === "as_set") return [];
    if (followUpAt === null) return [noFollowUp(db, personId)];
    return [followUpStatement(db, { personId, at: followUpAt.toISOString(), by: actor.id }, now)];
  };
  // The next follow-up overwrites this one, so the log keeps when it was for (src/domain/timeline/lead-lines.ts).
  const followUp = { follow_up_at: followUpAt instanceof Date ? followUpAt.toISOString() : null };
  return [
    db
      .prepare(
        `INSERT INTO lead_contacts (id, person_id, way, outcome, note, logged_by, at)
         SELECT ?1, id, ?3, ?4, ?5, ?6, ?7 FROM people WHERE id = ?2 AND erased_at IS NULL`,
      )
      .bind(id, personId, way, outcome, note, actor.id, now.toISOString()),
    ...next(),
    auditStatementIfWritten(
      db,
      {
        surface: "ops",
        actor,
        action: "lead.contact",
        subject: { kind: "person", id: personId },
        requestId: contact.requestId,
        detail: { way, outcome, follow_up: followUpAt instanceof Date, ...followUp },
      },
      now,
      { table: "lead_contacts", id },
    ),
  ];
};

/**
 * A lead lost until India's day `today` is open again, to be contacted this morning, with why they were lost, for the
 * cron's batch: the follow-up, then the loss cleared. Neither is written once staff have said otherwise since it was read.
 */
export const tryAgainStatements = (
  db: D1Database,
  lead: { readonly personId: string; readonly at: string; readonly today: string },
  now: Date,
): [followUp: D1PreparedStatement, opened: D1PreparedStatement] => [
  db
    .prepare(
      `INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at, lost_reason, lost_objection)
       SELECT person_id, ?2, 'try_again', 'system', ?3, lost_reason, lost_objection FROM person_attribution
        WHERE person_id = ?1 AND lost_try_on <= ?4 ${IN_PLACE_OF_THE_LAST}`,
    )
    .bind(lead.personId, lead.at, now.toISOString(), lead.today),
  db
    .prepare(
      `UPDATE person_attribution SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         updated_at = ?2 WHERE person_id = ?1 AND lost_try_on <= ?3 RETURNING person_id`,
    )
    .bind(lead.personId, now.toISOString(), lead.today),
];
