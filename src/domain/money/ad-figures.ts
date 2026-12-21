// Each ad's figures, kept as an ad account gave them (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): every read
// writes its whole range again, as the platforms correct a day for weeks, beside the campaigns' Spend entries, which
// stay the campaign totals. An ad's name is the last read's; its picture is copied once, as Meta's address for it runs
// out.

import type { CallBudget } from "../../lib/call-budget.ts";
import type { AdsFound, DayRange } from "../../providers/ad-spend/index.ts";
import type { CopyPicture } from "../../providers/ad-spend/pictures.ts";
import { PLATFORM_CHANNEL } from "./spend-import.ts";

/** The most ads whose picture one read copies: one call each. */
const PICTURES_A_READ = 10;

/** As long as an ad's name or ad group is kept. */
const NAME_MAX = 120;

/** Whether the range held figures for this account: none at all after some is an answer not to trust. */
export async function heldAdDays(db: D1Database, platform: keyof typeof PLATFORM_CHANNEL, range: DayRange) {
  const held = await db
    .prepare("SELECT 1 FROM ad_days WHERE channel = ?1 AND spent_date BETWEEN ?2 AND ?3 LIMIT 1")
    .bind(PLATFORM_CHANNEL[platform], range.from, range.to)
    .first();
  return held !== null;
}

/** Writes the range's figures again from the account's answer. */
export async function keepAdFigures(
  db: D1Database,
  read: {
    readonly platform: keyof typeof PLATFORM_CHANNEL;
    readonly range: DayRange;
    readonly found: AdsFound;
    readonly now: Date;
  },
): Promise<void> {
  const channel = PLATFORM_CHANNEL[read.platform];
  const at = read.now.toISOString();
  const { from, to } = read.range;
  const days = JSON.stringify(read.found.days.map((day) => ({ ...day, amount: Math.round(day.amount) })));
  const ads = JSON.stringify(
    read.found.ads.map((ad) => ({
      ...ad,
      name: ad.name.trim().slice(0, NAME_MAX),
      adGroup: ad.adGroup?.trim().slice(0, NAME_MAX) ?? null,
    })),
  );
  const ofThisAccount = `SELECT ad_id FROM ads WHERE channel = '${channel}'`;
  await db.batch([
    db.prepare("DELETE FROM ad_days WHERE channel = ?1 AND spent_date BETWEEN ?2 AND ?3").bind(channel, from, to),
    db
      .prepare(
        `INSERT INTO ad_days (channel, spent_date, ad_id, account_campaign_id, amount, impressions, clicks, link_clicks,
           arrived, views_3s, views_to_end, chats, read_at)
         SELECT ?1, json_extract(value, '$.day'), json_extract(value, '$.adId'), json_extract(value, '$.campaignId'),
           json_extract(value, '$.amount'), json_extract(value, '$.impressions'), json_extract(value, '$.clicks'),
           json_extract(value, '$.linkClicks'), json_extract(value, '$.arrived'), json_extract(value, '$.views3s'),
           json_extract(value, '$.viewsToEnd'), json_extract(value, '$.chats'), ?2
         FROM json_each(?3) WHERE true
         ON CONFLICT (channel, spent_date, ad_id) DO UPDATE SET
           amount = ad_days.amount + excluded.amount, impressions = ad_days.impressions + excluded.impressions,
           clicks = ad_days.clicks + excluded.clicks`,
      )
      .bind(channel, at, days),
    db
      .prepare(
        `INSERT INTO ads (channel, ad_id, account_campaign_id, name, ad_group, read_at)
         SELECT ?1, json_extract(value, '$.adId'), json_extract(value, '$.campaignId'), json_extract(value, '$.name'),
           json_extract(value, '$.adGroup'), ?2
         FROM json_each(?3) WHERE true
         ON CONFLICT (channel, ad_id) DO UPDATE SET account_campaign_id = excluded.account_campaign_id,
           name = excluded.name, ad_group = excluded.ad_group, read_at = excluded.read_at`,
      )
      .bind(channel, at, ads),
    db.prepare(`DELETE FROM ad_weeks WHERE last_date = ?1 AND ad_id IN (${ofThisAccount})`).bind(to),
    db
      .prepare(
        `INSERT INTO ad_weeks (ad_id, last_date, frequency, quality_ranking, engagement_ranking, conversion_ranking,
           read_at)
         SELECT json_extract(value, '$.adId'), ?1, json_extract(value, '$.frequency'), json_extract(value, '$.quality'),
           json_extract(value, '$.engagement'), json_extract(value, '$.conversion'), ?2
         FROM json_each(?3) WHERE true
         ON CONFLICT (ad_id, last_date) DO NOTHING`,
      )
      .bind(to, at, JSON.stringify(read.found.weeks)),
    ...placeStatements(db, { found: read.found, to, ofThisAccount }, at),
    ...searchShareStatements(db, read, at),
  ]);
}

/** Where each ad was shown, written again from the first day read; held as they are where the places were not read. */
function placeStatements(
  db: D1Database,
  read: { readonly found: AdsFound; readonly to: string; readonly ofThisAccount: string },
  at: string,
): D1PreparedStatement[] {
  const { places } = read.found;
  if ("error" in places) return [];
  const rows = JSON.stringify(places.rows.map((place) => ({ ...place, amount: Math.round(place.amount) })));
  return [
    db
      .prepare(`DELETE FROM ad_places WHERE spent_date BETWEEN ?1 AND ?2 AND ad_id IN (${read.ofThisAccount})`)
      .bind(places.from, read.to),
    db
      .prepare(
        `INSERT INTO ad_places (spent_date, ad_id, place, amount, impressions, clicks, read_at)
         SELECT json_extract(value, '$.day'), json_extract(value, '$.adId'), json_extract(value, '$.place'),
           json_extract(value, '$.amount'), json_extract(value, '$.impressions'), json_extract(value, '$.clicks'), ?1
         FROM json_each(?2) WHERE true
         ON CONFLICT (spent_date, ad_id, place) DO NOTHING`,
      )
      .bind(at, rows),
  ];
}

/** Google's search shares for the range, written again; Meta has none. */
function searchShareStatements(
  db: D1Database,
  read: { readonly platform: keyof typeof PLATFORM_CHANNEL; readonly range: DayRange; readonly found: AdsFound },
  at: string,
): D1PreparedStatement[] {
  if (read.platform !== "google") return [];
  return [
    db.prepare("DELETE FROM search_share_days WHERE spent_date BETWEEN ?1 AND ?2").bind(read.range.from, read.range.to),
    db
      .prepare(
        `INSERT INTO search_share_days (spent_date, account_campaign_id, impressions, shown_share, budget_lost_share,
           rank_lost_share, read_at)
         SELECT json_extract(value, '$.day'), json_extract(value, '$.campaignId'), json_extract(value, '$.impressions'),
           json_extract(value, '$.shown'), json_extract(value, '$.budgetLost'), json_extract(value, '$.rankLost'), ?1
         FROM json_each(?2) WHERE true
         ON CONFLICT (spent_date, account_campaign_id) DO NOTHING`,
      )
      .bind(at, JSON.stringify(read.found.shares)),
  ];
}

/** Copies the pictures of ads that have none yet, a call of the budget each. */
export async function copyAdPictures(
  db: D1Database,
  read: {
    readonly platform: keyof typeof PLATFORM_CHANNEL;
    readonly found: AdsFound;
    readonly copy: CopyPicture;
    readonly budget: CallBudget;
  },
): Promise<void> {
  const { platform, found, copy, budget } = read;
  const channel = PLATFORM_CHANNEL[platform];
  const { results } = await db
    .prepare(
      `SELECT ad_id FROM ads WHERE channel = ?2 AND picture IS NULL AND ad_id IN (SELECT value FROM json_each(?1))
       LIMIT ${String(PICTURES_A_READ)}`,
    )
    .bind(JSON.stringify(found.ads.filter((ad) => ad.pictureUrl !== null).map((ad) => ad.adId)), channel)
    .all<{ ad_id: string }>();
  const urls = new Map(found.ads.map((ad) => [ad.adId, ad.pictureUrl]));
  for (const { ad_id: adId } of results) {
    const url = urls.get(adId);
    if (url === undefined || url === null || !budget.spend(1)) continue;
    const picture = await copy(url);
    if (picture !== null)
      await db
        .prepare("UPDATE ads SET picture = ?1 WHERE channel = ?2 AND ad_id = ?3")
        .bind(picture, channel, adId)
        .run();
  }
}
