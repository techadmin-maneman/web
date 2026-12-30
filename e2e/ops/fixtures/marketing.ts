// The Marketing page's answers as the API gives them (src/routes/ops/marketing.ts): two Google campaigns, one with
// spend the account does not split by ad, a Meta campaign of two ads, a campaign link under Society, Referral with no
// campaigns, and the ad accounts' and GA4's days beside them. Each campaign adds up its ads and each channel its rows.
// Every name and figure is made up.

import type { OpsReply } from "../answer.ts";
import { AD_LIMITS } from "../../../src/policy/ad-limits.ts";

export type MarketingRead = OpsReply<"/api/growth/marketing">;
type Channel = MarketingRead["channels"][number];
type Campaign = Channel["rows"][number];
type Ad = Campaign["rows"][number];
type Figures = Ad["now"];
type Person = OpsReply<"/api/growth/marketing/people">["people"][number];

export const DAYS = { from: "2027-01-13", to: "2027-01-19" } as const;
export const BEFORE = { from: "2027-01-06", to: "2027-01-12" } as const;
/** Wednesday 20 January 2027, 11:30 am in India: the page opens on the seven days to yesterday, DAYS. */
export const NOW = "2027-01-20T06:00:00.000Z";
export const LINK_ID = "5b0c7e2a-3f41-4d8e-9a6b-2c1d0e9f8a71";
/** An invented picture, a band across a dark ground, so a picture shown can be seen. */
const PICTURE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAgklEQVR42q3U3QnAIAxG0TtOH/rYubpXR+lWLRSKqInJpxDxDw6iJtzXWca2H1pQQbLVgTSrDwmWCWUt3rbE4uvmLf7RpEU5mbGo5rJFu6RZdFcFC2sja+GcNmXhX2HcYviuQYvIZ4tYBDNgaBFPS98iVSsci2wBWwZZFlqpXwa11gMBZzl/Qk/HsQAAAABJRU5ErkJggg==";

const COUNTS = ["spend", "views", "clicks", "visitors", "leads", "booked", "done", "fits"] as const;
const MONEY = ["revenue", "fit_revenue", "service_revenue"] as const;

/** Figures with those not given at nothing; revenue is the fits' and the services' together. */
const f = (given: Partial<Record<(typeof COUNTS)[number] | "fit_revenue" | "service_revenue", number>>): Figures => {
  const base = Object.fromEntries(COUNTS.map((k) => [k, given[k] ?? 0])) as Record<(typeof COUNTS)[number], number>;
  const fit = given.fit_revenue ?? 0;
  const service = given.service_revenue ?? 0;
  return { ...base, revenue: fit + service, fit_revenue: fit, service_revenue: service };
};

const plus = (list: readonly Figures[]): Figures =>
  Object.fromEntries(
    [...COUNTS, ...MONEY].map((k) => [k, list.reduce((n, each) => n + (each[k] ?? 0), 0)]),
  ) as unknown as Figures;

const ad = (id: string, name: string, group: string | null, now: Figures, before: Figures): Ad => ({
  id,
  kind: id === "unsplit" ? "unsplit" : id === "unmatched" || id === "no_link" ? "unmatched" : "ad",
  name,
  group,
  now,
  before,
});

function campaign(id: string, name: string, rows: readonly Ad[], kind: Campaign["kind"] = "campaign"): Campaign {
  return {
    id,
    kind,
    name,
    group: null,
    now: plus(rows.map((r) => r.now)),
    before: plus(rows.map((r) => r.before)),
    rows: [...rows],
  };
}

/** A line of a channel with no ads beneath it: its figures are its own. */
const alone = (id: string, kind: Campaign["kind"], name: string, now: Figures, before: Figures): Campaign => ({
  id,
  kind,
  name,
  group: null,
  now,
  before,
  rows: [],
});

const channel = (id: string, rows: readonly Campaign[], own?: { now: Figures; before: Figures }): Channel => ({
  id,
  kind: "channel",
  name: "",
  group: null,
  now: own?.now ?? plus(rows.map((r) => r.now)),
  before: own?.before ?? plus(rows.map((r) => r.before)),
  rows: [...rows],
});

export const HAIRLINE = "Natural hairline, no surgery";
export const SAME_DAY = "Walk out with hair today";
export const GURGAON = "Hair systems, Gurgaon";
export const BRAND = "Brand, Delhi";
export const REEL = "Before and after, in a Reel";
export const NOTE = "A founder’s note";
export const REPUBLIC = "Republic Day, everyday looks";
export const STALL = "RWA stall, Sector 56";

const GOOGLE = channel("google_ads", [
  campaign("campaign:g-1", GURGAON, [
    ad(
      "ad:1001",
      HAIRLINE,
      "Hair patch",
      f({
        spend: 2_400_000,
        views: 18_000,
        clicks: 640,
        visitors: 410,
        leads: 9,
        booked: 5,
        done: 4,
        fits: 2,
        fit_revenue: 6_400_000,
        service_revenue: 600_000,
      }),
      f({
        spend: 2_000_000,
        views: 15_000,
        clicks: 520,
        visitors: 330,
        leads: 7,
        booked: 4,
        done: 3,
        fits: 1,
        fit_revenue: 3_200_000,
      }),
    ),
    ad(
      "ad:1002",
      SAME_DAY,
      "Hair patch",
      f({ spend: 1_100_000, views: 9_000, clicks: 260, visitors: 150, leads: 3, booked: 1, done: 1 }),
      f({ spend: 900_000, views: 8_000, clicks: 240, visitors: 140, leads: 2, booked: 1 }),
    ),
  ]),
  campaign("campaign:g-2", BRAND, [
    ad(
      "ad:2001",
      "Mane Man, hair systems",
      "Brand",
      f({
        spend: 500_000,
        views: 4_000,
        clicks: 210,
        visitors: 160,
        leads: 4,
        booked: 2,
        done: 2,
        fits: 1,
        fit_revenue: 3_200_000,
        service_revenue: 300_000,
      }),
      f({
        spend: 400_000,
        views: 3_500,
        clicks: 180,
        visitors: 130,
        leads: 3,
        booked: 2,
        done: 1,
        fits: 1,
        fit_revenue: 3_200_000,
      }),
    ),
    ad(
      "unsplit",
      "",
      null,
      f({ spend: 200_000, views: 1_500, clicks: 40 }),
      f({ spend: 150_000, views: 1_200, clicks: 30 }),
    ),
  ]),
  alone("unmatched", "unmatched", "", f({ visitors: 20, leads: 1 }), f({ visitors: 15, leads: 1 })),
]);

const META = channel("meta_ads", [
  campaign("campaign:m-1", REPUBLIC, [
    ad(
      "ad:3001",
      REEL,
      "Gurgaon, 25 to 45",
      f({
        spend: 1_200_000,
        views: 60_000,
        clicks: 900,
        visitors: 380,
        leads: 6,
        booked: 3,
        done: 2,
        fits: 1,
        fit_revenue: 3_200_000,
        service_revenue: 200_000,
      }),
      f({
        spend: 1_000_000,
        views: 52_000,
        clicks: 760,
        visitors: 300,
        leads: 5,
        booked: 2,
        done: 2,
        fits: 1,
        fit_revenue: 3_200_000,
      }),
    ),
    ad(
      "ad:3002",
      NOTE,
      "Delhi, 30 to 50",
      f({ spend: 600_000, views: 41_000, clicks: 300, visitors: 90, leads: 1 }),
      f({ spend: 700_000, views: 45_000, clicks: 350, visitors: 120, leads: 2, booked: 1, done: 1 }),
    ),
  ]),
  alone("unmatched", "unmatched", "", f({ visitors: 30, leads: 2 }), f({ visitors: 25, leads: 1 })),
]);

const SOCIETY = channel("society", [
  alone(`link:${LINK_ID}`, "link", STALL, f({ spend: 300_000, leads: 2, booked: 1, done: 1 }), f({ leads: 1 })),
  alone("no_link", "unmatched", "", f({ leads: 1 }), f({})),
]);

const REFERRAL = channel("referral", [], {
  now: f({ leads: 3, booked: 2, done: 1, fits: 1, fit_revenue: 3_200_000 }),
  before: f({ leads: 2, booked: 1 }),
});

const week = (from: string) =>
  Array.from({ length: 7 }, (_, i) => {
    const day = new Date(`${from}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + i);
    return day.toISOString().slice(0, 10);
  });

const SPEND_DAYS = week(DAYS.from).map((day, i) => ({
  day,
  google_ads: 600_000,
  meta_ads: i === 0 ? 300_000 : 250_000,
  leads: [4, 3, 5, 2, 4, 3, 5][i] ?? 0,
  booked: [2, 1, 2, 1, 2, 1, 2][i] ?? 0,
}));
const SPEND_DAYS_BEFORE = week(BEFORE.from).map((day, i) => ({
  day,
  google_ads: i === 6 ? 450_000 : 500_000,
  meta_ads: i === 6 ? 200_000 : 250_000,
  leads: [3, 3, 3, 3, 3, 3, 2][i] ?? 0,
  booked: [2, 1, 2, 1, 2, 1, 1][i] ?? 0,
}));

/** Each day both ad accounts' clicks, GA4's sessions and our visitors, adding up to the channels'; on the fourth day GA4
 * has far fewer of Google's. No page said whether it was on screen on the first three. */
const SOURCES = week(DAYS.from).flatMap((day, i) => [
  {
    day,
    channel: "google_ads" as const,
    clicks: i < 5 ? 164 : 165,
    sessions: i === 3 ? 60 : 110,
    visitors: i < 5 ? 106 : 105,
    seen: i < 3 ? null : 101,
  },
  {
    day,
    channel: "meta_ads" as const,
    clicks: i < 4 ? 171 : 172,
    sessions: 75,
    visitors: i < 3 ? 72 : 71,
    seen: i < 3 ? null : 52,
  },
]);

const READ_AT = "2027-01-20T00:30:00.000Z";

export const READ: MarketingRead = {
  days: { ...DAYS },
  before: { ...BEFORE },
  money: true,
  channels: [GOOGLE, META, SOCIETY, REFERRAL],
  spend_days: SPEND_DAYS,
  spend_days_before: SPEND_DAYS_BEFORE,
  sources: SOURCES,
  search_shares: [
    { campaign_id: "g-1", shown: 0.62, budget_lost: 0.27, rank_lost: 0.11 },
    { campaign_id: "g-2", shown: 0.91, budget_lost: 0.02, rank_lost: 0.07 },
  ],
  meta_ads: [
    {
      ad_id: "3001",
      impressions: 60_000,
      link_clicks: 900,
      arrived: 610,
      views_3s: 21_000,
      views_to_end: 4_200,
      chats: null,
      frequency: 2.1,
      quality_ranking: "above_average",
      engagement_ranking: "average",
      conversion_ranking: "average",
      picture: PICTURE,
    },
    {
      ad_id: "3002",
      impressions: 41_000,
      link_clicks: 300,
      arrived: 90,
      views_3s: 6_000,
      views_to_end: 800,
      chats: null,
      frequency: 4.6,
      quality_ranking: "below_average_35",
      engagement_ranking: "average",
      conversion_ranking: "below_average_20",
      picture: null,
    },
  ],
  meta_places: [
    { place: "reels", spend: 1_000_000, impressions: 70_000, clicks: 800 },
    { place: "feed", spend: 600_000, impressions: 25_000, clicks: 350 },
    { place: "stories", spend: 200_000, impressions: 6_000, clicks: 50 },
  ],
  meta_places_failing: false,
  reads: [
    { source: "google_ads", read_at: READ_AT, failing: false, set_up: true },
    { source: "meta_ads", read_at: READ_AT, failing: false, set_up: true },
    { source: "ga4", read_at: READ_AT, failing: false, set_up: true },
  ],
  limits: { ...AD_LIMITS },
};

const bare = (figures: Figures): Figures =>
  Object.fromEntries(Object.entries(figures).filter(([k]) => !(MONEY as readonly string[]).includes(k))) as Figures;
const bareAd = (row: Ad): Ad => ({ ...row, now: bare(row.now), before: bare(row.before) });
const bareCampaign = (row: Campaign): Campaign => ({ ...bareAd(row), rows: row.rows.map(bareAd) });
const bareChannel = (row: Channel): Channel => ({ ...bareAd(row), rows: row.rows.map(bareCampaign) });

/** The read as someone who may not see money gets it: no revenue anywhere. */
export const WITHOUT_MONEY: MarketingRead = {
  ...READ,
  money: false,
  channels: READ.channels.map(bareChannel),
};

/** GA4 with no property named: no sessions, and nothing read. */
export const NO_GA4: MarketingRead = {
  ...READ,
  sources: SOURCES.map((s) => ({ ...s, sessions: null })),
  reads: READ.reads.map((r) => (r.source === "ga4" ? { ...r, read_at: null, set_up: false } : r)),
};

/** Meta's last read failed (its sign-in, say): what it gave last stays, with when. */
export const META_FAILING: MarketingRead = {
  ...READ,
  reads: READ.reads.map((r) => (r.source === "meta_ads" ? { ...r, failing: true } : r)),
};

/** Where Meta's ads ran has not been read since, its other figures read well. */
export const PLACES_FAILING: MarketingRead = { ...READ, meta_places_failing: true };

/** Nothing spent and nobody came. */
export const NOTHING: MarketingRead = {
  ...READ,
  channels: [],
  spend_days: [],
  spend_days_before: [],
  sources: [],
  search_shares: [],
  meta_ads: [],
  meta_places: [],
};

const person = (id: string, name: string, step: Person["step"], joined: string): Person => ({
  id,
  name,
  mobile: "+919810000011",
  status: step === "booked" ? "booked" : "contacted",
  channel: "society",
  campaign: STALL,
  joined_at: joined,
  last: null,
  reach: "whatsapp",
  step,
  place: "Gurgaon",
});

/** The two the stall's campaign link brought, the latest first. */
export const STALL_PEOPLE: OpsReply<"/api/growth/marketing/people"> = {
  people: [
    person("6a1f0c4e-7b2d-4e9a-8c3f-1d2e3f4a5b61", "Rohan Mehra", "booked", "2027-01-17T09:15:00.000Z"),
    person("6a1f0c4e-7b2d-4e9a-8c3f-1d2e3f4a5b62", "Karan Sethi", "talking", "2027-01-14T11:40:00.000Z"),
  ],
};

/** Spend on each of `n` days from `from`, uneven from day to day. */
const spendFrom = (from: string, n: number, shift: number) =>
  Array.from({ length: n }, (_, i) => {
    const day = new Date(`${from}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + i);
    return {
      day: day.toISOString().slice(0, 10),
      google_ads: 400_000 + ((i * 7 + shift) % 9) * 50_000,
      meta_ads: 200_000 + ((i * 5 + shift) % 7) * 40_000,
      leads: 2 + ((i + shift) % 5),
      booked: 1 + ((i + shift) % 3),
    };
  });

/** Last month, December: 31 days whose dates are written with their year, against the 31 before. */
export const LAST_MONTH: MarketingRead = {
  ...READ,
  days: { from: "2026-12-01", to: "2026-12-31" },
  before: { from: "2026-10-31", to: "2026-11-30" },
  spend_days: spendFrom("2026-12-01", 31, 0),
  spend_days_before: spendFrom("2026-10-31", 31, 3),
};

/** Since launch: every day from the first spend, 79 of them, with nothing to compare. */
export const SINCE_LAUNCH: MarketingRead = {
  ...READ,
  days: { from: null, to: DAYS.to },
  before: null,
  spend_days: spendFrom("2026-11-02", 79, 1),
  spend_days_before: [],
};
