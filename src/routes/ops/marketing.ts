// The Marketing page's figures, behind Access (Growth · View; docs/decisions/0425-the-marketing-page.md): for some
// days in India and as many days before them, what each channel, campaign and ad cost and brought
// (../../domain/analytics/marketing.ts), and beside it the ad accounts' spend by day, whether the sources agree, and
// what Google and Meta say of each campaign and ad (../../domain/analytics/marketing-sources.ts). Revenue is sent only
// to a caller who sees money everywhere.

import { z } from "@hono/zod-openapi";
import { marketingRows, type Days, type Figures, type MarketingRow } from "../../domain/analytics/marketing.ts";
import {
  metaAds,
  metaPlaces,
  searchShares,
  sourceReads,
  sourcesByDay,
  spendByDay,
} from "../../domain/analytics/marketing-sources.ts";
import type { App } from "../../http/context.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { reachOf } from "../../http/staff-access.ts";
import { addDays, indiaDate, instantsOf } from "../../lib/india-time.ts";

const count = z.number().int();
const share = z.union([z.number(), z.null()]);

const FIGURES = {
  spend: count.openapi({ description: "Paise, before GST." }),
  views: count.openapi({ description: "Times the ads were shown." }),
  clicks: count,
  visitors: count.openapi({ description: "Our own site visitors in the days." }),
  leads: count.openapi({ description: "People whose first lead came in the days." }),
  booked: count.openapi({
    description: "Of them, those who have booked a demo since, one cancelled later among them.",
  }),
  done: count,
  fits: count,
  revenue: count.optional().openapi({
    description: "All they have paid to date: paise, before GST, less refunds. Sent only to who sees money.",
  }),
  fit_revenue: count.optional(),
  service_revenue: count.optional(),
};
const FiguresSchema = z.object(FIGURES).strict();

const ROW = {
  id: z.string(),
  kind: z.enum(["channel", "campaign", "link", "unmatched", "ad", "unsplit"]).openapi({
    description:
      "unmatched: the people no ad or campaign link matched; unsplit: spend the ad account does not split by ad.",
  }),
  name: z.string().openapi({ description: "Empty where the page names it itself." }),
  group: z.union([z.string(), z.null()]).openapi({ description: "A Google ad's ad group, or a Meta ad's ad set." }),
  now: FiguresSchema,
  before: FiguresSchema,
};
const AdRowSchema = z.object(ROW).strict();
const CampaignRowSchema = z.object({ ...ROW, rows: z.array(AdRowSchema) }).strict();
const ChannelRowSchema = z.object({ ...ROW, rows: z.array(CampaignRowSchema) }).strict();

const DaysSchema = z.object({ from: z.iso.date(), to: z.iso.date() }).strict();

const MarketingSchema = z
  .object({
    days: z
      .object({ from: z.union([z.iso.date(), z.null()]), to: z.iso.date() })
      .strict()
      .openapi({
        description: "The days chosen; a null from for every day since we began.",
      }),
    before: z.union([DaysSchema, z.null()]).openapi({ description: "As many days just before; null since we began." }),
    money: z.boolean().openapi({ description: "Whether revenue is sent." }),
    channels: z.array(ChannelRowSchema),
    spend_days: z.array(z.object({ day: z.iso.date(), google_ads: count, meta_ads: count }).strict()),
    spend_days_before: z.array(z.object({ day: z.iso.date(), google_ads: count, meta_ads: count }).strict()),
    sources: z.array(
      z
        .object({
          day: z.iso.date(),
          channel: z.enum(["google_ads", "meta_ads"]),
          clicks: count,
          sessions: z.union([count, z.null()]).openapi({ description: "Null while GA4 is not read." }),
          visitors: count,
        })
        .strict(),
    ),
    search_shares: z.array(
      z
        .object({ campaign_id: z.string(), shown: share, budget_lost: share, rank_lost: share })
        .strict()
        .openapi({ description: "Shares of 1, each day weighed by its impressions." }),
    ),
    meta_ads: z.array(
      z
        .object({
          ad_id: z.string(),
          impressions: count,
          link_clicks: z.union([count, z.null()]),
          arrived: z.union([count, z.null()]),
          views_3s: z.union([count, z.null()]),
          views_to_end: z.union([count, z.null()]),
          chats: z.union([count, z.null()]),
          frequency: share,
          quality_ranking: z.union([z.string(), z.null()]),
          engagement_ranking: z.union([z.string(), z.null()]),
          conversion_ranking: z.union([z.string(), z.null()]),
          picture: z.union([z.string(), z.null()]).openapi({ description: "Our own copy of the ad's picture." }),
        })
        .strict(),
    ),
    meta_places: z.array(
      z
        .object({
          place: z.enum(["reels", "feed", "stories", "other"]),
          spend: count,
          impressions: count,
          clicks: count,
        })
        .strict(),
    ),
    reads: z.array(
      z
        .object({
          source: z.enum(["google_ads", "meta_ads", "ga4"]),
          read_at: z.union([z.string(), z.null()]),
          failing: z.boolean(),
          set_up: z.boolean().openapi({ description: "False for GA4 where no property is named." }),
        })
        .strict(),
    ),
    limits: z
      .object({
        budget_lost: count,
        rank_lost: count,
        seen_often: count,
        weak_opening: count,
        few_arrive: count,
      })
      .strict()
      .openapi({ description: "When a campaign or an ad is marked held back, as set in Settings (per cent, times)." }),
  })
  .strict()
  .openapi("Marketing");

const marketingRoute = opsRoute({
  method: "get",
  path: "/api/growth/marketing",
  summary: "What each channel, campaign and ad cost and brought, against as many days before",
  request: {
    query: z.object({
      from: z.iso
        .date()
        .optional()
        .openapi({ description: "India's first day; every day since we began where left out." }),
      to: z.iso.date().optional().openapi({ description: "India's last day; yesterday where left out." }),
    }),
  },
  responses: { 200: { description: "The figures", ...json(MarketingSchema) } },
});

/** The earliest day anything could have happened, for days chosen with no start. */
const BEGINNING = "2026-01-01";

const DAY_MS = 86_400_000;

function daysOf(from: string, to: string): Days {
  const { since, until } = instantsOf({ from, to });
  return { since: since ?? "", until: until ?? "", fromDate: from, toDate: addDays(to, 1) };
}

/** A row's figures without revenue, for a caller who does not see money. */
function withoutMoney(figures: Figures): z.infer<typeof FiguresSchema> {
  const { revenue: _revenue, fit_revenue: _fit, service_revenue: _service, ...rest } = figures;
  return rest;
}

function rowOut(row: MarketingRow, money: boolean) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    group: row.group,
    now: money ? row.now : withoutMoney(row.now),
    before: money ? row.before : withoutMoney(row.before),
  };
}

export function registerOpsMarketing(app: App): void {
  app.openapi(marketingRoute, async (c) => {
    const query = c.req.valid("query");
    const to = query.to ?? addDays(indiaDate(c.var.deps.now()), -1);
    const from = query.from ?? BEGINNING;
    const length = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
    const days = daysOf(from, to);
    const before = query.from === undefined ? null : { from: addDays(from, -length), to: addDays(from, -1) };
    const beforeDays = before === null ? daysOf(BEGINNING, addDays(BEGINNING, -1)) : daysOf(before.from, before.to);
    const ga4SetUp = c.env.GA4_PROPERTY_ID !== "";
    const [money, rows, spend, spendBefore, sources, shares, ads, places, reads, inputs] = await Promise.all([
      reachOf(c, { area: "money", level: "view" }).then((reached) => reached.kind === "everywhere"),
      marketingRows(c.env.DB, days, beforeDays),
      spendByDay(c.env.DB, days),
      spendByDay(c.env.DB, beforeDays),
      sourcesByDay(c.env.DB, days, ga4SetUp),
      searchShares(c.env.DB, days),
      metaAds(c.env.DB, days),
      metaPlaces(c.env.DB, days),
      sourceReads(c.env.DB),
      opsInputs(c),
    ]);
    return c.json(
      {
        days: { from: query.from ?? null, to },
        before,
        money,
        channels: rows.map((channel) => ({
          ...rowOut(channel, money),
          rows: channel.rows.map((campaign) => ({
            ...rowOut(campaign, money),
            rows: campaign.rows.map((ad) => rowOut(ad, money)),
          })),
        })),
        spend_days: [...spend],
        spend_days_before: [...spendBefore],
        sources: sources.map((each) => ({
          ...each,
          channel: each.channel === "meta_ads" ? ("meta_ads" as const) : ("google_ads" as const),
        })),
        search_shares: [...shares],
        meta_ads: [...ads],
        meta_places: places.flatMap((place) =>
          place.place === "reels" || place.place === "feed" || place.place === "stories" || place.place === "other"
            ? [{ ...place, place: place.place }]
            : [],
        ),
        reads: reads.map((read) => ({ ...read, set_up: read.source !== "ga4" || ga4SetUp })),
        limits: inputs.adLimits,
      },
      200,
    );
  });
}
