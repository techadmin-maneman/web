// Google's and Meta's spend, taken from the daily CSV each ad account exports (docs/decisions/0288-attribution-and-
// conversions.md): one entry per day and campaign, under the platform's channel, in the campaign's city or national
// (../growth/campaign-cities.ts). The same rows twice are refused while the first are on the figures, and a day and
// campaign already read from the account itself (./ad-spend.ts) is left out, so it never counts twice.

import { sha256Hex } from "../../lib/hash.ts";
import { campaignCities } from "../growth/campaign-cities.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { spendStatement } from "./spend.ts";

/** The channel each ad platform's spend is put under. */
export const PLATFORM_CHANNEL = { google: "google_ads", meta: "meta_ads" } as const;

export interface ImportedRow {
  readonly day: string;
  readonly campaign: string;
  /** Paise, before GST. */
  readonly amount: number;
}

/** Adds the rows; "already_imported" where they are all on the figures already. Says how many were added. */
export async function importSpend(
  db: D1Database,
  change: {
    readonly platform: keyof typeof PLATFORM_CHANNEL;
    readonly rows: readonly ImportedRow[];
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<number | "already_imported"> {
  const sorted = [...change.rows].sort((a, b) =>
    `${a.day}|${a.campaign}|${String(a.amount)}`.localeCompare(`${b.day}|${b.campaign}|${String(b.amount)}`),
  );
  const importId = await sha256Hex(JSON.stringify([change.platform, sorted]));
  const taken = await db
    .prepare("SELECT 1 FROM spend_entries WHERE import_id = ?1 AND removed_at IS NULL LIMIT 1")
    .bind(importId)
    .first();
  if (taken !== null) return "already_imported";
  const channel = PLATFORM_CHANNEL[change.platform];
  const { results } = await db
    .prepare(
      `SELECT spent_date, campaign FROM spend_entries
       WHERE source = 'api' AND channel = ?1 AND spent_date BETWEEN ?2 AND ?3 AND removed_at IS NULL`,
    )
    .bind(channel, sorted[0]?.day ?? "", sorted.at(-1)?.day ?? "")
    .all<{ spent_date: string; campaign: string }>();
  const read = new Set(results.map((row) => `${row.spent_date}|${row.campaign}`));
  const rows = sorted.filter((row) => !read.has(`${row.day}|${row.campaign}`));
  if (rows.length === 0) return "already_imported";
  const cityOf = await campaignCities(db);
  const by = { actorId: change.actor.id, at: change.now };
  const statements = rows.map(
    (row) =>
      spendStatement(
        db,
        {
          spent_date: row.day,
          city: cityOf(row.campaign),
          channel,
          campaign: row.campaign,
          amount: row.amount,
          note: null,
          source: "csv",
          link_id: null,
          cost_line: null,
          import_id: importId,
        },
        by,
      ).statement,
  );
  // An earlier file's rows for the same days and campaigns are this one's to replace: exports overlap, and the latest
  // has the platform's final figures. One batch, so a file is on the figures whole or not at all.
  const replaced = [...new Set(rows.map((row) => `${row.day}|${row.campaign}`))];
  await db.batch([
    db
      .prepare(
        `UPDATE spend_entries SET removed_by = ?1, removed_at = ?2
         WHERE source = 'csv' AND channel = ?3 AND removed_at IS NULL
           AND spent_date || '|' || campaign IN (SELECT value FROM json_each(?4))`,
      )
      .bind(change.actor.id, change.now.toISOString(), channel, JSON.stringify(replaced)),
    ...statements,
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "spend.import",
        subject: { kind: "spend", id: importId },
        requestId: change.requestId,
        detail: { platform: change.platform, rows: rows.length },
      },
      change.now,
    ),
  ]);
  return rows.length;
}
