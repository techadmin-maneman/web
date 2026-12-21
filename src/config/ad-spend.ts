// What reading our ads' cost needs (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): Google's Ads account and the
// service account that may read it, and Meta's ad account and its token. An account whose secrets are not set is not
// read, and its cost comes by the CSV. GA4's property is read as the same service account
// (docs/decisions/0426-the-marketing-page.md).

import { accountId, serviceAccountOf } from "./conversion-settings.ts";
import type { GoogleSettings } from "./conversions.ts";
import type { Reader } from "./env-reader.ts";
import type { ProvidersRead } from "./settings-sections.ts";

/** Calls an account's read may take: a sign-in and a page for Google, two pages for Meta. */
export const CALLS_PER_ACCOUNT = 2;

/** Pages each of Meta's lists may take: the days, the seven days, the places and the ads' names. */
export const META_PAGES = { days: 2, weeks: 1, places: 2, ads: 1 } as const;

/** Calls an account's read of its ads may take: two searches for Google; Meta's pages. */
export const ADS_CALLS_PER_ACCOUNT = Object.values(META_PAGES).reduce((sum, pages) => sum + pages, 0);

/** Calls GA4's read may take: a sign-in and one report. */
export const SESSIONS_CALLS = 2;

export interface AdSpendSettings {
  readonly google: Pick<GoogleSettings, "customerId" | "loginCustomerId" | "serviceAccount"> | null;
  readonly meta: { readonly accountId: string; readonly token: string } | null;
  readonly ga4: { readonly propertyId: string; readonly serviceAccount: GoogleSettings["serviceAccount"] } | null;
}

function readGoogle(read: Reader): AdSpendSettings["google"] {
  const customerId = accountId(read, "GOOGLE_ADS_CUSTOMER_ID");
  if (customerId === null || read.optionalText("GOOGLE_ADS_READER_KEY") === null) return null;
  return {
    customerId,
    loginCustomerId: accountId(read, "GOOGLE_ADS_LOGIN_CUSTOMER_ID"),
    serviceAccount: serviceAccountOf(read, "GOOGLE_ADS_READER_KEY"),
  };
}

function readMeta(read: Reader): AdSpendSettings["meta"] {
  const account = read.optionalText("META_AD_ACCOUNT_ID");
  const token = read.optionalText("META_AUDIENCE_TOKEN");
  if (account === null || token === null) return null;
  if (!/^\d{5,20}$/.test(account)) read.problems.push("META_AD_ACCOUNT_ID must be the ad account's number");
  return { accountId: account, token };
}

function readGa4(read: Reader): AdSpendSettings["ga4"] {
  const propertyId = read.optionalText("GA4_PROPERTY_ID");
  if (propertyId === null || read.optionalText("GOOGLE_ADS_READER_KEY") === null) return null;
  if (!/^\d{5,20}$/.test(propertyId)) read.problems.push("GA4_PROPERTY_ID must be the GA4 property's number");
  return { propertyId, serviceAccount: serviceAccountOf(read, "GOOGLE_ADS_READER_KEY") };
}

export const readAdSpendSettings = (read: Reader, providers: ProvidersRead): AdSpendSettings =>
  providers.AD_SPEND_PROVIDER === "accounts"
    ? { google: readGoogle(read), meta: readMeta(read), ga4: readGa4(read) }
    : { google: null, meta: null, ga4: null };
