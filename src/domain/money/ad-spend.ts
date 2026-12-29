// What our ads cost, read from the ad accounts each hour (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): the
// last 30 days' cost by day and campaign, today's so far included, kept as Spend's own entries under the platform's
// channel. The platforms correct a day's cost for weeks, so each read puts every day right: a cost that changed, a
// campaign renamed. An entry staff take off stays off, and an account's entry on the figures replaces the same day and
// campaign from a CSV or typed, so nothing counts twice. Each ad's figures are read after its campaigns' (ad-figures.ts).

import { ADS_CALLS_PER_ACCOUNT, CALLS_PER_ACCOUNT } from "../../config/ad-spend.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import type { Logger } from "../../log.ts";
import type { AdAccount, AdAccounts, AdsFound, CostsRead, DayRange, DaysCost } from "../../providers/ad-spend/index.ts";
import { copyAdPictures, heldAdDays, keepAdFigures } from "./ad-figures.ts";
import { campaignCities } from "./campaign-cities.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";
import { SAME_CAMPAIGN } from "./spend.ts";
import { PLATFORM_CHANNEL } from "./spend-import.ts";

/** How many days before today each read covers: past the last of the platforms' usual corrections. */
const DAYS_READ = 30;

/** An account that cannot be read is told of once it has failed this many hours running. */
const FAILURES_BEFORE_ALERT = 6;

/** Who the entries are added by, and taken off by, where it was not staff. */
const READER = "ad_accounts";

/** As long as a campaign's name may be on an entry (src/routes/ops/spend.ts). */
const CAMPAIGN_MAX = 120;

const NAMES = { google: "Google", meta: "Meta" } as const;

interface AdSpendDeps {
  readonly accounts: AdAccounts;
  readonly alertOnce: AlertOnce;
  readonly resolveAlert: ResolveAlert;
  readonly log: Logger;
}

/** Reads each account that is on, one failing never holding up the other. */
export async function readAdSpend(db: D1Database, deps: AdSpendDeps, budget: CallBudget, now: Date): Promise<void> {
  const today = indiaDate(now);
  const range = { from: addDays(today, -DAYS_READ), to: today };
  for (const platform of ["google", "meta"] as const) {
    const account = deps.accounts[platform];
    if (account === null || !budget.spend(CALLS_PER_ACCOUNT)) continue;
    const key = `ad_spend:${platform}`;
    const read = await costs(db, account, platform, range);
    if ("rows" in read) {
      const changed = await keep(db, { platform, range, rows: read.rows, now });
      if (changed > 0) deps.log.info("ad_spend_read", { platform, changed });
      await deps.resolveAlert(key);
      await readAds(db, deps, { platform, account, range, budget, now });
      continue;
    }
    deps.log.warn("ad_spend_unread", { platform, error: read.error });
    await deps.alertOnce({
      key,
      message: ALERT_WORDS.ad_spend_unread({ account: NAMES[platform], error: read.error }),
      link: "/spend",
      after: FAILURES_BEFORE_ALERT,
    });
  }
}

/** The account's costs; nothing at all, where we hold some for the same days, is an answer not to trust. */
async function costs(
  db: D1Database,
  account: AdAccount,
  platform: keyof typeof PLATFORM_CHANNEL,
  range: DayRange,
): Promise<CostsRead> {
  const read = await account.read(range);
  if ("error" in read || read.rows.length > 0) return read;
  const held = await db
    .prepare(
      `SELECT 1 FROM spend_entries WHERE source = 'api' AND channel = ?1 AND spent_date BETWEEN ?2 AND ?3
         AND removed_at IS NULL LIMIT 1`,
    )
    .bind(PLATFORM_CHANNEL[platform], range.from, range.to)
    .first();
  return held === null ? read : { error: "no cost at all for days that had some" };
}

/** One entry a day and campaign, in whole paise; a cost of nothing is none. */
const entriesOf = (rows: readonly DaysCost[]): DaysCost[] =>
  rows
    .map((row) => ({
      ...row,
      campaign: row.campaign.trim().slice(0, CAMPAIGN_MAX),
      amount: Math.round(row.amount),
    }))
    .filter((row) => row.amount > 0);

/** Puts the range's entries right by the account's answer; how many were added, changed or taken off. */
async function keep(
  db: D1Database,
  read: {
    readonly platform: keyof typeof PLATFORM_CHANNEL;
    readonly range: DayRange;
    readonly rows: readonly DaysCost[];
    readonly now: Date;
  },
): Promise<number> {
  const cityOf = await campaignCities(db);
  const entries = entriesOf(read.rows).map((row) => ({
    ...row,
    id: crypto.randomUUID(),
    city: cityOf(row.campaign),
  }));
  const channel = PLATFORM_CHANNEL[read.platform];
  const at = read.now.toISOString();
  const list = JSON.stringify(entries);
  const campaigns = JSON.stringify([...new Set(read.rows.map((row) => row.campaignId))]);
  const done = await db.batch([
    db
      .prepare(
        `INSERT INTO spend_entries (id, month, spent_date, city, channel, account_campaign_id, campaign, amount, source,
           entered_by, entered_at)
         SELECT json_extract(value, '$.id'), substr(json_extract(value, '$.day'), 1, 7), json_extract(value, '$.day'),
           json_extract(value, '$.city'), ?1, json_extract(value, '$.campaignId'), json_extract(value, '$.campaign'),
           json_extract(value, '$.amount'), 'api', '${READER}', ?2
         FROM json_each(?3) WHERE true
         ON CONFLICT (channel, spent_date, account_campaign_id) WHERE source = 'api' DO UPDATE SET
           amount = excluded.amount, campaign = excluded.campaign, city = excluded.city,
           entered_at = excluded.entered_at, removed_at = NULL, removed_by = NULL
         WHERE removed_by = '${READER}' OR (removed_at IS NULL AND (amount <> excluded.amount
           OR campaign <> excluded.campaign OR city IS NOT excluded.city))`,
      )
      .bind(channel, at, list),
    // A day whose whole cost the account took back. A campaign it leaves out altogether keeps what was last read.
    db
      .prepare(
        `UPDATE spend_entries SET removed_by = '${READER}', removed_at = ?2
         WHERE source = 'api' AND channel = ?1 AND spent_date BETWEEN ?4 AND ?5 AND removed_at IS NULL
           AND account_campaign_id IN (SELECT value FROM json_each(?6))
           AND (spent_date, account_campaign_id) NOT IN
             (SELECT json_extract(value, '$.day'), json_extract(value, '$.campaignId') FROM json_each(?3))`,
      )
      .bind(channel, at, list, read.range.from, read.range.to, campaigns),
    db
      .prepare(
        `UPDATE spend_entries SET removed_by = '${READER}', removed_at = ?2
         WHERE source IN ('csv', 'manual') AND channel = ?1 AND spent_date BETWEEN ?3 AND ?4 AND removed_at IS NULL
           AND EXISTS (SELECT 1 FROM spend_entries account WHERE account.source = 'api'
             AND account.channel = spend_entries.channel AND account.spent_date = spend_entries.spent_date
             AND account.removed_at IS NULL AND ${SAME_CAMPAIGN("account.campaign", "spend_entries.campaign")})`,
      )
      .bind(channel, at, read.range.from, read.range.to),
  ]);
  return done.reduce((sum, result) => sum + result.meta.changes, 0);
}

/** Where the ads ran is kept apart: its list running past its pages leaves the rest to keep, and ops are told. */
async function placesRead(
  deps: AdSpendDeps,
  platform: keyof typeof PLATFORM_CHANNEL,
  places: AdsFound["places"],
): Promise<void> {
  const key = `ad_places:${platform}`;
  if (!("error" in places)) {
    await deps.resolveAlert(key);
    return;
  }
  deps.log.warn("ad_places_unread", { platform, error: places.error });
  await deps.alertOnce({
    key,
    message: ALERT_WORDS.marketing_unread({ figures: "places", platform: NAMES[platform], error: places.error }),
    link: "/marketing",
    after: FAILURES_BEFORE_ALERT,
  });
}

/** Each ad's figures, once its campaigns' cost is read: a failure leaves the campaigns' cost as read, and is told apart. */
async function readAds(
  db: D1Database,
  deps: AdSpendDeps,
  read: {
    readonly platform: keyof typeof PLATFORM_CHANNEL;
    readonly account: AdAccount;
    readonly range: DayRange;
    readonly budget: CallBudget;
    readonly now: Date;
  },
): Promise<void> {
  const { platform, range, budget } = read;
  if (!budget.spend(ADS_CALLS_PER_ACCOUNT)) return;
  const key = `ad_figures:${platform}`;
  const found = await read.account.readAds(range);
  const answer =
    "error" in found || found.days.length > 0 || !(await heldAdDays(db, platform, range))
      ? found
      : { error: "no figures at all for days that had some" };
  if ("error" in answer) {
    deps.log.warn("ad_figures_unread", { platform, error: answer.error });
    await deps.alertOnce({
      key,
      message: ALERT_WORDS.marketing_unread({ figures: "ads", platform: NAMES[platform], error: answer.error }),
      link: "/marketing",
      after: FAILURES_BEFORE_ALERT,
    });
    return;
  }
  await placesRead(deps, platform, answer.places);
  await keepAdFigures(db, { platform, range, found: answer, now: read.now });
  await copyAdPictures(db, { platform, found: answer, copy: deps.accounts.copyPicture, budget });
  await deps.resolveAlert(key);
}
