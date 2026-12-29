// Remedies (docs/decisions/0143-remedies.md): free service visits Customer Care give a client, with why. Within the
// limit ops set they are granted at once, a grant in the credit ledger; above it they await a Customer Care manager,
// who approves or declines, unless the one who gives them may approve them, whose giving is their approval
// (docs/decisions/0315-a-remedy-past-the-limit-given-by-one-who-may-approve-it.md). An approval leaves a note in the
// client's chat for their Care person to tell them. Each step is audited, never with Care's note; one given past the
// limit says so.

import { DAY_MS } from "../../lib/durations.ts";
import { instantsOf, type Days } from "../../lib/india-time.ts";
import { hasName } from "../../lib/person-name.ts";
import { withinLimit, type RemedyLimit, type RemedyReason } from "../../policy/remedies.ts";
import { grantCredits, grantCreditsIf } from "../money/credits.ts";
import { auditStatement, type AuditAction, type AuditActor, type AuditEntry } from "../platform/audit.ts";
import { auditIfChanged } from "../platform/put-back.ts";

interface Change {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

export interface Remedy {
  readonly id: string;
  /** Their number is there only where they have given no name, to name them by. */
  readonly person: { readonly id: string; readonly name: string; readonly mobile?: string };
  readonly visits: number;
  readonly reason: RemedyReason;
  readonly note: string | null;
  readonly given_by: string;
  readonly given_at: string;
  readonly state: "given" | "awaiting" | "declined";
}

const entryOf = (
  change: Change,
  remedy: { action: AuditAction; id: string; visits: number; pastLimit?: boolean },
): AuditEntry => ({
  surface: "ops",
  actor: change.actor,
  action: remedy.action,
  subject: { kind: "remedy", id: remedy.id },
  requestId: change.requestId,
  detail: remedy.pastLimit === true ? { visits: remedy.visits, past_limit: true } : { visits: remedy.visits },
});

/** Free visits given the client in the limit's days, awaiting ones aside. */
async function givenLately(db: D1Database, personId: string, limit: RemedyLimit, now: Date): Promise<number> {
  const since = new Date(now.getTime() - limit.days * DAY_MS).toISOString();
  const row = await db
    .prepare(
      "SELECT COALESCE(SUM(visits), 0) AS n FROM remedies WHERE person_id = ?1 AND state = 'given' AND given_at >= ?2",
    )
    .bind(personId, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Every remedy awaiting a manager, as the Tasks board reads its queues (src/domain/ops/tasks.ts). */
export const REMEDIES_AWAITING = `SELECT 'remedy_approval' AS "group", r.id AS id, r.person_id AS person_id,
     pe.name AS person_name, r.visits || ' ' || r.reason AS detail,
     json_object('visits', r.visits, 'reason', r.reason) AS facts, r.given_at AS since, NULL AS due_by, '' AS episode
  FROM remedies r JOIN people pe ON pe.id = r.person_id
 WHERE r.state = 'awaiting' AND pe.erased_at IS NULL`;

/**
 * Gives a client free visits: at once within the limit, or past it by one who may approve a remedy, whose giving is
 * its approval; else awaiting a manager. Null for no such client.
 */
export async function giveRemedy(
  db: D1Database,
  change: Change & {
    readonly personId: string;
    readonly visits: number;
    readonly reason: RemedyReason;
    readonly note: string;
    readonly limit: RemedyLimit;
    /** Whether the giver may approve a remedy past the limit themselves: a Care manager, or an admin. */
    readonly approves: boolean;
  },
): Promise<{ readonly id: string; readonly state: "given" | "awaiting" } | null> {
  const person = await db
    .prepare("SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL")
    .bind(change.personId)
    .first();
  if (person === null) return null;
  const within = withinLimit(change.visits, await givenLately(db, change.personId, change.limit, change.now));
  const given = within || change.approves;
  const id = crypto.randomUUID();
  const state = given ? "given" : "awaiting";
  // Past the limit, the giver's own approval is recorded as a manager's decision is.
  const decided = given && !within ? change.actor.id : null;
  await db.batch([
    db
      .prepare(
        `INSERT INTO remedies (id, person_id, visits, reason, note, given_by, given_at, state, decided_by, decided_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(
        id,
        change.personId,
        change.visits,
        change.reason,
        change.note,
        change.actor.id,
        change.now.toISOString(),
        state,
        decided,
        decided === null ? null : change.now.toISOString(),
      ),
    ...(given ? [grantCredits(db, grantOf({ id, personId: change.personId, visits: change.visits }, change.now))] : []),
    auditStatement(
      db,
      entryOf(change, {
        action: given ? "remedy.give" : "remedy.ask",
        id,
        visits: change.visits,
        pastLimit: decided !== null,
      }),
      change.now,
    ),
  ]);
  return { id, state };
}

const grantOf = (remedy: { id: string; personId: string; visits: number }, now: Date) =>
  ({ personId: remedy.personId, visits: remedy.visits, source: "ops", sourceId: remedy.id, now }) as const;

/** How many remedies a list holds. */
export const REMEDIES_SHOWN = 500;

/**
 * The remedies awaiting a manager, and those given or declined in the last 30 days, or the ones of the days asked; the
 * latest first. One more than a list holds where there are more.
 */
export async function listRemedies(db: D1Database, now: Date, days: Days): Promise<Remedy[]> {
  const asked = days.from !== undefined || days.to !== undefined;
  const { since, until } = instantsOf(days);
  const { results } = await db
    .prepare(
      `SELECT r.id, r.person_id, p.name, p.mobile_e164 AS mobile, r.visits, r.reason, r.note, r.given_by, r.given_at, r.state
       FROM remedies r JOIN people p ON p.id = r.person_id
       WHERE p.erased_at IS NULL AND ((?1 = 0 AND r.state = 'awaiting') OR (r.given_at >= ?2 AND r.given_at < ?3))
       ORDER BY r.state = 'awaiting' DESC, r.given_at DESC LIMIT ?4`,
    )
    .bind(
      asked ? 1 : 0,
      asked ? (since ?? "") : new Date(now.getTime() - 30 * DAY_MS).toISOString(),
      until ?? "9999",
      REMEDIES_SHOWN + 1,
    )
    .all<Omit<Remedy, "person"> & { person_id: string; name: string; mobile: string }>();
  return results.map(({ person_id: id, name, mobile, ...rest }) => ({
    ...rest,
    person: hasName(name) ? { id, name } : { id, name, mobile },
  }));
}

/**
 * A manager's answer to a remedy awaiting them: approved, granted and noted in the client's chat; or declined. False
 * for one not awaiting, one decided by somebody else a moment before included: nothing is then granted, noted or audited.
 */
export async function decideRemedy(
  db: D1Database,
  change: Change & { readonly id: string; readonly approve: boolean },
): Promise<boolean> {
  const remedy = await db
    .prepare("SELECT person_id, visits FROM remedies WHERE id = ?1 AND state = 'awaiting'")
    .bind(change.id)
    .first<{ person_id: string; visits: number }>();
  if (remedy === null) return false;
  const at = change.now.toISOString();
  const { id } = change;
  const given = { id, personId: remedy.person_id, visits: remedy.visits };
  const decidedHere = {
    sql: "EXISTS (SELECT 1 FROM remedies WHERE id = ?1 AND state = 'given' AND decided_by = ?2 AND decided_at = ?3)",
    values: [id, change.actor.id, at],
  };
  const [decided] = await db.batch([
    db
      .prepare("UPDATE remedies SET state = ?2, decided_by = ?3, decided_at = ?4 WHERE id = ?1 AND state = 'awaiting'")
      .bind(id, change.approve ? "given" : "declined", change.actor.id, at),
    auditIfChanged(
      db,
      entryOf(change, { action: change.approve ? "remedy.approve" : "remedy.decline", id, visits: remedy.visits }),
      change.now,
    ),
    ...(change.approve
      ? [
          grantCreditsIf(db, grantOf(given, change.now), decidedHere),
          // The client's Care person tells them, in their chat.
          db
            .prepare(
              `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
               SELECT ?4, id, 'note', ?2, ?5, ?3, ?3 FROM conversations WHERE person_id = ?6 AND ${decidedHere.sql}
               ORDER BY last_message_at DESC LIMIT 1`,
            )
            .bind(...decidedHere.values, crypto.randomUUID(), approvedNote(remedy.visits), remedy.person_id),
        ]
      : []),
  ]);
  return (decided?.meta.changes ?? 0) > 0;
}

/** The note an approval leaves in the client's chat, for their Care person. */
const approvedNote = (visits: number): string =>
  `Approved: ${String(visits)} free service ${visits === 1 ? "visit" : "visits"}, now on their account. Let them know.`;
