// What each channel, campaign and ad cost and brought, for the Marketing page
// (docs/decisions/0426-the-marketing-page.md). People are those whose first lead came in the days chosen, under the
// channel ADR 0421's one rule gives them and the ad their first touch names; their demos, first fits and revenue are
// all they have done and paid since, before GST and less refunds (docs/decisions/0393-fit-revenue-and-total-revenue.md).
// Spend is the ad accounts' by ad beside spend_entries' campaign totals, and our own site visitors are counted from the
// touches of the days. Records marked as tests are left out.

import { indiaDateSql } from "../../lib/india-time.ts";
import { CHANNELS, clientChannelSql, type ChannelCode } from "../../policy/channels.ts";
import { NET } from "./acquisition.ts";
import { CREDITS_USED } from "./spend.ts";

/** A channel as the page shows it: the paid ones it does not name are one line. */
export type MarketingChannel = Exclude<ChannelCode, "reddit_ads" | "chatgpt_ads">;

export const PAID: readonly MarketingChannel[] = ["google_ads", "meta_ads"];

export interface Figures {
  /** Paise, before GST. */
  spend: number;
  /** How many times the ads were shown, and clicked. */
  views: number;
  clicks: number;
  /** Our own site visitors in the days. */
  visitors: number;
  leads: number;
  booked: number;
  done: number;
  fits: number;
  /** All the people have paid to date, then the first fits' and the rest: paise, before GST, less refunds. */
  revenue: number;
  fit_revenue: number;
  service_revenue: number;
}

/**
 * A line of the table: a channel; a campaign, a campaign link, or the people no ad matched; an ad, or the spend an
 * account does not split by ad.
 */
type RowKind = "channel" | "campaign" | "link" | "unmatched" | "ad" | "unsplit";

export interface MarketingRow {
  readonly id: string;
  readonly kind: RowKind;
  readonly name: string;
  /** A Google ad's ad group, or a Meta ad's ad set. */
  readonly group: string | null;
  readonly now: Figures;
  readonly before: Figures;
  readonly rows: readonly MarketingRow[];
}

export interface Days {
  /** The instants the days run between, and their first and last dates and the day after. */
  readonly since: string;
  readonly until: string;
  readonly fromDate: string;
  readonly toDate: string;
}

const noFigures = (): Figures => ({
  spend: 0,
  views: 0,
  clicks: 0,
  visitors: 0,
  leads: 0,
  booked: 0,
  done: 0,
  fits: 0,
  revenue: 0,
  fit_revenue: 0,
  service_revenue: 0,
});

const FIGURE_KEYS = Object.keys(noFigures()) as (keyof Figures)[];

function addInto(into: Figures, more: Partial<Figures>): void {
  for (const key of FIGURE_KEYS) into[key] += more[key] ?? 0;
}

export function channelOf(code: string | null): MarketingChannel {
  const found = CHANNELS.find((each) => each.code === code)?.code ?? "direct";
  return found === "reddit_ads" || found === "chatgpt_ads" ? "other_ads" : found;
}

interface Ad {
  readonly channel: string;
  readonly ad_id: string;
  readonly account_campaign_id: string;
  readonly name: string;
  readonly ad_group: string | null;
}

/** Finds the ad a visit names: by its ID, a WhatsApp ad's by the chat's, else by a name no other ad of the channel has. */
function adFinder(ads: readonly Ad[]) {
  const byId = new Map(ads.map((ad) => [`${ad.channel}:${ad.ad_id}`, ad]));
  const named = new Map<string, Ad | null>();
  for (const ad of ads) {
    const key = `${ad.channel}:${ad.name.trim().toLowerCase()}`;
    named.set(key, named.has(key) ? null : ad);
  }
  return (channel: string, content: string | null, adSource: string | null): Ad | null => {
    for (const id of [content, adSource]) {
      const found = id === null ? undefined : byId.get(`${channel}:${id.trim()}`);
      if (found !== undefined) return found;
    }
    if (content === null) return null;
    return named.get(`${channel}:${content.trim().toLowerCase()}`) ?? null;
  };
}

export interface Person {
  readonly person_id: string;
  /** The day in India their first lead came. */
  readonly day: string;
  readonly channel: string | null;
  readonly utm_content: string | null;
  readonly ad_source_id: string | null;
  readonly link_id: string | null;
  readonly tagged_link_id: string | null;
  readonly booked: number;
  readonly done: number;
  readonly fit: number;
  readonly revenue: number;
  readonly fit_revenue: number;
}

/** The people whose first lead came in the days, with where their first touch came from and all they have done since. */
export async function peopleIn(db: D1Database, days: Days): Promise<readonly Person[]> {
  const ever = (event: string) =>
    `EXISTS (SELECT 1 FROM conversions c WHERE c.person_id = f.person_id AND c.event = '${event}')`;
  const { results } = await db
    .prepare(
      `SELECT f.person_id, ${indiaDateSql("f.first_at")} AS day, ${clientChannelSql("a")} AS channel, t.utm_content, t.ad_source_id, t.link_id, a.tagged_link_id,
         ${ever("consult_booked")} AS booked, ${ever("consult_done")} AS done, ${ever("first_fit_paid")} AS fit,
         (SELECT COALESCE(SUM(${NET}), 0) FROM payments y
          WHERE y.person_id = f.person_id AND y.amount > 0 AND y.captured_at IS NOT NULL) AS revenue,
         (SELECT COALESCE(SUM(${NET}), 0) FROM payments y JOIN conversions c ON c.subject_id = y.id
          WHERE y.person_id = f.person_id AND c.event = 'first_fit_paid' AND y.amount > 0) AS fit_revenue
       FROM (
         SELECT l.person_id, MIN(l.created_at) AS first_at FROM leads l JOIN people p ON p.id = l.person_id
         WHERE p.test_record = 0 GROUP BY l.person_id) f
       LEFT JOIN person_attribution a ON a.person_id = f.person_id
       LEFT JOIN touches t ON t.id = a.first_touch_id
       WHERE f.first_at >= ?1 AND f.first_at < ?2`,
    )
    .bind(days.since, days.until)
    .all<Person>();
  return results;
}

interface Visits {
  readonly channel: string;
  readonly utm_content: string | null;
  readonly ad_source_id: string | null;
  readonly link_id: string | null;
  readonly visitors: number;
}

/** Our own site visitors in the days, by what their visits carried. */
async function visitsIn(db: D1Database, days: Days): Promise<readonly Visits[]> {
  const { results } = await db
    .prepare(
      `SELECT channel, utm_content, ad_source_id, link_id, COUNT(DISTINCT COALESCE(visitor_id, id)) AS visitors
       FROM touches WHERE via = 'site' AND at >= ?1 AND at < ?2
       GROUP BY channel, utm_content, ad_source_id, link_id`,
    )
    .bind(days.since, days.until)
    .all<Visits>();
  return results;
}

interface CampaignSpend {
  readonly channel: string;
  readonly account_campaign_id: string | null;
  readonly campaign: string | null;
  readonly link_id: string | null;
  readonly spend: number;
}

/** spend_entries in the days by campaign: an ad account's by its own ID, one typed by its name or link. */
async function campaignSpendIn(db: D1Database, days: Days): Promise<readonly CampaignSpend[]> {
  const { results } = await db
    .prepare(
      `SELECT channel, account_campaign_id, MAX(campaign) AS campaign, link_id, SUM(amount) AS spend
       FROM spend_entries
       WHERE removed_at IS NULL AND COALESCE(spent_date, month || '-01') >= ?1
         AND COALESCE(spent_date, month || '-01') < ?2
       GROUP BY channel, account_campaign_id, CASE WHEN account_campaign_id IS NULL THEN campaign END, link_id`,
    )
    .bind(days.fromDate, days.toDate)
    .all<CampaignSpend>();
  return results;
}

interface AdFigures {
  readonly channel: string;
  readonly ad_id: string;
  readonly account_campaign_id: string;
  readonly spend: number;
  readonly views: number;
  readonly clicks: number;
  /** The days it ran: each day's spend is rounded to the paisa, by the ad and by its campaign apart. */
  readonly days: number;
}

/** The ads' figures on the days their campaign's spend still counts: none on a day whose entry was taken away. */
async function adFiguresIn(db: D1Database, days: Days): Promise<readonly AdFigures[]> {
  const { results } = await db
    .prepare(
      `SELECT a.channel, a.ad_id, a.account_campaign_id, SUM(a.amount) AS spend, SUM(a.impressions) AS views,
         SUM(a.clicks) AS clicks, COUNT(*) AS days
       FROM ad_days a WHERE a.spent_date >= ?1 AND a.spent_date < ?2
         AND EXISTS (SELECT 1 FROM spend_entries e WHERE e.source = 'api' AND e.channel = a.channel
           AND e.spent_date = a.spent_date AND e.account_campaign_id = a.account_campaign_id AND e.removed_at IS NULL)
       GROUP BY a.channel, a.ad_id, a.account_campaign_id`,
    )
    .bind(days.fromDate, days.toDate)
    .all<AdFigures>();
  return results;
}

/** What one period's rows add up to, by the line each falls on. */
interface Line {
  readonly path: readonly string[];
  readonly kind: RowKind;
  readonly figures: Partial<Figures>;
}

export interface Names {
  readonly ads: readonly Ad[];
  readonly links: ReadonlyMap<string, string>;
  readonly campaigns: Map<string, string>;
}

const UNMATCHED = "unmatched";
const UNSPLIT = "unsplit";
const NO_LINK = "no_link";

/** What partners were paid and the free visits codes gave, in the days, as Funnel counts spend (ADR 0150). */
async function codeSpendIn(db: D1Database, days: Days): Promise<Line[]> {
  const [payouts, credits] = await Promise.all([
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS spend FROM partner_payouts
         WHERE amount > 0 AND month || '-01' >= ?1 AND month || '-01' < ?2`,
      )
      .bind(days.fromDate, days.toDate)
      .first<{ spend: number }>(),
    db
      .prepare(`${CREDITS_USED} AND a.window_start >= ?1 AND a.window_start < ?2`)
      .bind(days.since, days.until)
      .all<{ from_partner: number; visits: number; price: number | null }>(),
  ]);
  return [
    { path: ["partner"], kind: "channel", figures: { spend: payouts?.spend ?? 0 } },
    ...credits.results.map((row): Line => ({
      path: [row.from_partner === 1 ? "partner" : "referral"],
      kind: "channel",
      figures: { spend: (row.price ?? 0) * Math.abs(row.visits) },
    })),
  ];
}

interface Carried {
  readonly channel: string | null;
  readonly utm_content: string | null;
  readonly ad_source_id: string | null;
  readonly link_id: string | null;
  readonly tagged_link_id?: string | null;
}

/**
 * Where what a person or a visit carried falls: the campaign link they were tagged to, their ad, their link, or the
 * channel's line for those no ad or link matched.
 */
export function placer(names: Names) {
  const find = adFinder(names.ads);
  return (carried: Carried): Pick<Line, "path" | "kind"> => {
    const channel = channelOf(carried.channel);
    const tagged = carried.tagged_link_id ?? null;
    if (tagged !== null) return { path: [channel, `link:${tagged}`], kind: "link" };
    if (PAID.includes(channel)) {
      const ad = find(channel, carried.utm_content, carried.ad_source_id);
      if (ad === null) return { path: [channel, UNMATCHED], kind: "unmatched" };
      return { path: [channel, `campaign:${ad.account_campaign_id}`, `ad:${ad.ad_id}`], kind: "ad" };
    }
    if (carried.link_id !== null) return { path: [channel, `link:${carried.link_id}`], kind: "link" };
    return { path: [channel, NO_LINK], kind: "unmatched" };
  };
}

/** The ads' spend, views and clicks; then each campaign's spend that its ads leave over, and typed spend. */
function spendLines(ads: readonly AdFigures[], entries: readonly CampaignSpend[], names: Names): Line[] {
  const lines: Line[] = [];
  const adSpend = new Map<string, number>();
  const adDays = new Map<string, number>();
  for (const ad of ads) {
    const channel = channelOf(ad.channel);
    const campaign = `campaign:${ad.account_campaign_id}`;
    adSpend.set(`${channel}>${campaign}`, (adSpend.get(`${channel}>${campaign}`) ?? 0) + ad.spend);
    adDays.set(`${channel}>${campaign}`, (adDays.get(`${channel}>${campaign}`) ?? 0) + ad.days);
    lines.push({
      path: [channel, campaign, `ad:${ad.ad_id}`],
      kind: "ad",
      figures: { spend: ad.spend, views: ad.views, clicks: ad.clicks },
    });
  }
  for (const entry of entries) {
    const channel = channelOf(entry.channel);
    if (entry.account_campaign_id !== null) {
      const campaign = `campaign:${entry.account_campaign_id}`;
      if (entry.campaign !== null && !names.campaigns.has(campaign)) names.campaigns.set(campaign, entry.campaign);
      const rest = entry.spend - (adSpend.get(`${channel}>${campaign}`) ?? 0);
      // A paisa an ad-day either way is rounding, not spend the ads leave over.
      const rounding = adDays.get(`${channel}>${campaign}`) ?? 0;
      lines.push(
        rest > rounding
          ? { path: [channel, campaign, UNSPLIT], kind: "unsplit", figures: { spend: rest } }
          : { path: [channel, campaign], kind: "campaign", figures: {} },
      );
    } else if (entry.link_id !== null) {
      lines.push({ path: [channel, `link:${entry.link_id}`], kind: "link", figures: { spend: entry.spend } });
    } else {
      const typed = `typed:${entry.campaign ?? ""}`;
      names.campaigns.set(typed, entry.campaign ?? "");
      lines.push({ path: [channel, typed], kind: "campaign", figures: { spend: entry.spend } });
    }
  }
  return lines;
}

/** The lines one period's rows fall on. */
async function linesOf(db: D1Database, days: Days, names: Names): Promise<Line[]> {
  const [people, visits, entries, ads, codes] = await Promise.all([
    peopleIn(db, days),
    visitsIn(db, days),
    campaignSpendIn(db, days),
    adFiguresIn(db, days),
    codeSpendIn(db, days),
  ]);
  const placeOf = placer(names);
  return [
    ...people.map((person): Line => ({
      ...placeOf(person),
      figures: {
        leads: 1,
        booked: person.booked,
        done: person.done,
        fits: person.fit,
        revenue: person.revenue,
        fit_revenue: person.fit_revenue,
        service_revenue: person.revenue - person.fit_revenue,
      },
    })),
    ...visits.map((visit): Line => ({ ...placeOf(visit), figures: { visitors: visit.visitors } })),
    ...spendLines(ads, entries, names),
    ...codes,
  ];
}

interface Node {
  readonly id: string;
  kind: RowKind;
  readonly now: Figures;
  readonly before: Figures;
  readonly children: Map<string, Node>;
}

/** The kind of the line at a depth of a line's path: its own at the end, a channel or a campaign above it. */
function kindAt(line: Line, depth: number): RowKind {
  if (depth === line.path.length - 1) return line.kind;
  return depth === 0 ? "channel" : "campaign";
}

const nodeOf = (id: string, kind: RowKind): Node => ({
  id,
  kind,
  now: noFigures(),
  before: noFigures(),
  children: new Map(),
});

function nameOf(node: Node, channel: MarketingChannel, names: Names): { name: string; group: string | null } {
  if (node.kind === "channel")
    return { name: CHANNELS.find((each) => each.code === channel)?.channel ?? "", group: null };
  const [type, ...rest] = node.id.split(":");
  const key = rest.join(":");
  if (type === "ad") {
    const ad = names.ads.find((each) => each.channel === channel && each.ad_id === key);
    return { name: ad?.name ?? `Ad ${key}`, group: ad?.ad_group ?? null };
  }
  if (type === "link") return { name: names.links.get(key) ?? "", group: null };
  if (type === "campaign" || type === "typed") return { name: names.campaigns.get(node.id) ?? "", group: null };
  return { name: "", group: null };
}

function rowOf(node: Node, channel: MarketingChannel, names: Names): MarketingRow {
  const rows = [...node.children.values()].map((child) => rowOf(child, channel, names));
  const { name, group } = nameOf(node, channel, names);
  return { id: node.id, kind: node.kind, name, group, now: node.now, before: node.before, rows };
}

/**
 * Every channel with anything in the days or the days before, each opening to its campaigns or links and those to their
 * ads, every line adding up to the one above it: the ads first, then the rest, each by its spend.
 */
export async function namesOf(db: D1Database): Promise<Names> {
  const [ads, links, campaigns] = await Promise.all([
    db.prepare("SELECT channel, ad_id, account_campaign_id, name, ad_group FROM ads").all<Ad>(),
    db.prepare("SELECT id, name FROM campaign_links").all<{ id: string; name: string }>(),
    // Each campaign by the name its ad account last gave it, on whatever day, so one with no spend in the days is named.
    db
      .prepare(
        `SELECT account_campaign_id AS id, campaign AS name, MAX(spent_date) AS last_day
         FROM spend_entries
         WHERE source = 'api' AND account_campaign_id IS NOT NULL AND campaign IS NOT NULL
         GROUP BY channel, account_campaign_id`,
      )
      .all<{ id: string; name: string }>(),
  ]);
  return {
    ads: ads.results,
    links: new Map(links.results.map((link) => [link.id, link.name])),
    campaigns: new Map(campaigns.results.map((campaign) => [`campaign:${campaign.id}`, campaign.name])),
  };
}

export async function marketingRows(db: D1Database, days: Days, before: Days): Promise<readonly MarketingRow[]> {
  const names = await namesOf(db);
  const [now, then] = await Promise.all([linesOf(db, days, names), linesOf(db, before, names)]);
  const top = new Map<string, Node>();
  const place = (line: Line, which: "now" | "before") => {
    let level = top;
    let node: Node | undefined;
    line.path.forEach((id, depth) => {
      const kind = kindAt(line, depth);
      node = level.get(id);
      if (node === undefined) {
        node = nodeOf(id, kind);
        level.set(id, node);
      }
      addInto(node[which], line.figures);
      level = node.children;
    });
  };
  for (const line of now) place(line, "now");
  for (const line of then) place(line, "before");
  const bySpend = (a: MarketingRow, b: MarketingRow) => b.now.spend - a.now.spend || b.now.leads - a.now.leads;
  const sorted = (rows: readonly MarketingRow[]): MarketingRow[] =>
    [...rows].sort(bySpend).map((row) => ({ ...row, rows: sorted(row.rows) }));
  const channels = [...top.values()].map((node) => rowOf(node, channelOf(node.id), names));
  // A channel whose lines are all the people without a link has nothing to open.
  const opened = channels.map((row) =>
    row.rows.length === 1 && row.rows[0]?.id === NO_LINK ? { ...row, rows: [] } : row,
  );
  const paid = opened.filter((row) => PAID.includes(channelOf(row.id)));
  const rest = opened.filter((row) => !PAID.includes(channelOf(row.id)));
  return [
    ...sorted(paid).sort((a, b) => PAID.indexOf(channelOf(a.id)) - PAID.indexOf(channelOf(b.id))),
    ...sorted(rest),
  ];
}
