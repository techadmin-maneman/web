// What the Marketing page shows beside its table (docs/decisions/0426-the-marketing-page.md): the ad accounts' spend by
// day; per paid channel and day, the accounts' clicks, GA4's sessions and our own site visitors, none taken as the
// truth; how much of the searches each Google campaign was shown in, and why not; how Meta's ads were seen, and where
// they ran; and when each source was last read.

import { indiaDateSql } from "../../lib/india-time.ts";
import { touchChannel } from "../../policy/channels.ts";
import { channelOf, PAID, peopleIn, type Days, type MarketingChannel } from "./marketing.ts";

export interface SpendDay {
  readonly day: string;
  /** Paise before GST, by paid channel. */
  readonly google_ads: number;
  readonly meta_ads: number;
  /** The people the two channels brought whose first lead came that day, and those of them who have booked since. */
  readonly leads: number;
  readonly booked: number;
}

/**
 * The ad accounts' spend on each day with any, typed spend on those channels among it, and the leads the two brought:
 * every day with either.
 */
export async function spendByDay(db: D1Database, days: Days): Promise<readonly SpendDay[]> {
  const [{ results }, people] = await Promise.all([
    db
      .prepare(
        `SELECT spent_date AS day, SUM(CASE WHEN channel = 'google_ads' THEN amount ELSE 0 END) AS google_ads,
         SUM(CASE WHEN channel = 'meta_ads' THEN amount ELSE 0 END) AS meta_ads
       FROM spend_entries
       WHERE removed_at IS NULL AND spent_date >= ?1 AND spent_date < ?2 AND channel IN ('google_ads', 'meta_ads')
       GROUP BY spent_date`,
      )
      .bind(days.fromDate, days.toDate)
      .all<Pick<SpendDay, "day" | "google_ads" | "meta_ads">>(),
    peopleIn(db, days),
  ]);
  const found = new Map<string, SpendDay>(results.map((row) => [row.day, { ...row, leads: 0, booked: 0 }]));
  for (const person of people) {
    if (!PAID.includes(channelOf(person.channel))) continue;
    const day = found.get(person.day) ?? { day: person.day, google_ads: 0, meta_ads: 0, leads: 0, booked: 0 };
    found.set(person.day, { ...day, leads: day.leads + 1, booked: day.booked + person.booked });
  }
  return [...found.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export interface SourcesDay {
  readonly day: string;
  readonly channel: MarketingChannel;
  /** The ad account's clicks, Meta's on the ad's link; GA4's sessions, null before GA4 was read; our own site visitors. */
  readonly clicks: number;
  readonly sessions: number | null;
  readonly visitors: number;
  /** Those of our visitors whose page was on screen; null before any landing said. */
  readonly seen: number | null;
}

/** Per paid channel and day, the three counts of people who came, and our own whose page was on screen. */
export async function sourcesByDay(db: D1Database, days: Days, ga4Read: boolean): Promise<readonly SourcesDay[]> {
  const [clicks, sessions, visitors, ga4First, toldFirst] = await Promise.all([
    db
      .prepare(
        `SELECT spent_date AS day, channel, SUM(COALESCE(link_clicks, clicks)) AS n FROM ad_days
         WHERE spent_date >= ?1 AND spent_date < ?2 GROUP BY 1, 2`,
      )
      .bind(days.fromDate, days.toDate)
      .all<{ day: string; channel: string; n: number }>(),
    db
      .prepare(
        `SELECT session_date AS day, source, medium, campaign, SUM(sessions) AS n FROM site_session_days
         WHERE session_date >= ?1 AND session_date < ?2 GROUP BY 1, 2, 3, 4`,
      )
      .bind(days.fromDate, days.toDate)
      .all<{ day: string; source: string; medium: string; campaign: string; n: number }>(),
    db
      .prepare(
        `SELECT ${indiaDateSql("at")} AS day, channel, COUNT(DISTINCT COALESCE(visitor_id, id)) AS n,
           COUNT(DISTINCT CASE WHEN on_screen = 1 THEN COALESCE(visitor_id, id) END) AS seen FROM touches
         WHERE via = 'site' AND at >= ?1 AND at < ?2 AND channel IN ('google_ads', 'meta_ads') GROUP BY 1, 2`,
      )
      .bind(days.since, days.until)
      .all<{ day: string; channel: string; n: number; seen: number }>(),
    db.prepare("SELECT MIN(session_date) AS day FROM site_session_days").first<{ day: string | null }>(),
    db
      .prepare(`SELECT ${indiaDateSql("MIN(at)")} AS day FROM touches WHERE on_screen IS NOT NULL`)
      .first<{ day: string | null }>(),
  ]);
  // Before GA4's first day kept, there is no count to give, not a count of none.
  const first = ga4First?.day ?? null;
  const counted = (day: string) => ga4Read && first !== null && day >= first;
  // Nor of the pages on screen, until the day after a landing first said whether its page was: that day is told in part.
  const firstTold = toldFirst?.day ?? null;
  const told = (day: string) => firstTold !== null && day > firstTold;
  const none = { clicks: 0, sessions: 0, visitors: 0, seen: 0 };
  const found = new Map<string, typeof none>();
  const add = (day: string, channel: MarketingChannel, field: keyof typeof none, n: number) => {
    if (!PAID.includes(channel)) return;
    const key = `${day}|${channel}`;
    const each = found.get(key) ?? { ...none };
    each[field] += n;
    found.set(key, each);
  };
  for (const row of clicks.results) add(row.day, channelOf(row.channel), "clicks", row.n);
  for (const row of visitors.results) {
    add(row.day, channelOf(row.channel), "visitors", row.n);
    add(row.day, channelOf(row.channel), "seen", row.seen);
  }
  for (const row of sessions.results) add(row.day, channelOf(gaChannel(row)), "sessions", row.n);
  return [...found.entries()]
    .map(([key, each]) => {
      const [day = "", channel = "direct"] = key.split("|");
      return {
        day,
        channel: channelOf(channel),
        ...each,
        sessions: counted(day) ? each.sessions : null,
        seen: told(day) ? each.seen : null,
      };
    })
    .sort((a, b) => b.day.localeCompare(a.day) || PAID.indexOf(a.channel) - PAID.indexOf(b.channel));
}

/** GA4's "(not set)" and "(none)" are no value. */
const gaValue = (value: string): string | null => (/^\(.*\)$/.test(value) || value === "" ? null : value);

/** The channel a GA4 session's source, medium and campaign would give a touch carrying them, by the same rule. */
function gaChannel(row: { source: string; medium: string; campaign: string }): string {
  return touchChannel({
    utmSource: gaValue(row.source),
    utmMedium: gaValue(row.medium),
    utmCampaign: gaValue(row.campaign),
    gclid: null,
    gbraid: null,
    wbraid: null,
    fbclid: null,
    ctwaClid: null,
    referrer: null,
    code: null,
    declared: null,
    via: "site",
  });
}

export interface SearchShare {
  readonly campaign_id: string;
  /** Shares of 1 over the days, each day weighed by its impressions; null where Google gave none. */
  readonly shown: number | null;
  readonly budget_lost: number | null;
  readonly rank_lost: number | null;
}

/** How much of the searches each Google search campaign could have shown in it was shown in, and why not. */
export async function searchShares(db: D1Database, days: Days): Promise<readonly SearchShare[]> {
  const weighed = (share: string) =>
    `SUM(${share} * impressions) / NULLIF(SUM(CASE WHEN ${share} IS NOT NULL THEN impressions END), 0)`;
  const { results } = await db
    .prepare(
      `SELECT account_campaign_id AS campaign_id, ${weighed("shown_share")} AS shown,
         ${weighed("budget_lost_share")} AS budget_lost, ${weighed("rank_lost_share")} AS rank_lost
       FROM search_share_days WHERE spent_date >= ?1 AND spent_date < ?2
       GROUP BY account_campaign_id HAVING SUM(impressions) > 0`,
    )
    .bind(days.fromDate, days.toDate)
    .all<SearchShare>();
  return results;
}

export interface MetaAd {
  readonly ad_id: string;
  readonly impressions: number;
  readonly link_clicks: number | null;
  readonly arrived: number | null;
  readonly views_3s: number | null;
  readonly views_to_end: number | null;
  readonly chats: number | null;
  /** Over the seven days to the last day chosen: how often each person saw it, and Meta's three ratings. */
  readonly frequency: number | null;
  readonly quality_ranking: string | null;
  readonly engagement_ranking: string | null;
  readonly conversion_ranking: string | null;
  /** Our own copy of the ad's picture, a data: address, null until it is copied. */
  readonly picture: string | null;
}

/** Each Meta ad that ran in the days: how it was seen, clicked and reached, and its week's figures to the last day. */
export async function metaAds(db: D1Database, days: Days): Promise<readonly MetaAd[]> {
  const { results } = await db
    .prepare(
      `SELECT d.ad_id, SUM(d.impressions) AS impressions, SUM(d.link_clicks) AS link_clicks, SUM(d.arrived) AS arrived,
         SUM(d.views_3s) AS views_3s, SUM(d.views_to_end) AS views_to_end, SUM(d.chats) AS chats,
         w.frequency, w.quality_ranking, w.engagement_ranking, w.conversion_ranking, a.picture
       FROM ad_days d
       LEFT JOIN ads a ON a.channel = 'meta_ads' AND a.ad_id = d.ad_id
       LEFT JOIN ad_weeks w ON w.ad_id = d.ad_id AND w.last_date = (
         SELECT MAX(x.last_date) FROM ad_weeks x WHERE x.ad_id = d.ad_id AND x.last_date < ?2)
       WHERE d.channel = 'meta_ads' AND d.spent_date >= ?1 AND d.spent_date < ?2
       GROUP BY d.ad_id
       ORDER BY SUM(d.amount) DESC`,
    )
    .bind(days.fromDate, days.toDate)
    .all<MetaAd>();
  return results;
}

export interface Place {
  readonly place: string;
  readonly spend: number;
  readonly impressions: number;
  readonly clicks: number;
}

/** Where Meta showed the ads in the days: Reels, Feed, Stories and the rest. */
export async function metaPlaces(db: D1Database, days: Days): Promise<readonly Place[]> {
  const { results } = await db
    .prepare(
      `SELECT place, SUM(amount) AS spend, SUM(impressions) AS impressions, SUM(clicks) AS clicks FROM ad_places
       WHERE spent_date >= ?1 AND spent_date < ?2 GROUP BY place ORDER BY SUM(amount) DESC`,
    )
    .bind(days.fromDate, days.toDate)
    .all<Place>();
  return results;
}

export interface SourceRead {
  readonly source: "google_ads" | "meta_ads" | "ga4";
  /** When it last gave figures, null where never; and whether its last read failed. */
  readonly read_at: string | null;
  readonly failing: boolean;
}

/** When each source last gave figures, and whether its read has since failed; and whether where Meta's ads ran has. */
export async function sourceReads(
  db: D1Database,
): Promise<{ readonly reads: readonly SourceRead[]; readonly placesFailing: boolean }> {
  const [reads, alerts] = await Promise.all([
    db
      .prepare(
        `SELECT 'google_ads' AS source, MAX(read_at) AS read_at FROM ad_days WHERE channel = 'google_ads'
         UNION ALL SELECT 'meta_ads', MAX(read_at) FROM ad_days WHERE channel = 'meta_ads'
         UNION ALL SELECT 'ga4', MAX(read_at) FROM site_session_days`,
      )
      .all<{ source: SourceRead["source"]; read_at: string | null }>(),
    db
      .prepare(
        `SELECT key FROM alerts WHERE resolved_at IS NULL
           AND key IN ('ad_spend:google', 'ad_figures:google', 'ad_spend:meta', 'ad_figures:meta', 'site_sessions:ga4',
             'ad_places:meta')`,
      )
      .all<{ key: string }>(),
  ]);
  // A sign-in that fails stops at the cost read, before the ads are read, so its alert counts too.
  const ALERTS = {
    google_ads: ["ad_spend:google", "ad_figures:google"],
    meta_ads: ["ad_spend:meta", "ad_figures:meta"],
    ga4: ["site_sessions:ga4"],
  };
  const open = new Set(alerts.results.map((alert) => alert.key));
  return {
    reads: reads.results.map((read) => ({ ...read, failing: ALERTS[read.source].some((key) => open.has(key)) })),
    placesFailing: open.has("ad_places:meta"),
  };
}
