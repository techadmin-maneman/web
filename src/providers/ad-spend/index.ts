// What our ads cost, read from each ad account by the day and the campaign
// (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): Google Ads' API and Meta's Marketing API, read only. Only this
// file knows which implementation runs. An account with no credentials, or switched off, is null.

import type { AdSpendSettings } from "../../config/ad-spend.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import { createGoogleAdAccount } from "./google.ts";
import { createMetaAdAccount } from "./meta.ts";

/** India's days, "YYYY-MM-DD", both included. */
export interface DayRange {
  readonly from: string;
  readonly to: string;
}

/** One campaign's cost on one day, in paise before GST. */
export interface DaysCost {
  readonly day: string;
  readonly campaign: string;
  readonly amount: number;
}

/** Every day's cost in the range, or why there is none to trust: part of an answer is never given as the whole. */
export type CostsRead = { readonly rows: readonly DaysCost[] } | { readonly error: string };

export interface AdAccount {
  read(range: DayRange): Promise<CostsRead>;
}

export interface AdAccounts {
  readonly google: AdAccount | null;
  readonly meta: AdAccount | null;
}

/** Calls an account's read may take: a sign-in and a page for Google, two pages for Meta. */
export const CALLS_PER_ACCOUNT = 2;

export function createAdAccounts(
  provider: string,
  settings: AdSpendSettings,
  deps: VendorFetchDependencies & { readonly now: () => Date },
): AdAccounts {
  const { google, meta } = settings;
  if (provider !== "accounts") return { google: null, meta: null };
  return {
    google: google === null ? null : createGoogleAdAccount(google, deps),
    meta: meta === null ? null : createMetaAdAccount(meta, deps),
  };
}
