// What our ads cost, read from each ad account by the day, the campaign and the ad
// (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): Google Ads' API and Meta's Marketing API, read only; and the
// site's visits from GA4's Data API (docs/decisions/0426-the-marketing-page.md). Only this file knows which
// implementation runs. An account with no credentials, or switched off, is null.

import type { AdSpendSettings } from "../../config/ad-spend.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import { createGa4Sessions } from "./ga4.ts";
import { createGoogleAdAccount } from "./google.ts";
import { createMetaAdAccount } from "./meta.ts";
import { copyPictureWith, type CopyPicture } from "./pictures.ts";

/** India's days, "YYYY-MM-DD", both included. */
export interface DayRange {
  readonly from: string;
  readonly to: string;
}

/** One campaign's cost on one day, in paise before GST. */
export interface DaysCost {
  readonly day: string;
  /** The account's own ID for the campaign, which its renaming leaves as it was. */
  readonly campaignId: string;
  readonly campaign: string;
  readonly amount: number;
}

/** Every day's cost in the range, or why there is none to trust: part of an answer is never given as the whole. */
export type CostsRead = { readonly rows: readonly DaysCost[] } | { readonly error: string };

/** One ad's figures on one day. A figure its platform does not give is null. */
export interface AdDay {
  readonly day: string;
  readonly adId: string;
  readonly campaignId: string;
  /** In paise before GST. */
  readonly amount: number;
  readonly impressions: number;
  readonly clicks: number;
  readonly linkClicks: number | null;
  /** Those who clicked and reached our page. */
  readonly arrived: number | null;
  readonly views3s: number | null;
  readonly viewsToEnd: number | null;
  readonly chats: number | null;
}

/** What an ad is called, and where it belongs. */
export interface AdName {
  readonly adId: string;
  readonly campaignId: string;
  readonly name: string;
  readonly adGroup: string | null;
  /** The platform's address for a small picture of the ad, which runs out. */
  readonly pictureUrl: string | null;
}

/** Meta's figures over the seven days to the range's last day, which single days do not add up to. */
export interface AdWeek {
  readonly adId: string;
  readonly frequency: number | null;
  readonly quality: string | null;
  readonly engagement: string | null;
  readonly conversion: string | null;
}

export type AdPlaceName = "reels" | "feed" | "stories" | "other";

/** Where one ad was shown on one day. */
export interface AdPlace {
  readonly day: string;
  readonly adId: string;
  readonly place: AdPlaceName;
  readonly amount: number;
  readonly impressions: number;
  readonly clicks: number;
}

/** A Google search campaign's share of the searches it could have shown in on one day, and why not, as shares of 1. */
export interface SearchShareDay {
  readonly day: string;
  readonly campaignId: string;
  readonly impressions: number;
  readonly shown: number | null;
  readonly budgetLost: number | null;
  readonly rankLost: number | null;
}

export interface AdsFound {
  readonly days: readonly AdDay[];
  readonly ads: readonly AdName[];
  readonly weeks: readonly AdWeek[];
  /** Where each ad was shown, by the day from `from`; or why not, the rest still to keep. */
  readonly places: { readonly from: string; readonly rows: readonly AdPlace[] } | { readonly error: string };
  readonly shares: readonly SearchShareDay[];
}

/** Every ad's figures in the range, or why there are none to trust. */
export type AdsRead = AdsFound | { readonly error: string };

export interface AdAccount {
  read(range: DayRange): Promise<CostsRead>;
  readAds(range: DayRange): Promise<AdsRead>;
}

/** The site's visits on one day from one source, medium and campaign, as GA4 counts them. */
export interface SiteSessionDay {
  readonly day: string;
  readonly source: string;
  readonly medium: string;
  readonly campaign: string;
  readonly sessions: number;
  readonly engaged: number;
}

/** Every day's visits in the range, or why there are none to trust. */
export type SessionsRead = { readonly rows: readonly SiteSessionDay[] } | { readonly error: string };

export interface SiteSessions {
  read(range: DayRange): Promise<SessionsRead>;
}

export interface AdAccounts {
  readonly google: AdAccount | null;
  readonly meta: AdAccount | null;
  readonly ga4: SiteSessions | null;
  /** Our own copy of an ad's picture, or null where it cannot be had. */
  readonly copyPicture: CopyPicture;
}

export function createAdAccounts(
  provider: string,
  settings: AdSpendSettings,
  deps: VendorFetchDependencies & { readonly now: () => Date },
): AdAccounts {
  const { google, meta, ga4 } = settings;
  const copyPicture = copyPictureWith(deps);
  if (provider !== "accounts") return { google: null, meta: null, ga4: null, copyPicture };
  return {
    copyPicture,
    google: google === null ? null : createGoogleAdAccount(google, deps),
    meta: meta === null ? null : createMetaAdAccount(meta, deps),
    ga4: ga4 === null ? null : createGa4Sessions(ga4, deps),
  };
}
