// The platforms a retargeting signal goes to (docs/decisions/0362-tryon-look-shared.md): Meta's Conversions API, as a
// custom event on the Pixel's dataset, and GA4's Measurement Protocol, as an event on the site's own stream. A signal
// is never a conversion: no platform is told it as a lead, and none counts it as one. Only this file knows which
// implementation runs. A platform with no credentials, or switched off, is null, and its signals wait.

import type { ConversionSettings } from "../../config/conversions.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import type { SendOutcome } from "../conversions/index.ts";
import { createMetaSignals } from "../conversions/meta.ts";
import { createGa4Signals } from "./ga4.ts";
import { createStubSignals } from "./stub.ts";

/** What each platform is told of a signal, the person's number hashed already. */
export interface SignalToSend {
  readonly eventId: string;
  readonly signal: "tryon_look_shared";
  readonly occurredAt: Date;
  /** The page it began on, which Meta asks of a website's event. */
  readonly sourceUrl: string;
  /** The number, hashed as Meta takes it (src/lib/ad-match.ts). */
  readonly phone: string;
  /** Our person's ID, hashed. */
  readonly externalId: string;
  /** What the browser gave at the claim, where the visitor did not decline the cookie bar. */
  readonly browser: {
    readonly fbc: string | null;
    readonly fbp: string | null;
    readonly ip: string | null;
    readonly userAgent: string | null;
  };
  /** GA4's IDs for the visitor, from the claim's page; null where the page had none, and GA4 is not sent it. */
  readonly ga: { readonly clientId: string; readonly sessionId: string | null } | null;
}

export interface SignalPlatform {
  /** Sends one signal; in test mode, to Meta's Test Events or GA4's validation server, so nothing counts. */
  send(signal: SignalToSend): Promise<SendOutcome>;
}

export interface SignalPlatforms {
  readonly meta: SignalPlatform | null;
  readonly ga4: SignalPlatform | null;
}

/** Each platform as its provider var names it; null for "none", or where its settings are missing. */
export function createSignalPlatforms(
  providers: { readonly META_CAPI_PROVIDER: string; readonly GA4_MP_PROVIDER: string },
  settings: ConversionSettings,
  deps: VendorFetchDependencies,
): SignalPlatforms {
  const { meta, ga4, testMode } = settings;
  const metaOf = (): SignalPlatform | null => {
    if (providers.META_CAPI_PROVIDER === "stub") return createStubSignals("meta", deps.log);
    return providers.META_CAPI_PROVIDER === "none" || meta === null ? null : createMetaSignals(meta, testMode, deps);
  };
  const ga4Of = (): SignalPlatform | null => {
    if (providers.GA4_MP_PROVIDER === "stub") return createStubSignals("ga4", deps.log);
    return providers.GA4_MP_PROVIDER === "none" || ga4 === null ? null : createGa4Signals(ga4, testMode, deps);
  };
  return { meta: metaOf(), ga4: ga4Of() };
}
