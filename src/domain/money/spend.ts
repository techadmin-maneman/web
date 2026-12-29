// Spend (docs/decisions/0150-spend.md, amended by 0288): what was spent on a day to win clients, for a city or national,
// by channel, Google's and Meta's included, so the figures read only our own rows. An entry is typed on the console's
// Spend page, taken from an ad account's CSV or read from the account itself (./ad-spend.ts), or written with a society
// activation's costs. Each entry staff add, and each they take off, is audited; one taken off is kept, and leaves the
// figures.

import type { SpendChannel } from "../../policy/channels.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { putBack, type PutBack } from "../platform/put-back.ts";

/** Where an entry came from. */
type SpendSource = "manual" | "csv" | "link" | "api";

/** What a society activation's cost was for. */
export type CostLine = "stall" | "staff" | "collateral" | "other";

export interface SpendEntry {
  readonly id: string;
  /** "YYYY-MM". */
  readonly month: string;
  /** "YYYY-MM-DD"; null for an entry made for a whole month before entries had a day. */
  readonly spent_date: string | null;
  /** Null for spend not aimed at one city. */
  readonly city: string | null;
  readonly channel: SpendChannel;
  readonly campaign: string | null;
  /** Paise, before GST. */
  readonly amount: number;
  readonly note: string | null;
  readonly source: SpendSource;
  readonly link_id: string | null;
  readonly cost_line: CostLine | null;
  readonly entered_by: string;
  readonly entered_at: string;
}

interface Change {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

export type NewSpend = Omit<SpendEntry, "id" | "month" | "entered_by" | "entered_at" | "spent_date"> & {
  readonly spent_date: string;
  /** The CSV it came in with, for an imported row. */
  readonly import_id?: string | null;
};

/** Who the hourly read of the ad accounts (./ad-spend.ts) writes and removes as. */
export const READER = "ad_accounts";

/** Whether two campaigns' names, as SQL, are one's, however each was typed. */
export const SAME_CAMPAIGN = (one: string, other: string) => `LOWER(TRIM(${one})) = LOWER(TRIM(${other}))`;

const COLUMNS = `id, month, spent_date, city, channel, campaign, amount, note, source, link_id, cost_line, entered_by,
  entered_at`;

/** The entries from this month on, the latest day first. */
export async function spendSince(db: D1Database, month: string): Promise<SpendEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM spend_entries WHERE removed_at IS NULL AND month >= ?1
       ORDER BY COALESCE(spent_date, month || '-01') DESC, entered_at DESC`,
    )
    .bind(month)
    .all<SpendEntry>();
  return results;
}

/** The entry as written, and the statement that writes it; its month is its day's. */
export function spendStatement(
  db: D1Database,
  spend: NewSpend,
  by: { readonly actorId: string; readonly at: Date },
): { readonly entry: SpendEntry; readonly statement: D1PreparedStatement } {
  const entry: SpendEntry = {
    id: crypto.randomUUID(),
    month: spend.spent_date.slice(0, 7),
    spent_date: spend.spent_date,
    city: spend.city,
    channel: spend.channel,
    campaign: spend.campaign,
    amount: spend.amount,
    note: spend.note,
    source: spend.source,
    link_id: spend.link_id,
    cost_line: spend.cost_line,
    entered_by: by.actorId,
    entered_at: by.at.toISOString(),
  };
  const statement = db
    .prepare(
      `INSERT INTO spend_entries (${COLUMNS}, import_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
    )
    .bind(
      entry.id,
      entry.month,
      entry.spent_date,
      entry.city,
      entry.channel,
      entry.campaign,
      entry.amount,
      entry.note,
      entry.source,
      entry.link_id,
      entry.cost_line,
      entry.entered_by,
      entry.entered_at,
      spend.import_id ?? null,
    );
  return { entry, statement };
}

/** Whether we hold the city, or the entry names none. */
export async function cityHeld(db: D1Database, city: string | null): Promise<boolean> {
  if (city === null) return true;
  return (await db.prepare("SELECT 1 FROM cities WHERE name = ?1").bind(city).first()) !== null;
}

/**
 * Whether the channel's ad account already gives the cost being typed (./ad-spend.ts): the campaign named is one it has
 * on that day, or none is named on a day it is read for, its entries going back to then or up to a month before.
 */
async function givenByAccount(
  db: D1Database,
  spend: Pick<NewSpend, "channel" | "spent_date" | "campaign">,
): Promise<boolean> {
  const given = await db
    .prepare(
      `SELECT 1 FROM spend_entries WHERE source = 'api' AND channel = ?1 AND CASE WHEN ?3 IS NULL
           THEN spent_date BETWEEN date(?2, '-30 days') AND ?2
           ELSE spent_date = ?2 AND removed_at IS NULL AND ${SAME_CAMPAIGN("campaign", "?3")} END
       LIMIT 1`,
    )
    .bind(spend.channel, spend.spent_date, spend.campaign)
    .first();
  return given !== null;
}

/**
 * Adds an entry typed on the Spend page; "no_city" for a city we do not hold, "given_by_account" for a cost its ad
 * account already gives.
 */
export async function addSpend(
  db: D1Database,
  change: Change & Omit<NewSpend, "source" | "link_id" | "cost_line">,
): Promise<SpendEntry | "no_city" | "given_by_account"> {
  if (!(await cityHeld(db, change.city))) return "no_city";
  if (await givenByAccount(db, change)) return "given_by_account";
  const { entry, statement } = spendStatement(
    db,
    { ...change, source: "manual", link_id: null, cost_line: null },
    { actorId: change.actor.id, at: change.now },
  );
  await db.batch([
    statement,
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "spend.add",
        subject: { kind: "spend", id: entry.id },
        requestId: change.requestId,
        detail: { day: entry.spent_date, channel: entry.channel, amount: entry.amount },
      },
      change.now,
    ),
  ]);
  return entry;
}

/** Takes an entry off the figures; false for one not on them. */
export async function removeSpend(db: D1Database, change: Change & { readonly id: string }): Promise<boolean> {
  const listed = await db
    .prepare("SELECT 1 FROM spend_entries WHERE id = ?1 AND removed_at IS NULL")
    .bind(change.id)
    .first();
  if (listed === null) return false;
  await db.batch([
    db
      .prepare("UPDATE spend_entries SET removed_by = ?2, removed_at = ?3 WHERE id = ?1")
      .bind(change.id, change.actor.id, change.now.toISOString()),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "spend.remove",
        subject: { kind: "spend", id: change.id },
        requestId: change.requestId,
      },
      change.now,
    ),
  ]);
  return true;
}

/**
 * Whether `later` was entered in `earlier`'s place, and so counts the same cost: staff had `earlier` off just then, by the
 * last thing done to it, and `later` is a file's, whatever its sum, or typed at the same sum. It holds for good, whatever
 * is taken off or put back after.
 */
const IN_PLACE_OF = (later: string, earlier: string) =>
  `(${later}.source <> 'api' AND (${later}.source = 'csv'
      OR (${later}.city IS ${earlier}.city AND ${later}.amount = ${earlier}.amount))
    AND (SELECT action FROM audit_log WHERE subject_kind = 'spend' AND subject_id = ${earlier}.id
      AND action IN ('spend.remove', 'spend.restore') AND at <= ${later}.entered_at
      ORDER BY at DESC, id DESC LIMIT 1) IS 'spend.remove')`;

/**
 * What already counts the cost of `gone`, an entry taken off: its ad account's own entry for that campaign and day, or,
 * for the account's own, any other; for a file's, another file's, whatever their times say, as a removal can land while a
 * file is being brought in; or an entry one of the two was entered in place of.
 */
const COUNTED_SINCE = `SELECT 1 FROM spend_entries other
  WHERE other.id <> gone.id AND other.removed_at IS NULL AND other.channel = gone.channel
    AND other.spent_date IS gone.spent_date
    AND ${SAME_CAMPAIGN("COALESCE(other.campaign, '')", "COALESCE(gone.campaign, '')")}
    AND ((other.source = 'api') <> (gone.source = 'api')
      OR (other.source = 'csv' AND gone.source = 'csv' AND other.entered_at <> gone.entered_at)
      OR ${IN_PLACE_OF("other", "gone")} OR ${IN_PLACE_OF("gone", "other")})`;

/** Whether `gone` is off because a later file took its place, not because staff took it off: its removal has no entry. */
const REPLACED = `gone.source = 'csv' AND NOT EXISTS (SELECT 1 FROM audit_log WHERE subject_kind = 'spend'
  AND subject_id = gone.id AND action = 'spend.remove' AND at = gone.removed_at)`;

/** Puts an entry staff took off back on the figures, unless they count its cost already. */
export const restoreSpend = (db: D1Database, change: Change & { readonly id: string }): Promise<PutBack> =>
  putBack(db, {
    update: db
      .prepare(
        `UPDATE spend_entries AS gone SET removed_by = NULL, removed_at = NULL
         WHERE id = ?1 AND removed_at IS NOT NULL AND removed_by <> '${READER}' AND NOT (${REPLACED})
           AND NOT EXISTS (${COUNTED_SINCE})`,
      )
      .bind(change.id),
    takenOff: db
      .prepare(`SELECT 1 FROM spend_entries WHERE id = ?1 AND removed_at IS NOT NULL AND removed_by <> '${READER}'`)
      .bind(change.id),
    entry: {
      surface: "ops",
      actor: change.actor,
      action: "spend.restore",
      subject: { kind: "spend", id: change.id },
      requestId: change.requestId,
    },
    now: change.now,
  });
