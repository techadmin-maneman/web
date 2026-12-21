// The site's visits as GA4 counts them, read each hour with the ads' cost (docs/decisions/0426-the-marketing-page.md):
// the last 30 days by day, source, medium and campaign, written again whole, as GA4 counts a day's late visits for a
// while after. Marketing sets them beside the ad accounts' clicks and our own visits.

import { SESSIONS_CALLS } from "../../config/ad-spend.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import type { Logger } from "../../log.ts";
import type { SessionsRead, SiteSessions } from "../../providers/ad-spend/index.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";

/** How many days before today each read covers, as the ads' cost does. */
const DAYS_READ = 30;

/** GA4 not read is told of once it has failed this many hours running. */
const FAILURES_BEFORE_ALERT = 6;

/** As long as a source, medium or campaign is kept. */
const NAME_MAX = 120;

/** Rows written by one statement, as one JSON list: GA4 gives a few thousand for 30 days. */
const ROWS_A_STATEMENT = 500;

const KEY = "site_sessions:ga4";

interface SiteSessionsDeps {
  readonly sessions: SiteSessions | null;
  readonly alertOnce: AlertOnce;
  readonly resolveAlert: ResolveAlert;
  readonly log: Logger;
}

/** Reads GA4 where its property is set, and keeps what it gives. */
export async function readSiteSessions(
  db: D1Database,
  deps: SiteSessionsDeps,
  budget: CallBudget,
  now: Date,
): Promise<void> {
  if (deps.sessions === null || !budget.spend(SESSIONS_CALLS)) return;
  const today = indiaDate(now);
  const range = { from: addDays(today, -DAYS_READ), to: today };
  const read = await deps.sessions.read(range);
  const answer = await trusted(db, read, range);
  if ("error" in answer) {
    deps.log.warn("site_sessions_unread", { error: answer.error });
    await deps.alertOnce({
      key: KEY,
      message: ALERT_WORDS.marketing_unread({ what: "the site's visits from GA4", error: answer.error }),
      link: "/marketing",
      after: FAILURES_BEFORE_ALERT,
    });
    return;
  }
  const readAt = now.toISOString();
  const rows = answer.rows.map((row) => ({
    day: row.day,
    source: row.source.slice(0, NAME_MAX),
    medium: row.medium.slice(0, NAME_MAX),
    campaign: row.campaign.slice(0, NAME_MAX),
    sessions: row.sessions,
    engaged: row.engaged,
  }));
  const chunks = Array.from({ length: Math.ceil(rows.length / ROWS_A_STATEMENT) }, (_, at) =>
    rows.slice(at * ROWS_A_STATEMENT, (at + 1) * ROWS_A_STATEMENT),
  );
  await db.batch([
    db.prepare("DELETE FROM site_session_days WHERE session_date BETWEEN ?1 AND ?2").bind(range.from, range.to),
    ...chunks.map((chunk) =>
      db
        .prepare(
          `INSERT INTO site_session_days (session_date, source, medium, campaign, sessions, engaged_sessions, read_at)
           SELECT value ->> '$.day', value ->> '$.source', value ->> '$.medium', value ->> '$.campaign',
             value ->> '$.sessions', value ->> '$.engaged', ?2
           FROM json_each(?1) WHERE true
           ON CONFLICT (session_date, source, medium, campaign) DO UPDATE SET
             sessions = sessions + excluded.sessions, engaged_sessions = engaged_sessions + excluded.engaged_sessions`,
        )
        .bind(JSON.stringify(chunk), readAt),
    ),
  ]);
  await deps.resolveAlert(KEY);
}

/** GA4's answer; no visits at all, where we hold some for the same days, is an answer not to trust. */
async function trusted(
  db: D1Database,
  read: SessionsRead,
  range: { readonly from: string; readonly to: string },
): Promise<SessionsRead> {
  if ("error" in read || read.rows.length > 0) return read;
  const held = await db
    .prepare("SELECT 1 FROM site_session_days WHERE session_date BETWEEN ?1 AND ?2 LIMIT 1")
    .bind(range.from, range.to)
    .first();
  return held === null ? read : { error: "no visits at all for days that had some" };
}
