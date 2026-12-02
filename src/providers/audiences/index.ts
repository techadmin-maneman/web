// The Converted clients lists (docs/decisions/0355-converted-clients-audiences.md): Google's Customer Match list through
// the Data Manager API, and Meta's customer-list custom audience through its Marketing API, each a list of our
// clients' numbers, hashed, that our ads for a first fitting skip. Only this file knows which implementation runs. A
// platform switched off, or whose list is not set, is null, and its members wait.

import type { ConversionSettings } from "../../config/conversions.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import { createGoogleAudience } from "./google.ts";
import { createMetaAudience } from "./meta.ts";
import { createStubAudience } from "./stub.ts";

export type AudiencePlatform = "google" | "meta";

/**
 * What became of one call: done; to try again later; refused for good, with the platform's words; or held, the
 * account or the list refused, until someone puts it right.
 */
export type AudienceOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "retry"; readonly error: string }
  | { readonly kind: "refused"; readonly error: string }
  | { readonly kind: "held"; readonly error: string };

export interface AudienceList {
  /** Adds one client, by their number hashed as this platform takes it; in test mode Google's only checks it. */
  add(hash: string): Promise<AudienceOutcome>;
  /** Takes one client off, by the hash the platform was given. */
  remove(hash: string): Promise<AudienceOutcome>;
}

export interface AudienceLists {
  readonly google: AudienceList | null;
  readonly meta: AudienceList | null;
}

/** Each platform's list as its provider var names it: the stub, none, or the real one where its list is set. */
export function createAudienceLists(
  providers: { readonly META_CAPI_PROVIDER: string; readonly GOOGLE_ADS_PROVIDER: string },
  settings: ConversionSettings,
  deps: VendorFetchDependencies & { readonly now: () => Date },
): AudienceLists {
  const { meta, google, testMode } = settings;
  const listOf = (provider: string, platform: AudiencePlatform, real: () => AudienceList | null) => {
    if (provider === "stub") return createStubAudience(platform, deps.log);
    return provider === "none" ? null : real();
  };
  return {
    google: listOf(providers.GOOGLE_ADS_PROVIDER, "google", () =>
      google?.audienceListId === undefined || google.audienceListId === null
        ? null
        : createGoogleAudience({ ...google, listId: google.audienceListId }, testMode, deps),
    ),
    meta: listOf(providers.META_CAPI_PROVIDER, "meta", () =>
      meta?.audience === undefined || meta.audience === null ? null : createMetaAudience(meta.audience, deps),
    ),
  };
}
