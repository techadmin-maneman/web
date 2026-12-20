// What the Marketing page works out from its read (./marketing-api.ts): every column there is, each once, the three
// views, the totals over channels, and what holds a Google campaign or a Meta ad back against the limits Settings
// sets (docs/decisions/0425-the-marketing-page.md).

import { quantity } from "@maneman/web-kit/figures";
import { rupees } from "@maneman/web-kit/money";
import { marketing as copy } from "../content/marketing.ts";
import type { Figures, Marketing, MarketingRow } from "./marketing-api.ts";

export type ViewId = "cost" | "far" | "ads";
export type Level = "open" | "campaign" | "ad";
export type Group = keyof typeof copy.groups;

/** Rupees, to the rupee. */
export const whole = (paise: number): string => rupees(Math.round(paise / 100) * 100);

export interface Col {
  readonly id: keyof typeof copy.cols;
  readonly group: Group;
  readonly money?: true;
  /** Null shows a dash: nothing to divide, or nothing at all. */
  readonly of: (f: Figures) => number | null;
  readonly say: (n: number) => string;
}

type Key = "spend" | "views" | "clicks" | "visitors" | "leads" | "booked" | "done" | "fits";
type MoneyKey = "revenue" | "fit_revenue" | "service_revenue";
const per = (a: Key | MoneyKey, b: Key) => (f: Figures) => {
  const [top, under] = [f[a] ?? 0, f[b]];
  return under === 0 || top === 0 ? null : top / under;
};
const share = (a: Key, b: Key) => (f: Figures) => (f[b] === 0 ? null : (f[a] / f[b]) * 100);
const some = (k: Key | MoneyKey) => (f: Figures) => (f[k] === undefined || f[k] === 0 ? null : f[k]);
const pct = (places: number) => (n: number) => `${n.toFixed(places)}%`;
const count = (k: Key) => (f: Figures) => f[k];

export const COLS: readonly Col[] = [
  { id: "spend", group: "money", of: some("spend"), say: whole },
  { id: "visitors", group: "people", of: some("visitors"), say: quantity },
  { id: "leads", group: "people", of: count("leads"), say: quantity },
  { id: "cost_lead", group: "each", of: per("spend", "leads"), say: whole },
  { id: "booked", group: "people", of: count("booked"), say: quantity },
  { id: "cost_demo", group: "each", of: per("spend", "booked"), say: whole },
  { id: "done", group: "people", of: count("done"), say: quantity },
  { id: "fits", group: "people", of: count("fits"), say: quantity },
  { id: "cost_fit", group: "each", of: per("spend", "fits"), say: whole },
  { id: "revenue", group: "money", money: true, of: some("revenue"), say: whole },
  { id: "fit_revenue", group: "money", money: true, of: some("fit_revenue"), say: whole },
  { id: "service_revenue", group: "money", money: true, of: some("service_revenue"), say: whole },
  { id: "back", group: "money", money: true, of: per("revenue", "spend"), say: copy.perRupee },
  { id: "left_number", group: "steps", of: share("leads", "visitors"), say: pct(1) },
  { id: "step_booked", group: "steps", of: share("booked", "leads"), say: pct(0) },
  { id: "step_done", group: "steps", of: share("done", "booked"), say: pct(0) },
  { id: "step_fitted", group: "steps", of: share("fits", "done"), say: pct(0) },
  { id: "views", group: "ads", of: some("views"), say: quantity },
  { id: "clicks", group: "ads", of: some("clicks"), say: quantity },
  { id: "click_rate", group: "ads", of: (f) => (f.views === 0 ? null : (f.clicks / f.views) * 100), say: pct(1) },
  { id: "cost_click", group: "ads", of: per("spend", "clicks"), say: whole },
];
export const GROUPS: readonly Group[] = ["money", "people", "each", "steps", "ads"];
export const VIEW_IDS: readonly ViewId[] = ["cost", "far", "ads"];
export const VIEW_COLS: Readonly<Record<ViewId, readonly string[]>> = {
  cost: ["spend", "leads", "cost_lead", "fits", "cost_fit", "revenue"],
  far: ["visitors", "left_number", "step_booked", "step_done", "step_fitted"],
  ads: ["spend", "views", "clicks", "click_rate", "cost_click"],
};
/** The counts that open the people behind them, and the step each asks for. */
export const COUNTS = { leads: "leads", booked: "booked", done: "done", fits: "fits" } as const;

/** A row with no figures of its own: a total the page adds up. */
export interface Total {
  readonly id: "ads" | "listed" | "all";
  readonly now: Figures;
  readonly before: Figures;
}
export type Shown = MarketingRow | Total;
export const isTotal = (row: Shown): row is Total => !("kind" in row);

const KEYS = ["spend", "views", "clicks", "visitors", "leads", "booked", "done", "fits"] as const;
const MONEY = ["revenue", "fit_revenue", "service_revenue"] as const;
function plus(list: readonly Figures[], money: boolean): Figures {
  const sum = (k: Key | MoneyKey) => list.reduce((n, f) => n + (f[k] ?? 0), 0);
  const base = Object.fromEntries(KEYS.map((k) => [k, sum(k)])) as Record<Key, number>;
  return money ? { ...base, ...Object.fromEntries(MONEY.map((k) => [k, sum(k)])) } : base;
}
const totalOf = (id: Total["id"], rows: readonly MarketingRow[], money: boolean): Total => ({
  id,
  now: plus(
    rows.map((r) => r.now),
    money,
  ),
  before: plus(
    rows.map((r) => r.before),
    money,
  ),
});

/** Channels that are ads, whose spend the page counts as ad spend. */
export const isPaid = (row: MarketingRow): boolean => row.id.endsWith("_ads");
/** Channels with campaigns or campaign links under them. */
export const hasCampaigns = (row: MarketingRow): boolean =>
  row.rows.some((r) => r.kind === "campaign" || r.kind === "link");

export function totals(channels: readonly MarketingRow[], money: boolean) {
  return {
    ads: totalOf("ads", channels.filter(isPaid), money),
    listed: totalOf("listed", channels.filter(hasCampaigns), money),
    all: totalOf("all", channels, money),
  };
}

/** Its name as the page says it: a channel's, a row the read leaves unnamed, or its own. */
export function nameOf(row: MarketingRow, channelName: (id: string) => string): string {
  if (row.kind === "channel") return channelName(row.id);
  if (row.kind === "unmatched") return row.id === "unmatched" ? copy.rows.unmatched : copy.rows.noLink;
  if (row.kind === "unsplit") return copy.rows.unsplit;
  if (row.name !== "") return row.name;
  return copy.rows.unnamed;
}

export type Held = string | null;
interface Over {
  readonly what: string;
  readonly by: number;
}
/** Past a limit at or above it, or short of one it should reach: how far, as a share of the limit. */
const atLeast = (value: number | null, limit: number, what: string): Over | null =>
  value === null || value < limit ? null : { what, by: (value - limit) / limit };
const below = (value: number | null, limit: number, what: string): Over | null =>
  value === null || value >= limit ? null : { what, by: (limit - value) / limit };
const furthest = (overs: readonly (Over | null)[]): Held =>
  overs.reduce<Over | null>((most, o) => (o !== null && (most === null || o.by > most.by) ? o : most), null)?.what ??
  null;
const hundred = (n: number | null) => (n === null ? null : n * 100);
const ratio = (top: number | null, under: number | null) =>
  top === null || under === null || under === 0 ? null : (top / under) * 100;

export type Share = Marketing["search_shares"][number];
export type MetaAd = Marketing["meta_ads"][number];

/** A Google campaign's arrivals: our visitors for its clicks. */
export const arrivedOf = (row: MarketingRow): number | null => ratio(row.now.visitors, row.now.clicks);

export function googleHeld(share: Share, row: MarketingRow, limits: Marketing["limits"]): Held {
  return furthest([
    atLeast(hundred(share.budget_lost), limits.budget_lost, copy.held.budget),
    atLeast(hundred(share.rank_lost), limits.rank_lost, copy.held.rank),
    below(arrivedOf(row), limits.few_arrive, copy.held.arrive),
  ]);
}

/** What Meta alone says of an ad, worked out from its read. */
export function metaOf(ad: MetaAd) {
  return {
    opening: ratio(ad.views_3s, ad.impressions),
    end: ratio(ad.views_to_end, ad.impressions),
    arrived: ratio(ad.chats ?? ad.arrived, ad.link_clicks),
  };
}

export function metaHeld(ad: MetaAd, limits: Marketing["limits"]): Held {
  const { opening, arrived } = metaOf(ad);
  return furthest([
    atLeast(ad.frequency, limits.seen_often, copy.held.often),
    below(opening, limits.weak_opening, copy.held.opening),
    below(arrived, limits.few_arrive, copy.held.arrive),
  ]);
}

const RATED = [
  ["quality_ranking", "quality"],
  ["engagement_ranking", "engagement"],
  ["conversion_ranking", "conversion"],
] as const;
/** Meta's lowest rating where one is below average, else that all are average or better; null where none is given. */
export function ratingOf(ad: MetaAd): string | null {
  const given = RATED.filter(([k]) => ad[k] !== null);
  if (given.length === 0) return null;
  const low = given
    .map(([k, what]) => ({ what, n: /^below_average_(\d+)$/.exec(ad[k] ?? "")?.[1] }))
    .filter((r) => r.n !== undefined)
    .sort((a, b) => Number(a.n) - Number(b.n))[0];
  return low === undefined ? copy.rating.fine : copy.rating.low[low.what];
}
