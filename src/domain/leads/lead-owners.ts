// Each lead's owner in Growth (docs/decisions/0413-leads-for-growth.md): a lead is given, within a minute of reaching us,
// the one of the team with the fewest leads still open, and a Growth manager can move a lead to another, audited. With nobody on
// the team a lead waits for an owner, and Care answer it meanwhile.

import { leadSql, onGrowthTeam } from "../clients/leads.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";

/** The Growth team, by e-mail: active staff holding a Growth role nationally. */
const GROWTH_TEAM = `SELECT s.email FROM staff s WHERE s.active = 1 AND ${onGrowthTeam("s.email")}`;

/** How many leads still open the member of staff at `email` has. */
const OPEN_LEADS = (email: string): string => `(SELECT COUNT(*) FROM lead_owners o JOIN people p ON p.id = o.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = o.person_id
   WHERE o.email = ${email} AND pa.lost_reason IS NULL AND ${leadSql("p")})`;

/** The same alone, for a lead to be moved to one of them. */
export async function growthEmails(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare(`${GROWTH_TEAM} ORDER BY s.email`).all<{ email: string }>();
  return results.map(({ email }) => email);
}

export interface GrowthMember {
  readonly email: string;
  readonly leads: number;
}

/** The Growth team, each with how many leads they have open, the fewest first. */
export async function growthTeam(db: D1Database): Promise<GrowthMember[]> {
  const { results } = await db
    .prepare(`SELECT t.email, ${OPEN_LEADS("t.email")} AS leads FROM (${GROWTH_TEAM}) t ORDER BY leads, t.email`)
    .all<GrowthMember>();
  return results;
}

/** How many leads one run gives an owner. */
const GIVEN_PER_RUN = 25;

/**
 * Gives each lead still without an owner the member of the Growth team with the fewest open, the one who has waited
 * longest first. One fitted, erased or marked not a client since waits for none. How many were given.
 */
export async function giveLeadOwners(db: D1Database, now: Date): Promise<number> {
  const { results: waiting } = await db
    .prepare(
      `SELECT person_id FROM lead_owners INDEXED BY lead_owners_to_give WHERE email IS NULL ORDER BY since LIMIT ?1`,
    )
    .bind(GIVEN_PER_RUN)
    .all<{ person_id: string }>();
  if (waiting.length === 0) return 0;
  const team = await growthTeam(db);
  if (team.length === 0) return 0;
  const at = now.toISOString();
  // Counted here, as each lead given makes its owner's share one more for the next.
  const shares = team.map((member) => ({ email: member.email, leads: member.leads }));
  const writes = waiting.map(({ person_id: personId }) => {
    const [next] = shares.sort((one, other) => one.leads - other.leads || one.email.localeCompare(other.email));
    if (next !== undefined) next.leads += 1;
    return db
      .prepare(
        `UPDATE lead_owners SET email = ?2, since = ?3, assigned_by = 'system'
         WHERE person_id = ?1 AND email IS NULL AND EXISTS (SELECT 1 FROM people p WHERE p.id = ?1 AND ${leadSql("p")})`,
      )
      .bind(personId, next?.email ?? null, at);
  });
  // Whoever is no lead any more has nothing to wait for.
  const gone = db
    .prepare(
      `DELETE FROM lead_owners WHERE email IS NULL AND person_id IN (SELECT value FROM json_each(?1))
         AND NOT EXISTS (SELECT 1 FROM people p WHERE p.id = lead_owners.person_id AND ${leadSql("p")})`,
    )
    .bind(JSON.stringify(waiting.map(({ person_id: personId }) => personId)));
  const results = await db.batch([...writes, gone]);
  return results.slice(0, -1).reduce((given, result) => given + result.meta.changes, 0);
}

/**
 * The leads of whoever on the Staff list is in Growth no more, the role taken or they themselves switched off, wait for
 * another owner; one deleted lets go of theirs as they are (leadsOfTheDeleted). How many were let go.
 */
export async function leadsLeftBehind(db: D1Database, now: Date): Promise<number> {
  const left = await db
    .prepare(
      `UPDATE lead_owners SET email = NULL, since = ?1, assigned_by = 'system'
       WHERE email IN (SELECT s.email FROM staff s WHERE s.active = 0 OR NOT ${onGrowthTeam("s.email")})`,
    )
    .bind(now.toISOString())
    .run();
  return left.meta.changes;
}

/** The leads of someone deleted from the Staff list wait for another owner, for the batch that deletes them. */
export const leadsOfTheDeleted = (db: D1Database, email: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE lead_owners SET email = NULL, since = ?2, assigned_by = 'system'
       WHERE email = ?1 AND NOT EXISTS (SELECT 1 FROM staff WHERE email = ?1)`,
    )
    .bind(email, at);

/**
 * Moves a lead to another of the Growth team. "not_on_team" for anyone else; "not_a_lead" for a client, or someone
 * marked not a client.
 */
export async function moveLead(
  db: D1Database,
  move: {
    readonly personId: string;
    readonly email: string;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<"moved" | "not_on_team" | "not_a_lead"> {
  const { personId, email, now } = move;
  const asked = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM (${GROWTH_TEAM}) t WHERE t.email = ?2) AS on_team,
         EXISTS (SELECT 1 FROM people p WHERE p.id = ?1 AND ${leadSql("p")}) AS lead,
         (SELECT email FROM lead_owners WHERE person_id = ?1) AS was`,
    )
    .bind(personId, email)
    .first<{ on_team: number; lead: number; was: string | null }>();
  if (asked?.lead !== 1) return "not_a_lead";
  if (asked.on_team !== 1) return "not_on_team";
  if (asked.was === email) return "moved";
  await db.batch([
    db
      .prepare(
        `INSERT INTO lead_owners (person_id, email, since, assigned_by) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (person_id) DO UPDATE SET email = excluded.email, since = excluded.since,
           assigned_by = excluded.assigned_by`,
      )
      .bind(personId, email, now.toISOString(), move.actor.id),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: move.actor,
        action: "lead.owner",
        subject: { kind: "person", id: personId },
        requestId: move.requestId,
        detail: { from: asked.was, to: email },
      },
      now,
    ),
  ]);
  return "moved";
}
