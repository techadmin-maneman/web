// Changing a client's mobile number: a code goes to both numbers, and the change waits for ops to confirm it and
// takes effect only then. Each number's code is its own challenge.

import type { PlacesReached } from "../../policy/access.ts";
import { DECISION_SHOWN_DAYS } from "../../policy/decision-reasons.ts";
import { CODE_TTL_MS, newLoginCode } from "../../policy/one-time-code.ts";
import { auditStatement, auditStatementWhen, type AuditEntry } from "../platform/audit.ts";
import { verifyCode, type Verification } from "../sign-in/login.ts";
import { createChallenge, type Challenge, type ChallengePurpose } from "../sign-in/one-time-codes.ts";
import { oweContactUpdate } from "./contact-updates.ts";
import { notAClientStatements } from "./not-a-client.ts";
import { signInWithSecond } from "./people.ts";
import { reachBinding, withinReach } from "./places.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { failedNotNullOn, failedUniqueOn } from "../../lib/d1-errors.ts";
import { revokeOthersStatement } from "../sign-in/sessions.ts";
import { goneNumberSql } from "../../lib/mobile.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

type NumberChangeState = "verifying" | "awaiting_ops" | "confirmed" | "rejected" | "withdrawn";
type WhichNumber = "old" | "new";

export interface NumberChange {
  readonly id: string;
  readonly personId: string;
  readonly newMobileE164: string;
  readonly state: NumberChangeState;
  readonly oldVerified: boolean;
  readonly newVerified: boolean;
  readonly createdAt: string;
  /** The session that asked; null for a change asked for before it was kept, or withdrawn from another. */
  readonly sessionId: string | null;
}

interface Row {
  id: string;
  person_id: string;
  new_mobile_e164: string;
  state: NumberChangeState;
  old_verified_at: string | null;
  new_verified_at: string | null;
  created_at: string;
  session_id: string | null;
}

const COLUMNS = "id, person_id, new_mobile_e164, state, old_verified_at, new_verified_at, created_at, session_id";

function changeOf(row: Row): NumberChange {
  return {
    id: row.id,
    personId: row.person_id,
    newMobileE164: row.new_mobile_e164,
    state: row.state,
    oldVerified: row.old_verified_at !== null,
    newVerified: row.new_verified_at !== null,
    createdAt: row.created_at,
    sessionId: row.session_id,
  };
}

const PURPOSE: Readonly<Record<WhichNumber, ChallengePurpose>> = {
  old: "number_change_old",
  new: "number_change_new",
};

/** The client's change still under way: its codes being entered, or waiting for ops. */
export async function openNumberChange(db: D1Database, personId: string): Promise<NumberChange | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM number_change_requests
       WHERE person_id = ?1 AND state IN ('verifying', 'awaiting_ops') ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(personId)
    .first<Row>();
  return row === null ? null : changeOf(row);
}

interface DecidedChange {
  readonly state: "confirmed" | "rejected";
  readonly newMobileE164: string;
  readonly decidedAt: string;
  /** Ops' reason, which the client is shown: given for a rejection, none for a confirmation. */
  readonly reason: string | null;
}

/**
 * The client's latest change ops decided, within DECISION_SHOWN_DAYS, so the profile can say what became of it
 * rather than let it vanish. The profile shows it only while no change is under way.
 */
export async function lastDecidedChange(db: D1Database, personId: string, now: Date): Promise<DecidedChange | null> {
  const since = new Date(now.getTime() - DECISION_SHOWN_DAYS * DAY_MS).toISOString();
  const row = await db
    .prepare(
      `SELECT state, new_mobile_e164, decided_at, reason FROM number_change_requests
       WHERE person_id = ?1 AND state IN ('confirmed', 'rejected') AND decided_at >= ?2
       ORDER BY decided_at DESC LIMIT 1`,
    )
    .bind(personId, since)
    .first<{ state: "confirmed" | "rejected"; new_mobile_e164: string; decided_at: string; reason: string | null }>();
  if (row === null) return null;
  return {
    state: row.state,
    newMobileE164: row.new_mobile_e164,
    decidedAt: row.decided_at,
    reason: row.state === "rejected" ? row.reason : null,
  };
}

async function findNumberChange(db: D1Database, id: string): Promise<NumberChange | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM number_change_requests WHERE id = ?1`).bind(id).first<Row>();
  return row === null ? null : changeOf(row);
}

interface StartedChange {
  readonly change: NumberChange;
  readonly codes: Readonly<Record<WhichNumber, { readonly challenge: Challenge; readonly code: string }>>;
}

/** Starts a change, withdrawing any the client had under way, with a code for each number. */
export async function startNumberChange(
  db: D1Database,
  options: {
    personId: string;
    /** The session asking, which a confirmed change leaves signed in. */
    sessionId: string;
    newMobileE164: string;
    pepper: string;
    /** The request's audit entry, written with the change it names (src/domain/platform/audit.ts). */
    audit: AuditEntry;
    now: Date;
    /** The code each number gets in place of a random one, where there is one (knownCode). */
    knownCodes?: { readonly old: string | null; readonly new: string | null };
  },
): Promise<StartedChange> {
  const id = crypto.randomUUID();
  const at = options.now.toISOString();
  await db.batch([
    auditStatement(db, { ...options.audit, subject: { kind: "number_change", id } }, options.now),
    db
      .prepare(
        `UPDATE number_change_requests SET state = 'withdrawn', decided_at = ?2
         WHERE person_id = ?1 AND state IN ('verifying', 'awaiting_ops')`,
      )
      .bind(options.personId, at),
    db
      .prepare(
        `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, session_id)
         VALUES (?1, ?2, ?3, ?4, 'verifying', ?5)`,
      )
      .bind(id, options.personId, at, options.newMobileE164, options.sessionId),
  ]);

  const codeFor = async (which: WhichNumber) => {
    const code = options.knownCodes?.[which] ?? newLoginCode();
    const challenge = await createChallenge(db, {
      holder: "person",
      holderId: options.personId,
      code,
      pepper: options.pepper,
      now: options.now,
      purpose: PURPOSE[which],
      numberChangeId: id,
    });
    return { challenge, code };
  };
  const change = await findNumberChange(db, id);
  if (change === null) throw new Error("number change not written");
  return { change, codes: { old: await codeFor("old"), new: await codeFor("new") } };
}

/** The client's change under way, or else the last they withdrew. */
const openOrWithdrawn = (db: D1Database, personId: string): Promise<string | null> =>
  db
    .prepare(
      `SELECT id FROM number_change_requests WHERE person_id = ?1 AND state IN ('verifying', 'awaiting_ops', 'withdrawn')
       ORDER BY rowid DESC LIMIT 1`,
    )
    .bind(personId)
    .first<string>("id");

/**
 * The client withdraws the change they have under way, before ops decide it: the one named, or, with none named, whichever
 * it is. Whether it stands withdrawn, by this or before: not where ops have decided it. Withdrawn from any session but
 * the one that asked, first or after it, it is final: the row forgets who asked, and nobody can put it back.
 */
export async function withdrawNumberChange(
  db: D1Database,
  options: { id: string | undefined; personId: string; sessionId: string; audit: AuditEntry; now: Date },
): Promise<boolean> {
  const { personId, sessionId, now } = options;
  const id = options.id ?? (await openOrWithdrawn(db, personId));
  if (id === null) return true;
  const isOpen = (of: string, person: string) =>
    `EXISTS (SELECT 1 FROM number_change_requests
       WHERE id = ${of} AND person_id = ${person} AND state IN ('verifying', 'awaiting_ops'))`;
  // The entry first, while the change is still under way.
  await db.batch([
    auditStatementWhen(db, { ...options.audit, subject: { kind: "number_change", id } }, now, {
      sql: isOpen("?10", "?11"),
      binds: [id, personId],
    }),
    db
      .prepare(
        `UPDATE number_change_requests SET state = 'withdrawn', decided_at = ?3
         WHERE id = ?1 AND ${isOpen("?1", "?2")}`,
      )
      .bind(id, personId, now.toISOString()),
    db
      .prepare(
        `UPDATE number_change_requests SET session_id = NULL
         WHERE id = ?1 AND person_id = ?2 AND state = 'withdrawn' AND session_id <> ?3`,
      )
      .bind(id, personId, sessionId),
  ]);
  return isWithdrawn(db, id, personId);
}

/** Whether change `id` is this client's and stands withdrawn. */
async function isWithdrawn(db: D1Database, id: string, personId: string): Promise<boolean> {
  const found = await db
    .prepare("SELECT 1 AS found FROM number_change_requests WHERE id = ?1 AND person_id = ?2 AND state = 'withdrawn'")
    .bind(id, personId)
    .first<number>("found");
  return found !== null;
}

/**
 * Whether change `id` is one `person` asked for and withdrew in this very `session`, with none asked for since, that can
 * go on: both numbers proven and withdrawn after `since`, or its codes still good, begun after it. Another device signed
 * in to the account may not bring back what the client stopped. Rows are kept in the order they were asked.
 */
const backInReach = (id: string, person: string, since: string, session: string) =>
  `EXISTS (SELECT 1 FROM number_change_requests r WHERE r.id = ${id} AND r.person_id = ${person} AND r.state = 'withdrawn'
     AND r.session_id = ${session}
     AND ((r.old_verified_at IS NOT NULL AND r.new_verified_at IS NOT NULL AND r.decided_at > ${since}) OR r.created_at > ${since})
     AND NOT EXISTS (SELECT 1 FROM number_change_requests n WHERE n.person_id = r.person_id AND n.rowid > r.rowid))`;

/**
 * The client's own change, withdrawn, under way again where it was. Refused where they had not withdrawn it (not_found),
 * or have begun another since, asked for it or withdrew it on another device, withdrew it too long ago, or its codes have
 * run out (not_changeable).
 */
export async function restoreNumberChange(
  db: D1Database,
  options: { id: string; personId: string; sessionId: string; audit: AuditEntry; now: Date },
): Promise<"restored" | "not_found" | "not_changeable"> {
  const { id, personId, sessionId, now } = options;
  const since = new Date(now.getTime() - CODE_TTL_MS).toISOString();
  // The entry first, while the change still stands withdrawn: a second try finds it under way and writes neither.
  const [, restored] = await db.batch([
    auditStatementWhen(db, { ...options.audit, subject: { kind: "number_change", id } }, now, {
      sql: backInReach("?10", "?11", "?12", "?13"),
      binds: [id, personId, since, sessionId],
    }),
    db
      .prepare(
        `UPDATE number_change_requests SET decided_at = NULL, state =
           CASE WHEN old_verified_at IS NOT NULL AND new_verified_at IS NOT NULL THEN 'awaiting_ops' ELSE 'verifying' END
         WHERE id = ?1 AND ${backInReach("?1", "?2", "?3", "?4")}`,
      )
      .bind(id, personId, since, sessionId),
  ]);
  if (restored?.meta.changes === 1) return "restored";
  return (await isWithdrawn(db, id, personId)) ? "not_changeable" : "not_found";
}

/**
 * Checks one number's code. Once both numbers are proven, the change waits
 * for ops. A code for a change that is no longer being verified is closed.
 */
export async function verifyNumberChange(
  db: D1Database,
  options: { change: NumberChange; which: WhichNumber; code: string; pepper: string; now: Date },
): Promise<{ verification: Verification; change: NumberChange }> {
  const { change, which } = options;
  const challengeId =
    change.state === "verifying"
      ? await db
          .prepare(
            `SELECT id FROM otp_challenges WHERE number_change_id = ?1 AND purpose = ?2
             ORDER BY created_at DESC LIMIT 1`,
          )
          .bind(change.id, PURPOSE[which])
          .first<string>("id")
      : null;
  if (challengeId === null) return { verification: { outcome: "closed" }, change };

  const verification = await verifyCode(db, {
    challengeId,
    code: options.code,
    pepper: options.pepper,
    now: options.now,
    purpose: PURPOSE[which],
  });
  if (verification.outcome === "verified") {
    // Proven now, and the other number proven already: over to ops.
    const [proven, other] =
      which === "old" ? ["old_verified_at", "new_verified_at"] : ["new_verified_at", "old_verified_at"];
    await db
      .prepare(
        `UPDATE number_change_requests SET ${proven} = ?2,
           state = CASE WHEN ${other} IS NOT NULL THEN 'awaiting_ops' ELSE state END
         WHERE id = ?1 AND state = 'verifying'`,
      )
      .bind(change.id, options.now.toISOString())
      .run();
  }
  return { verification, change: (await findNumberChange(db, change.id)) ?? change };
}

/** Another record holding the new number, as the decision finds it: one that never became a client gives it up. */
export interface NumberHolder {
  readonly name: string;
  readonly neverAClient: boolean;
}

/** Whether the record ?1 never became a client: no visit, and nothing booked or being booked. */
const NEVER_A_CLIENT = (person: string) =>
  `(${person}.client_since IS NULL AND NOT EXISTS (
     SELECT 1 FROM slot_holds h WHERE h.person_id = ${person}.id AND h.state = 'held'))`;

/**
 * The changes waiting for ops in the places reached, oldest first, as Tasks counts them: none of an erased client's.
 * Each names any other record holding the new number, which confirming takes it from or is refused by.
 */
export async function changesAwaitingOps(
  db: D1Database,
  reached: PlacesReached,
): Promise<(NumberChange & { oldMobileE164: string; newNumberHeldBy: NumberHolder | null })[]> {
  const rows = await db
    .prepare(
      `SELECT r.id, r.person_id, r.new_mobile_e164, r.state, r.old_verified_at, r.new_verified_at, r.created_at, r.session_id,
         p.mobile_e164 AS old_mobile_e164, o.id AS holder_id, o.name AS holder_name,
         (${NEVER_A_CLIENT("o")} AND o.mobile_e164 = r.new_mobile_e164) AS holder_never_a_client
       FROM number_change_requests r JOIN people p ON p.id = r.person_id
       LEFT JOIN people o ON o.id = ${personOfNumberSql("r.new_mobile_e164")} AND o.id != r.person_id
       WHERE r.state = 'awaiting_ops' AND p.erased_at IS NULL AND ${withinReach("number_change", "r", "?1")}
       ORDER BY r.created_at`,
    )
    .bind(reachBinding(reached))
    .all<
      Row & {
        old_mobile_e164: string;
        holder_id: string | null;
        holder_name: string | null;
        holder_never_a_client: number;
      }
    >();
  return rows.results.map((row) => ({
    ...changeOf(row),
    oldMobileE164: row.old_mobile_e164,
    newNumberHeldBy:
      row.holder_id === null ? null : { name: row.holder_name ?? "", neverAClient: row.holder_never_a_client === 1 },
  }));
}

type Decision = "confirm" | "reject";

/**
 * Ops' decision. Confirming moves the person to the new number, unless
 * another client already holds it, and keeps the number it replaced, which the
 * referral fraud rules compare (src/domain/referrals/referral-grants.ts). It signs out
 * every session of theirs but the one that asked, so a phone that went with the
 * old number is signed in no longer. Only a change waiting for ops can be
 * decided: one withdrawn, replaced or erased as they decide leaves nothing of the decision written. The caller sends a confirmed number on to the client's Books
 * customer and the CRM lead.
 *
 * A second number of another client's (docs/decisions/0397-merging-two-clients.md) is in use as their own is.
 *
 * A record that holds the new number but never became a client, with a try-on or a waitlist entry and nothing
 * booked, gives the number up, since the client has proved it is now theirs. That record keeps what it holds, has no
 * number, here or in the CRM, is signed out, and is sent nothing more. One who only ever wrote to us from it is
 * then no one's lead (./not-a-client.ts). One with a second number signs in with that from then on, a lead as before.
 *
 * `alongside` is what else moves with a number confirmed, written in its batch while the client still has the old one.
 */
export async function decideNumberChange(
  db: D1Database,
  options: {
    id: string;
    decision: Decision;
    staff: string;
    reason: string | null;
    audit: AuditEntry;
    alongside: (change: Pick<NumberChange, "personId" | "newMobileE164">) => readonly D1PreparedStatement[];
    now: Date;
  },
): Promise<{ readonly personId: string } | "not_waiting" | "number_in_use"> {
  const change = await findNumberChange(db, options.id);
  if (change?.state !== "awaiting_ops") return "not_waiting";

  const at = options.now.toISOString();
  const decide = db
    .prepare(
      "UPDATE number_change_requests SET state = ?2, decided_at = ?3, decided_by = ?4, reason = ?5 WHERE id = ?1",
    )
    .bind(change.id, options.decision === "confirm" ? "confirmed" : "rejected", at, options.staff, options.reason);
  // The decision's audit entry goes in the same batch as the decision (src/domain/platform/audit.ts).
  const audit = auditStatement(db, options.audit, options.now);
  const decided = { personId: change.personId };
  if (options.decision === "reject") return (await notWritten(db, change, [decide, audit])) ?? decided;

  const holder = await db
    .prepare(
      `SELECT id, (${NEVER_A_CLIENT("people")} AND mobile_e164 = ?1) AS never_a_client,
         EXISTS (SELECT 1 FROM second_numbers s WHERE s.person_id = people.id) AS has_second FROM people
       WHERE id = ${personOfNumberSql("?1")} AND id != ?2`,
    )
    .bind(change.newMobileE164, change.personId)
    .first<Holder>();
  if (holder !== null && holder.never_a_client !== 1) return "number_in_use";
  const client = { kind: "client", id: change.personId } as const;
  const released = holder === null ? [] : releaseNumber(db, holder, options);
  const decision = holder === null ? audit : auditStatement(db, releasedIn(options.audit, holder.id), options.now);
  return (
    (await notWritten(db, change, [
      ...released,
      decide,
      // Read before the next statements move the person off the one, and make the other second no more.
      db
        .prepare(
          `UPDATE number_change_requests SET replaced_mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = ?2),
             was_second = EXISTS (SELECT 1 FROM second_numbers s WHERE s.person_id = ?2 AND s.mobile_e164 = new_mobile_e164)
           WHERE id = ?1`,
        )
        .bind(change.id, change.personId),
      ...options.alongside(change),
      // After the chats, which go by the mark left on the record that gave the number up.
      ...(holder === null ? [] : signInWithSecond(db, holder.id)),
      // None where they were erased or merged meanwhile: their number is gone, and the one asked for is not written back.
      db
        .prepare("UPDATE people SET mobile_e164 = ?2 WHERE id = ?1 AND erased_at IS NULL")
        .bind(change.personId, change.newMobileE164),
      // A second number of theirs they now sign in with is second no more.
      db
        .prepare("DELETE FROM second_numbers WHERE mobile_e164 = ?2 AND person_id = ?1")
        .bind(change.personId, change.newMobileE164),
      revokeOthersStatement(db, client, change.sessionId, options.now),
      decision,
    ])) ?? decided
  );
}

/** The decision written whole, or why none of it was: withdrawn, or its number taken, since either was read. */
async function notWritten(
  db: D1Database,
  change: NumberChange,
  statements: D1PreparedStatement[],
): Promise<"not_waiting" | "number_in_use" | null> {
  // Of a change no longer waiting, its row gone with an erasure included, this writes one with no state, which the table
  // refuses, and the batch fails whole.
  const stillWaiting = db
    .prepare(
      `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state)
       SELECT ?1, ?2, ?3, ?4, NULL
       WHERE NOT EXISTS (SELECT 1 FROM number_change_requests WHERE id = ?1 AND state = 'awaiting_ops')`,
    )
    .bind(change.id, change.personId, change.createdAt, change.newMobileE164);
  try {
    await db.batch([stillWaiting, ...statements]);
    return null;
  } catch (error) {
    if (failedNotNullOn(error, "number_change_requests.state")) return "not_waiting";
    if (failedUniqueOn(error, "people")) return "number_in_use";
    throw error;
  }
}

/** Whoever else the number asked for is a number of. */
interface Holder {
  readonly id: string;
  readonly never_a_client: number;
  readonly has_second: number;
}

/**
 * The number taken from a record that never became a client, in the batch that gives it to the client: written over
 * with a mark of its own, which no message is sent to, and the record signed out. One with a second number signs in with
 * that later in the batch. Written only while it is still no client's, so a record that became one meanwhile keeps its
 * number, and the client's change fails as in use.
 */
function releaseNumber(
  db: D1Database,
  { id: personId, has_second: hasSecond }: Holder,
  { staff, now }: { readonly staff: string; readonly now: Date },
): D1PreparedStatement[] {
  return [
    ...(hasSecond === 1 ? [] : notAClientStatements(db, { personId, by: staff, at: now.toISOString() })),
    db
      .prepare(`UPDATE people SET mobile_e164 = ${goneNumberSql("released")} WHERE id = ?1 AND client_since IS NULL`)
      .bind(personId),
    revokeOthersStatement(db, { kind: "client", id: personId }, null, now),
    // Off their CRM record too, which the sweeper sends.
    oweContactUpdate(db, { personId, inviteAttached: false, now }),
  ];
}

/** The decision's audit entry, naming the record that gave its number up. */
const releasedIn = (entry: AuditEntry, personId: string): AuditEntry => ({
  ...entry,
  detail: { ...entry.detail, released_from: personId },
});
