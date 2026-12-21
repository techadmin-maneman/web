// Google Ads' cost by day, campaign and ad (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): a googleAds:search each,
// signed in as a service account that may only read our Ads account. The account's access to the API is its Google Cloud
// project's, "Explorer", so no developer token is sent. A page holds 10,000 rows, more than 30 days of ours can come to.

import { z } from "zod";
import type { AdSpendSettings } from "../../config/ad-spend.ts";
import { googleSignIn } from "../google-service-account.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AdAccount, AdDay, AdName, AdsRead, CostsRead, DayRange, SearchShareDay } from "./index.ts";

/** The Google Ads API version the call names. */
const API_VERSION = "v23";
const TIMEOUT_MS = 15_000;
const SCOPE = "https://www.googleapis.com/auth/adwords";
const VENDOR = "google-ads";
/** Google counts money in millionths of a rupee. */
const MICROS_PER_PAISA = 10_000;

const AnswerSchema = z.object({
  results: z
    .array(
      z.object({
        campaign: z.object({ id: z.string(), name: z.string() }),
        metrics: z.object({ costMicros: z.coerce.number().int().nonnegative() }),
        segments: z.object({ date: z.iso.date() }),
        customer: z.object({ currencyCode: z.string() }),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});

const count = z.coerce.number().int().nonnegative();
const share = z.number().min(0).max(1).nullish();

const AdsAnswerSchema = z.object({
  results: z
    .array(
      z.object({
        campaign: z.object({ id: z.string() }),
        adGroup: z.object({ name: z.string() }),
        adGroupAd: z.object({
          ad: z.object({
            id: z.string(),
            name: z.string().optional(),
            responsiveSearchAd: z.object({ headlines: z.array(z.object({ text: z.string() })) }).optional(),
          }),
        }),
        metrics: z.object({ costMicros: count.default(0), impressions: count.default(0), clicks: count.default(0) }),
        segments: z.object({ date: z.iso.date() }),
        customer: z.object({ currencyCode: z.string() }),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});

const SharesAnswerSchema = z.object({
  results: z
    .array(
      z.object({
        campaign: z.object({ id: z.string() }),
        metrics: z.object({
          impressions: count.default(0),
          searchImpressionShare: share,
          searchBudgetLostImpressionShare: share,
          searchRankLostImpressionShare: share,
        }),
        segments: z.object({ date: z.iso.date() }),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});

const adsQueryFor = ({ from, to }: DayRange) =>
  `SELECT segments.date, campaign.id, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.name,
     ad_group_ad.ad.responsive_search_ad.headlines, metrics.cost_micros, metrics.impressions, metrics.clicks,
     customer.currency_code FROM ad_group_ad
   WHERE segments.date BETWEEN '${from}' AND '${to}' AND metrics.impressions > 0`;

const sharesQueryFor = ({ from, to }: DayRange) =>
  `SELECT segments.date, campaign.id, metrics.impressions, metrics.search_impression_share,
     metrics.search_budget_lost_impression_share, metrics.search_rank_lost_impression_share FROM campaign
   WHERE segments.date BETWEEN '${from}' AND '${to}' AND campaign.advertising_channel_type = 'SEARCH'
     AND metrics.impressions > 0`;

const queryFor = ({ from, to }: DayRange) =>
  `SELECT segments.date, campaign.id, campaign.name, metrics.cost_micros, customer.currency_code FROM campaign
   WHERE segments.date BETWEEN '${from}' AND '${to}' AND metrics.cost_micros > 0`;

/** Google's own words for a refusal, short. */
function refusalOf(body: unknown, status: number): string {
  const error = (body as { error?: { message?: unknown; details?: unknown } } | null)?.error;
  const [detail] = Array.isArray(error?.details)
    ? (error.details as { errors?: readonly { message?: unknown }[] }[]).flatMap((each) => each.errors ?? [])
    : [];
  const words = typeof detail?.message === "string" ? detail.message : error?.message;
  return `${String(status)} ${typeof words === "string" ? words : "no message"}`.slice(0, 300);
}

function costsOf(body: unknown): CostsRead {
  const answer = AnswerSchema.safeParse(body);
  if (!answer.success) return { error: "an answer we cannot read" };
  const { results, nextPageToken } = answer.data;
  if (nextPageToken !== undefined && nextPageToken !== "") return { error: "more than one page of costs" };
  const other = results.find((row) => row.customer.currencyCode !== "INR");
  if (other !== undefined) return { error: `the account is in ${other.customer.currencyCode}, not rupees` };
  return {
    rows: results.map((row) => ({
      day: row.segments.date,
      campaignId: row.campaign.id,
      campaign: row.campaign.name,
      amount: row.metrics.costMicros / MICROS_PER_PAISA,
    })),
  };
}

/** An ad's own name, else its first headline, else its number: most of Google's ads have no name. */
const nameOf = (ad: z.infer<typeof AdsAnswerSchema>["results"][number]["adGroupAd"]["ad"]): string =>
  [ad.name, ad.responsiveSearchAd?.headlines[0]?.text].map((each) => each?.trim() ?? "").find(Boolean) ?? `Ad ${ad.id}`;

function adsOf(adsBody: unknown, sharesBody: unknown, range: DayRange): AdsRead {
  const ads = AdsAnswerSchema.safeParse(adsBody);
  const shares = SharesAnswerSchema.safeParse(sharesBody);
  if (!ads.success || !shares.success) return { error: "an answer we cannot read" };
  if ((ads.data.nextPageToken ?? "") !== "" || (shares.data.nextPageToken ?? "") !== "")
    return { error: "more than one page of ads" };
  const other = ads.data.results.find((row) => row.customer.currencyCode !== "INR");
  if (other !== undefined) return { error: `the account is in ${other.customer.currencyCode}, not rupees` };
  const days: AdDay[] = ads.data.results.map((row) => ({
    day: row.segments.date,
    adId: row.adGroupAd.ad.id,
    campaignId: row.campaign.id,
    amount: row.metrics.costMicros / MICROS_PER_PAISA,
    impressions: row.metrics.impressions,
    clicks: row.metrics.clicks,
    linkClicks: null,
    arrived: null,
    views3s: null,
    viewsToEnd: null,
    chats: null,
  }));
  const names = new Map<string, AdName>();
  for (const row of ads.data.results)
    names.set(row.adGroupAd.ad.id, {
      adId: row.adGroupAd.ad.id,
      campaignId: row.campaign.id,
      name: nameOf(row.adGroupAd.ad),
      adGroup: row.adGroup.name,
      pictureUrl: null,
    });
  const searchShares: SearchShareDay[] = shares.data.results.map((row) => ({
    day: row.segments.date,
    campaignId: row.campaign.id,
    impressions: row.metrics.impressions,
    shown: row.metrics.searchImpressionShare ?? null,
    budgetLost: row.metrics.searchBudgetLostImpressionShare ?? null,
    rankLost: row.metrics.searchRankLostImpressionShare ?? null,
  }));
  return { days, ads: [...names.values()], weeks: [], places: { from: range.from, rows: [] }, shares: searchShares };
}

export function createGoogleAdAccount(
  account: NonNullable<AdSpendSettings["google"]>,
  deps: VendorFetchDependencies & { readonly now: () => Date },
): AdAccount {
  const signIn = googleSignIn(account.serviceAccount, deps, VENDOR, SCOPE);
  /** One search's answer, or why there is none. */
  const search = async (
    query: string,
    step: string,
  ): Promise<{ readonly body: unknown } | { readonly error: string }> => {
    const signedIn = await signIn.bearer();
    if (typeof signedIn !== "string") return { error: signedIn.error };
    const answer = await vendorFetch(
      deps,
      { vendor: VENDOR, step, timeoutMs: TIMEOUT_MS },
      `https://googleads.googleapis.com/${API_VERSION}/customers/${account.customerId}/googleAds:search`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${signedIn}`,
          ...(account.loginCustomerId === null ? {} : { "login-customer-id": account.loginCustomerId }),
        },
        body: JSON.stringify({ query }),
      },
    );
    if (answer instanceof VendorUnreachable) return { error: answer.message };
    const body: unknown = await answer.json().catch(() => null);
    return answer.ok ? { body } : { error: refusalOf(body, answer.status) };
  };
  return {
    async read(range) {
      const found = await search(queryFor(range), "daily_cost");
      return "error" in found ? found : costsOf(found.body);
    },
    async readAds(range) {
      const ads = await search(adsQueryFor(range), "daily_ads");
      if ("error" in ads) return ads;
      const shares = await search(sharesQueryFor(range), "search_share");
      return "error" in shares ? shares : adsOf(ads.body, shares.body, range);
    },
  };
}
