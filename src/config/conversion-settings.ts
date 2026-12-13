// Reading what sending conversions needs from the Worker's secrets (./conversions.ts; docs/decisions/0288-attribution-
// and-conversions.md): a platform is on once each of its secrets is set, off while none is, and refused at start with
// some set and others missing, or set to something it cannot be. Staging may only send in test mode.

import {
  AUDIENCE_IDS,
  GA4_MEASUREMENT_IDS,
  type Ga4Settings,
  GOOGLE_ACTION_SECRETS,
  type ConversionSettings,
  type GoogleEvent,
  type GoogleSettings,
  type MetaChatSettings,
  type MetaSettings,
} from "./conversions.ts";
import type { EnvironmentName } from "./environments.ts";
import { indiaInstant } from "../lib/india-time.ts";
import type { Reader } from "./env-reader.ts";
import type { ProvidersRead } from "./settings-sections.ts";

const META_SECRETS = ["META_DATASET_ID", "META_CAPI_TOKEN"] as const;
/** A click-to-WhatsApp ad's conversions: on beside Meta's own, once each is set. */
const META_CHAT_SECRETS = ["META_WABA_ID", "META_CHATS_DATASET_ID", "META_CHATS_TOKEN"] as const;
/** The Converted clients customer list: on beside Meta's own, once both are set. */
const META_AUDIENCE_SECRETS = ["META_AUDIENCE_ID", "META_AUDIENCE_TOKEN"] as const;
const GOOGLE_SECRETS = [
  "GOOGLE_ADS_CUSTOMER_ID",
  "GOOGLE_SERVICE_ACCOUNT_KEY",
  ...Object.values(GOOGLE_ACTION_SECRETS),
];

/** Whether all, none or only some of these secrets are set; some set is a problem named for the first missing. */
function setOf(read: Reader, names: readonly string[]): "all" | "none" {
  const missing = names.filter((name) => read.optionalText(name) === null);
  if (missing.length === 0) return "all";
  if (missing.length < names.length)
    read.problems.push(`${missing.join(", ")} not set, beside the others it goes with`);
  return "none";
}

/** A list of another environment's, which this one may never write to; a problem where it is. */
function ownList(
  read: Reader,
  list: { name: string; id: string; platform: "google" | "meta" },
  environment?: EnvironmentName,
) {
  const others = Object.entries(AUDIENCE_IDS).filter(([owner]) => owner !== (environment ?? "local"));
  if (others.some(([, ids]) => ids[list.platform] === list.id))
    read.problems.push(`${list.name} is another environment's list`);
}

function readMetaAudience(read: Reader, environment?: EnvironmentName): MetaSettings["audience"] {
  if (setOf(read, META_AUDIENCE_SECRETS) === "none") return null;
  const id = read.text("META_AUDIENCE_ID");
  if (!/^\d{10,20}$/.test(id)) read.problems.push("META_AUDIENCE_ID must be the custom audience's number");
  ownList(read, { name: "META_AUDIENCE_ID", id, platform: "meta" }, environment);
  return { id, token: read.text("META_AUDIENCE_TOKEN") };
}

function readGoogleAudience(read: Reader, environment?: EnvironmentName): string | null {
  const id = read.optionalText("GOOGLE_ADS_AUDIENCE_LIST_ID");
  if (id === null) return null;
  if (!/^\d{5,20}$/.test(id)) read.problems.push("GOOGLE_ADS_AUDIENCE_LIST_ID must be the user list's ID, its digits");
  ownList(read, { name: "GOOGLE_ADS_AUDIENCE_LIST_ID", id, platform: "google" }, environment);
  return id;
}

function readMeta(read: Reader, testMode: boolean, environment?: EnvironmentName): MetaSettings | null {
  if (setOf(read, META_SECRETS) === "none") return null;
  const datasetId = read.text("META_DATASET_ID");
  if (!/^\d{10,20}$/.test(datasetId)) read.problems.push("META_DATASET_ID must be the dataset's (Pixel's) number");
  const testEventCode = read.optionalText("META_TEST_EVENT_CODE");
  if (testMode && testEventCode === null) {
    read.problems.push("META_TEST_EVENT_CODE is not set: in test mode Meta's events go to its Test Events alone");
  }
  return {
    datasetId,
    token: read.text("META_CAPI_TOKEN"),
    testEventCode,
    chats: readMetaChats(read),
    audience: readMetaAudience(read, environment),
  };
}

function readMetaChats(read: Reader): MetaChatSettings | null {
  if (setOf(read, META_CHAT_SECRETS) === "none") return null;
  const wabaId = read.text("META_WABA_ID");
  if (!/^\d{10,20}$/.test(wabaId)) read.problems.push("META_WABA_ID must be the WhatsApp Business Account's number");
  const datasetId = read.text("META_CHATS_DATASET_ID");
  if (!/^\d{10,20}$/.test(datasetId)) {
    read.problems.push("META_CHATS_DATASET_ID must be the number of the dataset linked to the WhatsApp account");
  }
  return { wabaId, datasetId, token: read.text("META_CHATS_TOKEN") };
}

/** An Ads account's ID as Google Ads shows it, "782-892-1498", as the ten digits the API takes. */
export function accountId(read: Reader, name: string): string | null {
  const given = read.optionalText(name);
  if (given === null) return null;
  const digits = given.replace(/-/g, "");
  if (!/^\d{10}$/.test(digits)) read.problems.push(`${name} must be a Google Ads account's ten digits`);
  return digits;
}

/** A service account's JSON key, as Google gave it: its e-mail and its private key. */
export function serviceAccountOf(read: Reader, name: string): GoogleSettings["serviceAccount"] {
  try {
    const key = JSON.parse(read.text(name)) as {
      client_email?: unknown;
      private_key?: unknown;
    };
    if (typeof key.client_email === "string" && typeof key.private_key === "string") {
      return { clientEmail: key.client_email, privateKey: key.private_key };
    }
  } catch {
    // Named below.
  }
  read.problems.push(`${name} must be the service account's JSON key, as Google Cloud gave it`);
  return { clientEmail: "", privateKey: "" };
}

function readGoogle(read: Reader, environment?: EnvironmentName): GoogleSettings | null {
  if (setOf(read, GOOGLE_SECRETS) === "none") return null;
  const actions = Object.fromEntries(
    Object.entries(GOOGLE_ACTION_SECRETS).map(([event, name]) => {
      const id = read.text(name);
      if (!/^\d{5,20}$/.test(id)) read.problems.push(`${name} must be the conversion action's ID, its digits`);
      return [event, id];
    }),
  ) as Record<GoogleEvent, string>;
  return {
    customerId: accountId(read, "GOOGLE_ADS_CUSTOMER_ID") ?? "",
    loginCustomerId: accountId(read, "GOOGLE_ADS_LOGIN_CUSTOMER_ID"),
    actions,
    serviceAccount: serviceAccountOf(read, "GOOGLE_SERVICE_ACCOUNT_KEY"),
    audienceListId: readGoogleAudience(read, environment),
  };
}

/** India's midnight at the start of the day, as an instant; the epoch, with a problem, for a day that cannot be. */
function startOfDay(read: Reader, day: string): string {
  const real = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`));
  if (!real || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) {
    read.problems.push("CONVERSIONS_FROM must be a day, 2026-11-21");
    return new Date(0).toISOString();
  }
  return indiaInstant(day, "00:00").toISOString();
}

/** GA4's Measurement Protocol: on in production and on staging once its secret is set; never locally. */
function readGa4(read: Reader, environment?: EnvironmentName): Ga4Settings | null {
  const apiSecret = read.optionalText("GA4_MP_API_SECRET");
  if (apiSecret === null) return null;
  if (environment !== "production" && environment !== "staging") {
    read.problems.push("GA4_MP_API_SECRET is set where no GA4 stream is ours: only staging and production send");
    return null;
  }
  return { measurementId: GA4_MEASUREMENT_IDS[environment], apiSecret };
}

export function readConversions(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
): ConversionSettings {
  const testMode = read.optionalFlag("CONVERSIONS_TEST_MODE");
  const meta = providers.META_CAPI_PROVIDER === "meta" ? readMeta(read, testMode, environment) : null;
  const google = providers.GOOGLE_ADS_PROVIDER === "google" ? readGoogle(read, environment) : null;
  if (environment === "staging" && !testMode && (meta !== null || google !== null)) {
    read.problems.push('CONVERSIONS_TEST_MODE must be "true" on staging: its leads and payments are not real');
  }
  const day = read.optionalText("CONVERSIONS_FROM");
  if (day === null && (meta !== null || google !== null)) {
    read.problems.push("CONVERSIONS_FROM is not set: the day sending began, before which nothing is sent");
  }
  const ga4 = providers.GA4_MP_PROVIDER === "ga4" ? readGa4(read, environment) : null;
  return { testMode, meta, google, ga4, sendsFrom: day === null ? null : startOfDay(read, day) };
}
