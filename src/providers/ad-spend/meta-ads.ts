// Meta's ads by the day (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): the ad account's insights a row an ad a
// day, over the last seven days for what single days do not add up to, by the place shown over the last seven days,
// and each ad's name and picture, under the same token as its campaigns' cost. Each list has its own pages, and the
// places running past theirs leave the rest to keep.

import { z } from "zod";
import { META_PAGES, type AdSpendSettings } from "../../config/ad-spend.ts";
import { addDays } from "../../lib/india-time.ts";
import { GRAPH_VERSION, refusalOf } from "../conversions/meta.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AdDay, AdName, AdPlace, AdPlaceName, AdsRead, AdWeek, DayRange } from "./index.ts";

type MetaAccount = NonNullable<AdSpendSettings["meta"]>;

const TIMEOUT_MS = 15_000;
/** The most rows Meta gives a page here: 30 days of 16 campaigns. */
export const PAGE_ROWS = 500;
/** Every state a campaign can be in: Meta leaves the archived and the deleted out unless they are asked for. */
export const ANY_STATUS = ["ACTIVE", "PAUSED", "ARCHIVED", "DELETED", "IN_PROCESS", "WITH_ISSUES"];

const Paging = z
  .object({ cursors: z.object({ after: z.string() }).optional(), next: z.string().optional() })
  .optional();
const count = z.coerce.number().int().nonnegative();
const Actions = z.array(z.object({ action_type: z.string(), value: count })).optional();

const AdDaySchema = z.object({
  ad_id: z.string(),
  ad_name: z.string(),
  campaign_id: z.string(),
  spend: z.coerce.number().nonnegative(),
  impressions: count.default(0),
  clicks: count.default(0),
  inline_link_clicks: count.optional(),
  actions: Actions,
  video_p100_watched_actions: Actions,
  date_start: z.iso.date(),
  account_currency: z.string(),
});

const AdWeekSchema = z.object({
  ad_id: z.string(),
  frequency: z.coerce.number().nonnegative().optional(),
  quality_ranking: z.string().optional(),
  engagement_rate_ranking: z.string().optional(),
  conversion_rate_ranking: z.string().optional(),
});

const AdPlaceSchema = z.object({
  ad_id: z.string(),
  spend: z.coerce.number().nonnegative(),
  impressions: count.default(0),
  clicks: count.default(0),
  platform_position: z.string(),
  date_start: z.iso.date(),
});

const AdSchema = z.object({
  id: z.string(),
  name: z.string(),
  campaign_id: z.string(),
  adset: z.object({ name: z.string() }).optional(),
  creative: z.object({ thumbnail_url: z.url().optional() }).optional(),
});

/** Meta's action names for those who reached our page, watched 3 seconds, and started a WhatsApp chat. */
const ARRIVED = "landing_page_view";
const VIEWED_3S = "video_view";
const CHAT_STARTED = "onsite_conversion.messaging_conversation_started_7d";

const actionOf = (actions: z.infer<typeof Actions>, type: string): number | null =>
  actions?.find((action) => action.action_type === type)?.value ?? null;

/** Meta's many places grouped in four. */
export function placeOf(position: string): AdPlaceName {
  if (position.includes("reels")) return "reels";
  if (position.includes("stor")) return "stories";
  if (position.includes("feed")) return "feed";
  return "other";
}

/** A rating Meta gives; "UNKNOWN", below 500 views, is none. */
const ratingOf = (rating: string | undefined): string | null =>
  rating === undefined || rating === "UNKNOWN" || rating === "" ? null : rating.toLowerCase();

/** The days back the places are read: older days keep what the reads of their own week gave. */
const PLACES_DAYS = 7;

interface Reader {
  readonly account: MetaAccount;
  readonly deps: VendorFetchDependencies;
  /** The most pages this list may take, and what it lists, for the words of a read past them. */
  readonly pages: number;
  readonly list: string;
}

/** Every page of one list, or why there is none: each page a call of the budget. */
async function all<T>(
  reader: Reader,
  path: string,
  params: Record<string, string>,
  row: z.ZodType<T>,
): Promise<readonly T[] | { readonly error: string }> {
  const rows: T[] = [];
  let after: string | null = null;
  const { account, deps, pages } = reader;
  for (let page = 0; page < pages; page += 1) {
    const query = new URLSearchParams({ ...params, limit: String(PAGE_ROWS), ...(after === null ? {} : { after }) });
    const answer = await vendorFetch(
      deps,
      { vendor: "meta-ads", step: "daily_ads", timeoutMs: TIMEOUT_MS },
      `https://graph.facebook.com/${GRAPH_VERSION}/act_${account.accountId}/${path}?${query.toString()}`,
      { headers: { Authorization: `Bearer ${account.token}` } },
    );
    if (answer instanceof VendorUnreachable) return { error: answer.message };
    const body: unknown = await answer.json().catch(() => null);
    if (!answer.ok) return { error: refusalOf(body, answer.status, account.token) };
    const read = z.object({ data: z.array(row), paging: Paging }).safeParse(body);
    if (!read.success) return { error: "an answer we cannot read" };
    rows.push(...read.data.data);
    after = read.data.paging?.next === undefined ? null : (read.data.paging.cursors?.after ?? null);
    if (after === null) return rows;
  }
  return { error: `more pages of ${reader.list} than one read may take` };
}

const ANY_STATUS_FILTER = JSON.stringify([{ field: "campaign.effective_status", operator: "IN", value: ANY_STATUS }]);

export async function readMetaAds(
  account: MetaAccount,
  deps: VendorFetchDependencies,
  { from, to }: DayRange,
): Promise<AdsRead> {
  const reader = { account, deps };
  const range = JSON.stringify({ since: from, until: to });
  const byDay = { level: "ad", time_increment: "1", time_range: range, filtering: ANY_STATUS_FILTER };
  const days = await all(
    { ...reader, pages: META_PAGES.days, list: "days" },
    "insights",
    {
      ...byDay,
      fields:
        "ad_id,ad_name,campaign_id,spend,impressions,clicks,inline_link_clicks,actions,video_p100_watched_actions,account_currency",
    },
    AdDaySchema,
  );
  if ("error" in days) return days;
  const other = days.find((row) => row.account_currency !== "INR");
  if (other !== undefined) return { error: `the account is in ${other.account_currency}, not rupees` };
  const week = JSON.stringify({ since: addDays(to, -6), until: to });
  const weeks = await all(
    { ...reader, pages: META_PAGES.weeks, list: "weeks" },
    "insights",
    {
      level: "ad",
      time_range: week,
      filtering: ANY_STATUS_FILTER,
      fields: "ad_id,frequency,quality_ranking,engagement_rate_ranking,conversion_rate_ranking",
    },
    AdWeekSchema,
  );
  if ("error" in weeks) return weeks;
  const weekBack = addDays(to, -(PLACES_DAYS - 1));
  const placesFrom = weekBack > from ? weekBack : from;
  const places = await all(
    { ...reader, pages: META_PAGES.places, list: "places" },
    "insights",
    {
      ...byDay,
      time_range: JSON.stringify({ since: placesFrom, until: to }),
      breakdowns: "publisher_platform,platform_position",
      fields: "ad_id,spend,impressions,clicks",
    },
    AdPlaceSchema,
  );
  const seen = [...new Set(days.map((row) => row.ad_id))];
  const ads =
    seen.length === 0
      ? []
      : await all(
          { ...reader, pages: META_PAGES.ads, list: "ads" },
          "ads",
          {
            fields: "id,name,campaign_id,adset{name},creative{thumbnail_url}",
            filtering: JSON.stringify([{ field: "id", operator: "IN", value: seen }]),
          },
          AdSchema,
        );
  if ("error" in ads) return ads;
  return foundOf(days, weeks, "error" in places ? places : { from: placesFrom, rows: places }, ads);
}

/** The account's answers as the ads' figures. */
function foundOf(
  days: readonly z.infer<typeof AdDaySchema>[],
  weeks: readonly z.infer<typeof AdWeekSchema>[],
  places:
    { readonly from: string; readonly rows: readonly z.infer<typeof AdPlaceSchema>[] } | { readonly error: string },
  ads: readonly z.infer<typeof AdSchema>[],
): AdsRead {
  return {
    days: days.map((row): AdDay => ({
      day: row.date_start,
      adId: row.ad_id,
      campaignId: row.campaign_id,
      amount: row.spend * 100,
      impressions: row.impressions,
      clicks: row.clicks,
      linkClicks: row.inline_link_clicks ?? 0,
      arrived: actionOf(row.actions, ARRIVED) ?? 0,
      views3s: actionOf(row.actions, VIEWED_3S),
      viewsToEnd: actionOf(row.video_p100_watched_actions, VIEWED_3S),
      chats: actionOf(row.actions, CHAT_STARTED),
    })),
    ads: namesOf(days, ads),
    weeks: weeks.map((row): AdWeek => ({
      adId: row.ad_id,
      frequency: row.frequency ?? null,
      quality: ratingOf(row.quality_ranking),
      engagement: ratingOf(row.engagement_rate_ranking),
      conversion: ratingOf(row.conversion_rate_ranking),
    })),
    places: "error" in places ? places : { from: places.from, rows: placesOf(places.rows) },
    shares: [],
  };
}

/** Each ad the days name, as the ads list gives it, else by the name its days carry. */
function namesOf(days: readonly z.infer<typeof AdDaySchema>[], ads: readonly z.infer<typeof AdSchema>[]): AdName[] {
  const listed = new Map(ads.map((ad) => [ad.id, ad]));
  const names = new Map<string, AdName>();
  for (const day of days) {
    const ad = listed.get(day.ad_id);
    names.set(day.ad_id, {
      adId: day.ad_id,
      campaignId: day.campaign_id,
      name: (ad?.name ?? day.ad_name).trim() || `Ad ${day.ad_id}`,
      adGroup: ad?.adset?.name ?? null,
      pictureUrl: ad?.creative?.thumbnail_url ?? null,
    });
  }
  return [...names.values()];
}

/** One row a day, ad and group of places. */
function placesOf(rows: readonly z.infer<typeof AdPlaceSchema>[]): AdPlace[] {
  const grouped = new Map<string, AdPlace>();
  for (const row of rows) {
    const place = placeOf(row.platform_position);
    const key = `${row.date_start} ${row.ad_id} ${place}`;
    const held = grouped.get(key);
    grouped.set(key, {
      day: row.date_start,
      adId: row.ad_id,
      place,
      amount: (held?.amount ?? 0) + row.spend * 100,
      impressions: (held?.impressions ?? 0) + row.impressions,
      clicks: (held?.clicks ?? 0) + row.clicks,
    });
  }
  return [...grouped.values()];
}
