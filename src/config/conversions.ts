// What sending conversions to the ad platforms needs (docs/decisions/0288-attribution-and-conversions.md), every value
// from the Worker's own secrets: Meta's dataset and token, and Google's Ads account, its four conversion actions and
// the service account the Worker signs in as. A platform whose secrets are none of them set is off, and its conversions
// wait; one with only some set is refused at start. In test mode nothing sent counts: Meta's go to its Test Events,
// Google's are validateOnly. Staging is never otherwise.

export interface MetaSettings {
  readonly datasetId: string;
  readonly token: string;
  /** Required in test mode. */
  readonly testEventCode: string | null;
  /** Where a click-to-WhatsApp ad's conversions go, where they are on; null where they are not. */
  readonly chats: MetaChatSettings | null;
  /** The Converted clients customer list and the token that may write to it, where it is on; null where it is not. */
  readonly audience: { readonly id: string; readonly token: string } | null;
}

/**
 * Click-to-WhatsApp ads' conversions, Meta's Conversions API for Business Messaging: our WhatsApp Business Account,
 * the dataset linked to it, and a token with its WhatsApp permissions (whatsapp_business_manage_events).
 */
export interface MetaChatSettings {
  readonly wabaId: string;
  readonly datasetId: string;
  readonly token: string;
}

/** The events Google is told of: a lead reaches it from GA4 in the browser instead. */
export type GoogleEvent = "consult_booked" | "consult_done" | "first_fit_paid" | "service_paid";

export interface GoogleSettings {
  /** The Ads account, ten digits. */
  readonly customerId: string;
  /** The manager account Google Ads is reached through, where there is one. */
  readonly loginCustomerId: string | null;
  /** Each event's conversion action, by its ID. */
  readonly actions: Readonly<Record<GoogleEvent, string>>;
  readonly serviceAccount: { readonly clientEmail: string; readonly privateKey: string };
  /** The Converted clients Customer Match list, where it is on; null where it is not. */
  readonly audienceListId: string | null;
}

/**
 * Each environment's Converted clients lists (docs/decisions/0355-converted-clients-audiences.md): an environment may
 * write to its own alone, so the start refuses another's. They are IDs, not secrets; each is set as a secret beside
 * its platform's others.
 */
export const AUDIENCE_IDS = {
  production: { google: "9514232387", meta: "120262129444360370" },
  staging: { google: "9514232390", meta: "120262129444580370" },
} as const;

/**
 * GA4's Measurement Protocol (docs/decisions/0362-tryon-look-shared.md): the site's own data stream in each environment,
 * which the site's tag also sends to (site/src/lib/analytics-ids.ts), and the stream's API secret.
 */
export interface Ga4Settings {
  readonly measurementId: string;
  readonly apiSecret: string;
}

/** Each environment's GA4 web stream: public IDs, the same the site's pages carry. */
export const GA4_MEASUREMENT_IDS = { production: "G-SYKFYCBTQE", staging: "G-4FDVTM1EHH" } as const;

export interface ConversionSettings {
  readonly testMode: boolean;
  /**
   * The first instant of India's day sending to Google and Meta began, CONVERSIONS_FROM: what happened before it is
   * history its clients were never told would be shared, and is never sent. Null where no day is set.
   */
  readonly sendsFrom: string | null;
  readonly meta: MetaSettings | null;
  readonly google: GoogleSettings | null;
  /** GA4's Measurement Protocol, where its secret is set; null where it is not, and its events wait. */
  readonly ga4: Ga4Settings | null;
}

/** Each Google event's secret, the conversion action's ID. */
export const GOOGLE_ACTION_SECRETS: Readonly<Record<GoogleEvent, string>> = {
  consult_booked: "GOOGLE_ADS_ACTION_CONSULT_BOOKED",
  consult_done: "GOOGLE_ADS_ACTION_CONSULT_DONE",
  first_fit_paid: "GOOGLE_ADS_ACTION_FIRST_FIT_PAID",
  service_paid: "GOOGLE_ADS_ACTION_SERVICE_PAID",
};
