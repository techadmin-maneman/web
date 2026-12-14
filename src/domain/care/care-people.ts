// Each client's named Care person (docs/decisions/0131-care-people.md): the Care team are the active staff holding a
// Care role nationally (src/policy/roles.ts CARE_ROLES); a client is given, at their first chat, the one with the
// fewest clients, and a Customer Care manager can move a client to another. Each move is audited.

import { CARE_ROLES } from "../../policy/roles.ts";
import { fittedSql } from "../clients/fitted.ts";
import { GROWTH_IS_STAFFED, leadSql } from "../clients/leads.ts";
import { notAClientSql } from "../clients/not-a-client.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";

/** That the person at `email` is on the Care team: holds a Care role, given nationally (CARE_ROLES). */
export const onCareTeam = (email: string): string =>
  `EXISTS (SELECT 1 FROM staff_roles care WHERE care.email = ${email} AND care.geography = 'national'
     AND (care.role IN (${CARE_ROLES.map((role) => `'${role}'`).join(", ")}) OR EXISTS (SELECT 1 FROM role_levels l
       WHERE l.role_id = care.role AND l.area = 'clients_care' AND l.level IN ('act', 'manage'))))`;

/** The Care team, by e-mail: active staff holding a Care role nationally. */
const CARE_TEAM = `SELECT s.email FROM staff s WHERE s.active = 1 AND ${onCareTeam("s.email")}`;

export interface CareMember {
  readonly email: string;
  readonly clients: number;
}

/** The Care team, each with how many clients are theirs, the fewest first. */
export async function careTeam(db: D1Database): Promise<CareMember[]> {
  const { results } = await db
    .prepare(
      `SELECT t.email, (SELECT COUNT(*) FROM care_owners o WHERE o.email = t.email) AS clients
       FROM (${CARE_TEAM}) t ORDER BY clients, t.email`,
    )
    .all<CareMember>();
  return results;
}

/**
 * Gives a client with no Care person the Care team member with the fewest clients, as at their first chat. Nothing
 * where they have one already or are marked not a client, or the team is empty: their chats then wait for whoever is on
 * shift. Nor is a lead given one while there is a Growth team, who answer them (docs/decisions/0413-leads-for-growth.md):
 * they get theirs once they are fitted.
 */
export async function giveCarePerson(db: D1Database, personId: string, now: Date): Promise<void> {
  await carePersonStatement(db, personId, now).run();
}

/** The same, as a statement for a batch of the caller's, so it costs no round trip of its own. */
export const carePersonStatement = (db: D1Database, personId: string, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO care_owners (person_id, email, since, assigned_by)
       SELECT ?1, t.email, ?2, 'system' FROM (${CARE_TEAM}) t
       WHERE EXISTS (SELECT 1 FROM people p WHERE p.id = ?1 AND NOT ${notAClientSql("p")}
           AND NOT (${leadSql("p")} AND ${GROWTH_IS_STAFFED}))
       ORDER BY (SELECT COUNT(*) FROM care_owners o WHERE o.email = t.email), t.email LIMIT 1
       ON CONFLICT (person_id) DO NOTHING`,
    )
    .bind(personId, now.toISOString());

/** How many fitted clients one run gives a Care person. */
const GIVEN_PER_RUN = 50;

/**
 * Gives a Care person to each client fitted from the instant `since` who has none, as one Growth had until their first
 * fit has. How many were looked at.
 */
export async function careForTheFitted(
  db: D1Database,
  { since, now }: { readonly since: string; readonly now: Date },
): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT a.person_id FROM appointments a INDEXED BY appointments_by_window_start
         JOIN people p ON p.id = a.person_id
       WHERE a.window_start >= ?1 AND a.status = 'completed' AND a.deleted_at IS NULL AND p.erased_at IS NULL
         AND ${fittedSql("a.person_id")} AND NOT EXISTS (SELECT 1 FROM care_owners o WHERE o.person_id = a.person_id)
       LIMIT ${String(GIVEN_PER_RUN)}`,
    )
    .bind(since)
    .all<{ person_id: string }>();
  // One at a time: each given counts towards who has the fewest for the next.
  for (const { person_id: personId } of results) await giveCarePerson(db, personId, now);
  return results.length;
}

/** The first name a client knows their Care person by; null until they have one with a name. */
export async function careNameOf(db: D1Database, personId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT n.name FROM care_owners o JOIN care_names n ON n.email = o.email WHERE o.person_id = ?1")
    .bind(personId)
    .first<{ name: string }>();
  return row?.name ?? null;
}

/** The first name a member of the Care team is known by to clients, as a Customer Care manager sets it. */
export async function setCareName(
  db: D1Database,
  change: {
    readonly email: string;
    readonly name: string;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO care_names (email, name, set_by, set_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (email) DO UPDATE SET name = excluded.name, set_by = excluded.set_by, set_at = excluded.set_at`,
      )
      .bind(change.email, change.name, change.actor.id, change.now.toISOString()),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "care_name.set",
        subject: { kind: "staff", id: change.email },
        requestId: change.requestId,
        detail: { name: change.name },
      },
      change.now,
    ),
  ]);
}

/**
 * Moves every client of one member to another of the Care team, as a Customer Care manager does when someone leaves.
 * How many moved; refused where the one they go to is not on the team.
 */
export async function moveAllClients(
  db: D1Database,
  move: {
    readonly from: string;
    readonly to: string;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<number | "not_care"> {
  const member = await db.prepare(`SELECT email FROM (${CARE_TEAM}) WHERE email = ?1`).bind(move.to).first();
  if (member === null || move.from === move.to) return "not_care";
  const [moved] = await db.batch([
    db
      .prepare("UPDATE care_owners SET email = ?2, since = ?3, assigned_by = ?4 WHERE email = ?1 RETURNING person_id")
      .bind(move.from, move.to, move.now.toISOString(), move.actor.id),
  ]);
  const count = moved?.results.length ?? 0;
  if (count > 0) {
    await auditStatement(
      db,
      {
        surface: "ops",
        actor: move.actor,
        action: "care_person.move_all",
        subject: { kind: "staff", id: move.from },
        requestId: move.requestId,
        detail: { to: move.to, clients: count },
      },
      move.now,
    ).run();
  }
  return count;
}

/** Moves a client to another member of the Care team, as a Customer Care manager does. */
export async function moveCarePerson(
  db: D1Database,
  move: {
    readonly personId: string;
    readonly email: string;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<"moved" | "not_found" | "not_care"> {
  const person = await db
    .prepare("SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL")
    .bind(move.personId)
    .first();
  if (person === null) return "not_found";
  const member = await db.prepare(`SELECT email FROM (${CARE_TEAM}) WHERE email = ?1`).bind(move.email).first();
  if (member === null) return "not_care";
  const at = move.now.toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO care_owners (person_id, email, since, assigned_by) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (person_id) DO UPDATE SET email = excluded.email, since = excluded.since,
           assigned_by = excluded.assigned_by`,
      )
      .bind(move.personId, move.email, at, move.actor.id),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: move.actor,
        action: "care_person.move",
        subject: { kind: "person", id: move.personId },
        requestId: move.requestId,
        detail: { to: move.email },
      },
      move.now,
    ),
  ]);
  return "moved";
}
