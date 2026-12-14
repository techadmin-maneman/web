// A contact with a lead, as staff log it (docs/decisions/0413-leads-for-growth.md): how, what came of it, a note, and when
// they are contacted next. What it told us of them, their patch, their city, that they are lost, is written with it by
// the route (src/routes/ops/leads.ts), each in its own place.

import type { ContactOutcome, ContactWay } from "../../policy/leads.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";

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

const followUpStatement = (
  db: D1Database,
  next: { readonly personId: string; readonly at: string; readonly why: "contact" | "try_again"; readonly by: string },
  now: Date,
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (person_id) DO UPDATE SET at = excluded.at, why = excluded.why, set_by = excluded.set_by,
         set_at = excluded.set_at`,
    )
    .bind(next.personId, next.at, next.why, next.by, now.toISOString());

/** No follow-up any more, as one is lost, or a contact is logged with none. */
export const noFollowUp = (db: D1Database, personId: string): D1PreparedStatement =>
  db.prepare("DELETE FROM lead_follow_ups WHERE person_id = ?1").bind(personId);

/** The contact, with its follow-up in place of the one before and its audit entry, for a batch of the caller's. */
export const contactStatements = (db: D1Database, contact: Contact): D1PreparedStatement[] => {
  const { personId, way, outcome, note, followUpAt, actor, now } = contact;
  const next = (): D1PreparedStatement[] => {
    if (followUpAt === "as_set") return [];
    if (followUpAt === null) return [noFollowUp(db, personId)];
    return [followUpStatement(db, { personId, at: followUpAt.toISOString(), why: "contact", by: actor.id }, now)];
  };
  return [
    db
      .prepare(
        `INSERT INTO lead_contacts (id, person_id, way, outcome, note, logged_by, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(crypto.randomUUID(), personId, way, outcome, note, actor.id, now.toISOString()),
    ...next(),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "lead.contact",
        subject: { kind: "person", id: personId },
        requestId: contact.requestId,
        detail: { way, outcome, follow_up: followUpAt instanceof Date },
      },
      now,
    ),
  ];
};

/** One lead's next contact, as staff set it; null for none. */
export const followUpOf = (
  db: D1Database,
  personId: string,
): Promise<{ readonly at: string; readonly why: "contact" | "try_again" } | null> =>
  db.prepare("SELECT at, why FROM lead_follow_ups WHERE person_id = ?1").bind(personId).first();

/** A lead lost until today is open again, to be contacted this morning, for the cron's batch. */
export const tryAgainStatements = (
  db: D1Database,
  lead: { readonly personId: string; readonly at: string },
  now: Date,
): D1PreparedStatement[] => [
  db
    .prepare(
      `UPDATE person_attribution SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         lost_no_contact = 0, updated_at = ?2 WHERE person_id = ?1`,
    )
    .bind(lead.personId, now.toISOString()),
  followUpStatement(db, { ...lead, why: "try_again", by: "system" }, now),
];
