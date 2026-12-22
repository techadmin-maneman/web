// Service-visit credits (docs/decisions/0033-credit-ledger.md): the ledger is append-only, and a balance is
// always summed from it. A grant adds visits that expire together. Each redeem, restore, expire, clawback or
// adjust names the grant it draws on, so credits are spent oldest grant first, and a grant's remaining visits
// are its own plus everything drawn on it. Ops put a balance right by hand with adjustCredits.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { creditExpiry } from "../../policy/referral-reward.ts";
import type { RemedyReason } from "../../policy/remedies.ts";
import { auditStatement, type AuditEntry } from "../platform/audit.ts";
import { paidNotBooked } from "../booking/hold-stages.ts";
import { creditSpentOn } from "../visits/visit-facts.ts";

type CreditSource = "referral" | "appointment" | "ops" | "import";

export interface Balance {
  /** Unexpired service visits left. */
  readonly visits: number;
  /** When the soonest of them expires. */
  readonly earliestExpiry: string | null;
  /** How many of them expire then. */
  readonly expiringFirst: number;
}

interface GrantRow {
  id: string;
  expires_at: string | null;
  remaining: number;
}

/** What grant `g` has left: its visits, less everything drawn on it. */
export const GRANT_REMAINING =
  "g.visits + COALESCE((SELECT SUM(e.visits) FROM credit_ledger e WHERE e.grant_id = g.id), 0)";

/** The grants of person ?1 still in date at ?2, with what each has left. */
const LIVE_GRANTS = `SELECT g.id, g.expires_at, g.created_at, ${GRANT_REMAINING} AS remaining
  FROM credit_ledger g
  WHERE g.person_id = ?1 AND g.kind = 'grant' AND (g.expires_at IS NULL OR g.expires_at > ?2)`;

/** Credits are spent from the grant that expires soonest. */
const SOONEST_FIRST = "ORDER BY expires_at IS NULL, expires_at, created_at";

/** The grant person ?1's next credit is spent from, of those in date at ?2. */
const NEXT_GRANT = `SELECT id FROM (${LIVE_GRANTS}) WHERE remaining > 0 ${SOONEST_FIRST} LIMIT 1`;

/**
 * A credit hold confirmed but not yet booked: its credit is redeemed as its visit is booked, so until then no other
 * booking may count on it.
 */
const PROMISED_CREDIT = `use_credit = 1 AND ${paidNotBooked("slot_holds")}`;

/**
 * spendableCredits as SQL, for a statement that decides on it as it writes: what person ?1 may spend at ?2, leaving
 * out hold ?3.
 */
export const SPENDABLE_CREDITS = `((SELECT COALESCE(SUM(remaining), 0) FROM (${LIVE_GRANTS}) WHERE remaining > 0)
  - (SELECT COUNT(*) FROM slot_holds WHERE person_id = ?1 AND ${PROMISED_CREDIT} AND id IS NOT ?3))`;

/** The person's grants still in date, with what each has left, soonest to expire first. */
async function liveGrants(db: D1Database, personId: string, now: Date): Promise<GrantRow[]> {
  const { results } = await db
    .prepare(`${LIVE_GRANTS} ${SOONEST_FIRST}`)
    .bind(personId, now.toISOString())
    .all<GrantRow>();
  return results.filter((grant) => grant.remaining > 0);
}

function balanceOf(grants: readonly GrantRow[]): Balance {
  const earliestExpiry = grants[0]?.expires_at ?? null;
  const expiringFirst = grants.filter((grant) => grant.expires_at === earliestExpiry);
  return {
    visits: grants.reduce((sum, grant) => sum + grant.remaining, 0),
    earliestExpiry,
    expiringFirst: expiringFirst.reduce((sum, grant) => sum + grant.remaining, 0),
  };
}

/** What the ledger holds for the person. Ops see this; a booking counts on spendableCredits. */
export async function creditBalance(db: D1Database, personId: string, now: Date): Promise<Balance> {
  return balanceOf(await liveGrants(db, personId, now));
}

/**
 * What the person may still spend: their balance, less the credits their confirmed, not yet booked bookings will
 * redeem, other than `exceptHoldId`'s. Those are taken from the grants that expire soonest, as a redeem takes them.
 */
export async function spendableCredits(
  db: D1Database,
  personId: string,
  now: Date,
  exceptHoldId: string | null = null,
): Promise<Balance> {
  const [grants, promised] = await Promise.all([
    liveGrants(db, personId, now),
    db
      .prepare(`SELECT COUNT(*) AS holds FROM slot_holds WHERE person_id = ?1 AND ${PROMISED_CREDIT} AND id IS NOT ?2`)
      .bind(personId, exceptHoldId)
      .first<{ holds: number }>(),
  ]);
  return balanceOf(withoutPromised(grants, promised?.holds ?? 0));
}

/** The grants with `promised` visits taken from them, soonest to expire first, leaving out any with nothing left. */
function withoutPromised(grants: readonly GrantRow[], promised: number): GrantRow[] {
  let toTake = promised;
  const left: GrantRow[] = [];
  for (const grant of grants) {
    const taken = Math.min(toTake, grant.remaining);
    toTake -= taken;
    if (grant.remaining > taken) left.push({ ...grant, remaining: grant.remaining - taken });
  }
  return left;
}

/** A grant of visits from a source, which a repeat of the same source cannot grant again. */
export function grantCredits(
  db: D1Database,
  input: { personId: string; visits: number; source: CreditSource; sourceId: string; now: Date; expiresAt?: Date },
): D1PreparedStatement {
  const expiresAt = input.expiresAt ?? creditExpiry(input.now);
  return db
    .prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, expires_at, created_at)
       VALUES (?1, ?2, 'grant', ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      crypto.randomUUID(),
      input.personId,
      input.visits,
      input.source,
      input.sourceId,
      expiresAt.toISOString(),
      input.now.toISOString(),
    );
}

/**
 * A condition on the rest of a batch, which a ledger row leans on: SQL over its own ?1 to ?n, and their values. The row
 * is written only where it holds, so a write that lost a race earlier in the batch adds nothing to the ledger.
 */
export interface BatchGuard {
  readonly sql: string;
  readonly values: readonly (string | number | null)[];
}

/** The placeholder `k` places after a guard's own. */
const after = (guard: BatchGuard, k: number): string => `?${String(guard.values.length + k)}`;

/** grantCredits, written only where `guard` holds: a referral's grant, in the batch that settled it. */
export function grantCreditsIf(
  db: D1Database,
  input: { personId: string; visits: number; source: CreditSource; sourceId: string; now: Date; expiresAt?: Date },
  guard: BatchGuard,
): D1PreparedStatement {
  const at = (k: number) => after(guard, k);
  const expiresAt = input.expiresAt ?? creditExpiry(input.now);
  return db
    .prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, expires_at, created_at)
       SELECT ${at(1)}, ${at(2)}, 'grant', ${at(3)}, ${at(4)}, ${at(5)}, ${at(6)}, ${at(7)} WHERE ${guard.sql}
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      ...guard.values,
      crypto.randomUUID(),
      input.personId,
      input.visits,
      input.source,
      input.sourceId,
      expiresAt.toISOString(),
      input.now.toISOString(),
    );
}

/**
 * A visit's credit given back to the grant it came from, by a free cancel, written only where `guard` holds. A
 * clawback of the grant since stops it coming back.
 */
export function restoreCreditIf(
  db: D1Database,
  input: { personId: string; grantId: string; appointmentId: string; now: Date },
  guard: BatchGuard,
): D1PreparedStatement {
  const at = (k: number) => after(guard, k);
  return db
    .prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
       SELECT ${at(1)}, ${at(2)}, 'restore', 1, ${at(3)}, 'appointment', ${at(4)}, ${at(5)}
       WHERE NOT EXISTS (SELECT 1 FROM credit_ledger WHERE grant_id = ${at(3)} AND kind = 'clawback')
         AND ${guard.sql}`,
    )
    .bind(
      ...guard.values,
      crypto.randomUUID(),
      input.personId,
      input.grantId,
      input.appointmentId,
      input.now.toISOString(),
    );
}

/**
 * The credit a visit redeemed, back in its grant, written only where `guard` holds: once (the ledger's one-use
 * index), and only to a grant that can still take it, neither clawed back nor expired.
 */
export function restoreRedeemedIf(
  db: D1Database,
  appointmentId: string,
  now: Date,
  guard: BatchGuard,
): D1PreparedStatement {
  const at = (k: number) => after(guard, k);
  return db
    .prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
       SELECT ${at(1)}, r.person_id, 'restore', 1, r.grant_id, 'appointment', r.source_id, ${at(3)}
       FROM credit_ledger r JOIN credit_ledger g ON g.id = r.grant_id
       WHERE r.kind = 'redeem' AND r.source_id = ${at(2)}
         AND NOT EXISTS (SELECT 1 FROM credit_ledger c WHERE c.grant_id = r.grant_id AND c.kind = 'clawback')
         AND (g.expires_at IS NULL OR g.expires_at > ${at(3)})
         AND ${guard.sql}
       ON CONFLICT DO NOTHING`,
    )
    .bind(...guard.values, crypto.randomUUID(), appointmentId, now.toISOString());
}

/**
 * One credit for the visit a booking is booked as, from the grant that expires soonest, for the batch that books it,
 * placed after the statement that does: it writes nothing if that statement booked nothing, or the client has none
 * left. The grant is chosen as the statement writes, so two redeems at once never draw on the same credit, and a
 * visit redeems once (credit_ledger_one_use). The credit is one the client held when they made the
 * booking, so a booking made before its credit expired keeps it, however much later the visit is written.
 */
export function redeemCreditForBooking(
  db: D1Database,
  booking: { readonly holdId: string; readonly personId: string; readonly madeAt: string },
  now: Date,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
       SELECT ?3, ?1, 'redeem', -1, soonest.id, 'appointment', h.appointment_id, ?5
       FROM slot_holds h, credit_ledger soonest
       WHERE h.id = ?4 AND h.state = 'booked' AND h.appointment_id IS NOT NULL AND soonest.id = (${NEXT_GRANT})
       ON CONFLICT DO NOTHING`,
    )
    .bind(booking.personId, booking.madeAt, crypto.randomUUID(), booking.holdId, now.toISOString());
}

/**
 * One credit for a demo changed into a service, as the client agrees to it with a free service visit they hold
 * (./changed-demos.ts), from the grant that expires soonest: written only while the change still waits for their word,
 * at the price it was changed at, on their live visit. Once for the visit (credit_ledger_one_use), and nothing where they
 * have none left as it writes.
 */
export function redeemCreditForChange(
  db: D1Database,
  change: { readonly personId: string; readonly appointmentId: string; readonly listed: number; readonly now: Date },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
       SELECT ?3, ?1, 'redeem', -1, soonest.id, 'appointment', ?4, ?2
       FROM credit_ledger soonest
       WHERE soonest.id = (${NEXT_GRANT})
         AND EXISTS (SELECT 1 FROM changed_demos c JOIN appointments a ON a.id = c.appointment_id
         WHERE c.appointment_id = ?4 AND c.agreed_at IS NULL AND c.amount = ?5 AND a.person_id = ?1
           AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_LIVE)})
       ON CONFLICT DO NOTHING`,
    )
    .bind(change.personId, change.now.toISOString(), crypto.randomUUID(), change.appointmentId, change.listed);
}

/** Whether a credit was redeemed for the visit. */
export async function creditRedeemedFor(db: D1Database, appointmentId: string): Promise<boolean> {
  const redeem = await db
    .prepare(`SELECT ${creditSpentOn("?1")} AS spent`)
    .bind(appointmentId)
    .first<{ spent: number }>();
  return redeem?.spent === 1;
}

/** Where credits a person holds came from: a referral, a remedy Care gave, ops by hand, or the import. */
type CreditFrom = "referral" | "remedy" | "ops" | "import";

export interface CreditOrigin {
  readonly from: CreditFrom;
  /** A remedy's reason; null for any other. */
  readonly reason: RemedyReason | null;
  /** How many of the visits they hold now came this way. */
  readonly visits: number;
}

/** The person's grants still in date at ?2, each with where it came from and what it has left. */
const ORIGINS = `SELECT g.source_kind, r.reason, ${GRANT_REMAINING} AS remaining
  FROM credit_ledger g
    LEFT JOIN remedies r ON g.source_kind = 'ops' AND r.id = g.source_id AND r.person_id = g.person_id
  WHERE g.person_id = ?1 AND g.kind = 'grant' AND (g.expires_at IS NULL OR g.expires_at > ?2)
  ORDER BY g.created_at`;

/** A grant's source as ops read it: a grant from ops that a remedy's row names is a remedy, else ops by hand. */
function originOf(source: CreditSource, reason: RemedyReason | null): CreditFrom {
  if (source === "referral" || source === "import") return source;
  return reason === null ? "ops" : "remedy";
}

/**
 * Where the service visits a person holds came from, oldest first, a line for each source and remedy reason: a
 * remedy is a grant from ops that a remedy's row names; any other grant from ops was given by hand.
 */
export async function creditOrigins(db: D1Database, personId: string, now: Date): Promise<CreditOrigin[]> {
  const { results } = await db
    .prepare(ORIGINS)
    .bind(personId, now.toISOString())
    .all<{ source_kind: CreditSource; reason: RemedyReason | null; remaining: number }>();
  const lines = new Map<string, CreditOrigin>();
  for (const row of results) {
    if (row.remaining <= 0) continue;
    const from = originOf(row.source_kind, row.reason);
    const key = `${from}:${row.reason ?? ""}`;
    const line = lines.get(key);
    lines.set(key, { from, reason: row.reason, visits: (line?.visits ?? 0) + row.remaining });
  }
  return [...lines.values()];
}

/** Why ops put a balance right by hand: a credit given or taken in error, or visits given to make up for something. */
export const ADJUST_REASONS = ["correction", "goodwill"] as const;

/**
 * Ops putting a balance right by hand, with the audit entry in the same batch: a change that is not recorded
 * does not happen (ADR 0031). Visits added are a grant from ops, which expires as any grant does; visits taken
 * away are adjust entries drawn on the live grants, soonest to expire first. Null, and nothing written, when
 * more are taken away than the person has.
 */
export async function adjustCredits(
  db: D1Database,
  input: { personId: string; visits: number; audit: AuditEntry; now: Date },
): Promise<Balance | null> {
  const { personId, visits, now } = input;
  const adjustmentId = crypto.randomUUID();
  const changes =
    visits > 0
      ? [grantCredits(db, { personId, visits, source: "ops", sourceId: adjustmentId, now })]
      : await takeAway(db, { personId, visits: -visits, adjustmentId, now });
  if (changes === null) return null;
  await db.batch([...changes, auditStatement(db, input.audit, now)]);
  return creditBalance(db, personId, now);
}

/**
 * The adjust entries that take visits away, oldest-expiring grant first; null if the grants hold too few. Each takes
 * what its grant has left as it is written, never more, so a redeem landing in between cannot overdraw a grant.
 */
async function takeAway(
  db: D1Database,
  input: { personId: string; visits: number; adjustmentId: string; now: Date },
): Promise<D1PreparedStatement[] | null> {
  const statements: D1PreparedStatement[] = [];
  let left = input.visits;
  for (const grant of await liveGrants(db, input.personId, input.now)) {
    if (left === 0) break;
    const taken = Math.min(left, grant.remaining);
    left -= taken;
    statements.push(
      db
        .prepare(
          `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
           SELECT ?1, ?2, 'adjust', -MIN(?3, ${GRANT_REMAINING}), g.id, 'ops', ?5, ?6
           FROM credit_ledger g WHERE g.id = ?4 AND ${GRANT_REMAINING} > 0`,
        )
        .bind(crypto.randomUUID(), input.personId, taken, grant.id, input.adjustmentId, input.now.toISOString()),
    );
  }
  return left === 0 ? statements : null;
}

/** How many expired grants a pass closes. */
const EXPIRE_PER_PASS = 20;

/** Grant `g` has its expire entry. */
const CLOSED = "EXISTS (SELECT 1 FROM credit_ledger x WHERE x.grant_id = g.id AND x.kind = 'expire')";

/**
 * A booking on a credit that grant `g`'s owner made before it expired, and that is not written yet. Its credit may be
 * this grant's, so the grant stays open until the booking is written or let go.
 */
const BOOKED_BEFORE_EXPIRY = `EXISTS (SELECT 1 FROM slot_holds
  WHERE person_id = g.person_id AND ${PROMISED_CREDIT} AND confirmed_at < g.expires_at)`;

interface ExpiredGrant {
  id: string;
  person_id: string;
  source_kind: CreditSource;
  source_id: string;
  remaining: number;
}

/**
 * Closes grants past their expiry: an expire entry takes whatever is left, or marks a spent one closed, so each
 * grant is expired once. The balance already leaves them out; this keeps the ledger's own record. A pass reads on
 * from where the last left off, however long ago that was.
 */
export async function expireCredits(db: D1Database, now: Date): Promise<number> {
  const from = await expiryCursor(db);
  const { results } = await db
    .prepare(
      `SELECT g.id, g.person_id, g.source_kind, g.source_id, ${GRANT_REMAINING} AS remaining
       FROM credit_ledger g
       WHERE g.kind = 'grant' AND g.expires_at >= ?1 AND g.expires_at <= ?2
         AND NOT ${CLOSED} AND NOT ${BOOKED_BEFORE_EXPIRY}
       ORDER BY g.expires_at LIMIT ?3`,
    )
    .bind(from, now.toISOString(), EXPIRE_PER_PASS)
    .all<ExpiredGrant>();
  if (results.length > 0) await db.batch(results.map((grant) => expireEntry(db, grant, now)));
  await moveExpiryCursor(db, from, now);
  return results.length;
}

/** Where the last pass left off; before the first, the beginning. */
async function expiryCursor(db: D1Database): Promise<string> {
  const cursor = await db
    .prepare("SELECT open_from_at FROM credit_expiry_cursor WHERE id = 1")
    .first<{ open_from_at: string }>();
  return cursor?.open_from_at ?? "";
}

function expireEntry(db: D1Database, grant: ExpiredGrant, now: Date): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
       VALUES (?1, ?2, 'expire', ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      crypto.randomUUID(),
      grant.person_id,
      -Math.max(0, grant.remaining),
      grant.id,
      grant.source_kind,
      grant.source_id,
      now.toISOString(),
    );
}

/**
 * Moves the cursor to the earliest expired grant still open, one kept for a booking or left for the next pass, or, with
 * none, to now. Nothing is written while no grant has expired since the cursor, or while it stays where it is.
 */
async function moveExpiryCursor(db: D1Database, from: string, now: Date): Promise<void> {
  const since = await db
    .prepare(
      `SELECT COUNT(*) AS expired, MIN(CASE WHEN ${CLOSED} THEN NULL ELSE g.expires_at END) AS open_from
       FROM credit_ledger g WHERE g.kind = 'grant' AND g.expires_at >= ?1 AND g.expires_at <= ?2`,
    )
    .bind(from, now.toISOString())
    .first<{ expired: number; open_from: string | null }>();
  if (since === null || since.expired === 0) return;
  const next = since.open_from ?? now.toISOString();
  if (next === from) return;
  await db
    .prepare(
      `INSERT INTO credit_expiry_cursor (id, open_from_at, updated_at) VALUES (1, ?1, ?2)
       ON CONFLICT (id) DO UPDATE SET open_from_at = excluded.open_from_at, updated_at = excluded.updated_at`,
    )
    .bind(next, now.toISOString())
    .run();
}

/**
 * Takes back what is left of a source's grants: a referral whose first fit was refunded under the guarantee. What is
 * left is worked out as each entry is written, so a redeem landing in between cannot overdraw the grant.
 */
export async function clawBack(db: D1Database, source: CreditSource, sourceId: string, now: Date): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.person_id, ${GRANT_REMAINING} AS remaining
       FROM credit_ledger g WHERE g.kind = 'grant' AND g.source_kind = ?1 AND g.source_id = ?2`,
    )
    .bind(source, sourceId)
    .all<{ id: string; person_id: string; remaining: number }>();
  const live = results.filter((grant) => grant.remaining > 0);
  if (live.length === 0) return;
  await db.batch(
    live.map((grant) =>
      db
        .prepare(
          `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
           SELECT ?1, g.person_id, 'clawback', -(${GRANT_REMAINING}), g.id, ?3, ?4, ?5
           FROM credit_ledger g WHERE g.id = ?2 AND ${GRANT_REMAINING} > 0
           ON CONFLICT DO NOTHING`,
        )
        .bind(crypto.randomUUID(), grant.id, source, sourceId, now.toISOString()),
    ),
  );
}

/**
 * A client's credits passed on as their record is merged into another (docs/decisions/0397-merging-two-clients.md). A
 * grant both hold from one source, an invite between the two, is given once: the other stays behind, with what was
 * spent of it.
 */
export const passCreditsOn = (
  db: D1Database,
  { kept, merged }: { readonly kept: string; readonly merged: string },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE credit_ledger SET person_id = ?2 WHERE person_id = ?1 AND COALESCE(grant_id, id) NOT IN (
         SELECT mine.id FROM credit_ledger mine JOIN credit_ledger theirs ON theirs.person_id = ?2
            AND theirs.kind = 'grant' AND theirs.source_kind = mine.source_kind AND theirs.source_id = mine.source_id
          WHERE mine.person_id = ?1 AND mine.kind = 'grant') RETURNING id`,
    )
    .bind(merged, kept);
