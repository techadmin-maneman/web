// Google Ads' cost by day and campaign (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): one googleAds:search,
// signed in as a service account that may only read our Ads account. The account's access to the API is its Google Cloud
// project's, "Explorer", so no developer token is sent. A page holds 10,000 rows, more than 30 days of ours can come to.

import { z } from "zod";
import type { AdSpendSettings } from "../../config/ad-spend.ts";
import { googleSignIn } from "../google-service-account.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AdAccount, CostsRead, DayRange } from "./index.ts";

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

export function createGoogleAdAccount(
  account: NonNullable<AdSpendSettings["google"]>,
  deps: VendorFetchDependencies & { readonly now: () => Date },
): AdAccount {
  const signIn = googleSignIn(account.serviceAccount, deps, VENDOR, SCOPE);
  return {
    async read(range) {
      const signedIn = await signIn.bearer();
      if (typeof signedIn !== "string") return { error: signedIn.error };
      const answer = await vendorFetch(
        deps,
        { vendor: VENDOR, step: "daily_cost", timeoutMs: TIMEOUT_MS },
        `https://googleads.googleapis.com/${API_VERSION}/customers/${account.customerId}/googleAds:search`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${signedIn}`,
            ...(account.loginCustomerId === null ? {} : { "login-customer-id": account.loginCustomerId }),
          },
          body: JSON.stringify({ query: queryFor(range) }),
        },
      );
      if (answer instanceof VendorUnreachable) return { error: answer.message };
      const body: unknown = await answer.json().catch(() => null);
      return answer.ok ? costsOf(body) : { error: refusalOf(body, answer.status) };
    },
  };
}
