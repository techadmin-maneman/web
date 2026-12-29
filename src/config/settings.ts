// Turns the Worker's vars and secrets into typed settings, listing every
// problem instead of stopping at the first. The startup guard (src/guard.ts)
// refuses to run while any problem remains; see
// docs/decisions/0003-environment-identity-guard.md. Each var is read through ./env-reader.ts, and each section of
// the settings in ./settings-sections.ts.

import { readAdSpendSettings, type AdSpendSettings } from "./ad-spend.ts";
import { readInstagram, type InstagramSettings } from "./instagram.ts";
import { readCalling, readCallTestToken, type CallingSettings } from "./calling-settings.ts";
import { readConversions } from "./conversion-settings.ts";
import { readFrappe, type FrappeSettings } from "./hr-settings.ts";
import type { ConversionSettings } from "./conversions.ts";
import type { SigningKeys } from "../lib/signed-token.ts";
import type { EvolutionSettings } from "./evolution.ts";
import type { SentryDsn } from "../lib/sentry-dsn.ts";
import type { Msg91Settings, Msg91SmsSettings } from "./msg91.ts";
import { ENABLED_SURFACES, type EnvironmentName } from "./environments.ts";
import { type GstRegistration } from "./gst.ts";
import { Reader, type Env } from "./env-reader.ts";
import type { VapidKeys } from "./web-push.ts";
import { readUsageSettings, type UsageSettings } from "./usage-settings.ts";
import {
  type ProvidersRead,
  readAccess,
  readGeocode,
  readLogin,
  readMessaging,
  readRazorpay,
  readPush,
  readTryon,
  readWatchers,
  readZohoClients,
  TURNSTILE_TEST_SECRETS,
} from "./settings-sections.ts";

export interface TryonSettings {
  /** Per salted IP hash, per India clock hour. */
  readonly uploadIpHourlyLimit: number;
  readonly generateIpHourlyLimit: number;
  /** Per mobile number, per India day. */
  readonly claimMobileDailyLimit: number;
  readonly resultMessageMobileDailyLimit: number;
  /**
   * Global ceilings per India day. The render ceiling caps YouCam spend;
   * all three cap R2 use, and so what it costs (docs/decisions/0194-the-build-on-workers-paid.md).
   */
  readonly renderDailyCeiling: number;
  readonly uploadDailyCeiling: number;
  readonly resultReadDailyCeiling: number;
  /** Days a result is kept once ready: 14 in production, the photo notice's limit; less on staging. */
  readonly resultRetentionDays: number;
  /** Signs upload and result links. */
  readonly linkSigningKey: SigningKeys;
  /** Present when IMAGE_PROVIDER is "youcam". */
  readonly youcamApiKey: string | null;
  /** Where YouCam fetches the looks' reference photographs: https, ending in their version. */
  readonly refsUrl: string;
}

export interface MessagingSettings {
  /** Off: every result message is skipped and the gate promises no WhatsApp copy. */
  readonly enabled: boolean;
  /**
   * When not empty, an automatic message (a reminder, or one to someone other than who acted) goes only to these
   * E.164 numbers (staging: the founders' handsets); a login code and a message that answers the person who just
   * acted go anywhere regardless (`MESSAGE_CLASSES`, src/config/message-templates.ts; ADR 0097).
   */
  readonly allowlist: readonly string[];
  /**
   * Staging's allowlist set to "*": every real person's number, so anyone signing in sees the whole flow, reminders
   * included. A record our own scripts made (a test record) is still messaged only on a list naming it.
   */
  readonly everyone: boolean;
  /** Present when MESSAGING_PROVIDER is "evolution". */
  readonly evolution: EvolutionSettings | null;
  /** Present when MESSAGING_PROVIDER is "msg91". */
  readonly msg91: Msg91Settings | null;
}

/** A number an automatic message may go to: every number, unless there is an allowlist and it does not name this one. */
export const onAllowlist = (messaging: MessagingSettings, mobileE164: string): boolean =>
  messaging.everyone || messaging.allowlist.length === 0 || messaging.allowlist.includes(mobileE164);

export interface ZohoSettings {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly refreshToken: string;
  /** e.g. accounts.zoho.in */
  readonly accountsHost: string;
  /** e.g. www.zohoapis.in */
  readonly apiHost: string;
  /**
   * The lead assignment rule applied to new bookings, where the org has one.
   * Null where it has none: Zoho then leaves the record with the API user, and
   * an org without a rule must not stop the Worker from starting.
   */
  readonly larId: string | null;
}

/** Zoho Expense, on Books' Zoho client: its organisation, and the account reimbursements are paid from. */
export interface ZohoExpenseSettings {
  readonly orgId: string;
  readonly accountId: string;
}

/** Books' own Zoho client, in the real org. */
export interface ZohoBooksSettings {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly refreshToken: string;
  /** e.g. accounts.zoho.in */
  readonly accountsHost: string;
  /** e.g. www.zohoapis.in, where Books answers at /books/v3. */
  readonly apiHost: string;
  /** The Books organisation invoices and receipts are in. */
  readonly orgId: string;
  /** Zoho Expense, whose approved reports are paid with salary; null where its organisation is not set. */
  readonly expense: ZohoExpenseSettings | null;
  /**
   * The Books account Razorpay holds our money in, Razorpay Clearing: each Razorpay payment is deposited to it and each
   * refund paid from it. Without it, refunds are not recorded in Books and their vouchers wait (docs/open-points.md).
   */
  readonly refundAccountId: string | null;
  /**
   * Where Razorpay's settlements post (docs/decisions/0261-razorpay-money-in-books.md): the company's bank account its
   * payouts reach, and the expense account its fees are booked to, with the tax its fee's GST is claimed under once
   * GST is on. Without the bank's and the fee's accounts, settlements wait unrecorded.
   */
  readonly bankAccountId: string | null;
  readonly gatewayFeesAccountId: string | null;
  /** Razorpay's GSTIN and its state, as its tax invoice to us names them, so its fee's GST is input credit. */
  readonly gateway: { readonly gstin: string; readonly stateCode: string } | null;
  /** Empty while GST is off in Books; the CA's figures once it is on. */
  readonly gst: GstRegistration;
  /**
   * Whether the hourly item check makes and writes Books' items from the console's services and the price book
   * (src/domain/books/books-items.ts): on where the price book holds the prices Books is to carry.
   */
  readonly itemPush: boolean;
  /**
   * The accounts a receipt's bill posts to (src/domain/books/books-bills.ts): a hair system's lines to Cost of Goods
   * Sold, a consumable's to Raw Materials and Consumables, a tool's to Furniture and Equipment, a fixed asset. Null while
   * any is unset, and no bill is made.
   */
  readonly billAccounts: { readonly hairSystems: string; readonly consumables: string; readonly tools: string } | null;
}

/** Razorpay (docs/decisions/0044-payments-mirror.md). */
export interface RazorpaySettings {
  /** Public: Checkout takes it in the browser. rzp_test_ on staging, rzp_live_ in production. */
  readonly keyId: string;
  readonly keySecret: string;
  /**
   * Signs the webhook's events: at least 32 characters, and required for self-serve booking. Without it the webhook
   * answers 404.
   */
  readonly webhookSecret: string | null;
}

export interface GeocodeSettings {
  /**
   * Google Maps Platform, restricted to Places and Geocoding and to this
   * Worker's IPs (docs/provisioning.md, step 13). Null unless GEOCODE_PROVIDER is
   * "google".
   */
  readonly apiKey: string | null;
  /**
   * Requests to Google allowed in an India day, counted across every client.
   * It refuses rather than spends: a card is behind this key, and
   * Google's budget alerts are not a spending cap
   * (docs/decisions/0054-address-capture.md). Always read, so the ceiling holds
   * for the stub too and a test cannot pass a build that would not hold.
   */
  readonly dailyCeiling: number;
}

export interface AccessSettings {
  /** The Cloudflare Access team domain, e.g. summer-math-0275.cloudflareaccess.com. */
  readonly teamDomain: string;
  /** The ops console's Access application audience tag. Required once the ops surface is switched on. */
  readonly opsAudience: string | null;
}

export interface LoginSettings {
  /** The HMAC key login codes are hashed under. Required wherever the client surface is switched on. */
  readonly codePepper: string;
  readonly codeMobileDailyLimit: number;
  readonly codeIpHourlyLimit: number;
  /** Codes sent a day across every number: the hard limit on what a flood of requests can send. */
  readonly codeDailyCeiling: number;
  /** The site's codes in a day: every booking from it asks one. */
  readonly formCodeDailyCeiling: number;
  /** The same limit for the technician app's codes, which only an active technician's number is sent. */
  readonly techCodeDailyCeiling: number;
  /**
   * Locally only, every code is this one, so the browser tests can log in
   * through the stub messaging provider. The guard refuses it anywhere else.
   */
  readonly fixedCode: string | null;
  /**
   * On staging only, the code our own test records ("Staging test …") sign in with, so a test can walk the real
   * login screens without reading a WhatsApp nobody owns. The guard refuses it anywhere else.
   */
  readonly testRecordCode: string | null;
  /** Present when SMS_PROVIDER is "msg91". */
  readonly sms: Msg91SmsSettings | null;
}

export interface Settings {
  readonly leadMobileDailyLimit: number;
  readonly leadIpDailyLimit: number;
  readonly turnstileSecret: string;
  /**
   * Also accept Cloudflare's dummy test token. Staging only, which is behind
   * Access, so it can be tested before any page renders the real widget.
   */
  readonly acceptTurnstileTestToken: boolean;
  /**
   * Clients book, move and cancel in the app, and pay through Razorpay (docs/decisions/0045-self-serve-booking.md).
   * Off, the booking routes answer 409 ops_assisted and the app opens WhatsApp instead.
   */
  readonly selfServeBooking: boolean;
  /**
   * Clients book, move and cancel a free consultation themselves, on the site and in the app, with no payment taken;
   * on wherever selfServeBooking is (SELF_SERVE_CONSULTATIONS). Paid visits then go through ops.
   */
  readonly selfServeConsultations: boolean;
  /**
   * Clients sign off a first fit or a replacement in their own app before it closes done
   * (docs/decisions/0254-client-signs-off-the-fit.md). Off until the app that asks them ships: the technician's card
   * has no sign-off, and a fit closes done as before.
   */
  readonly clientSignOff: boolean;
  /**
   * A one visit's hair system is approved and paid for by the client in their own app before the fit starts
   * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). Off until the apps that ask and pay ship: the fit is
   * paid by a link once fitted, as before.
   */
  readonly payBeforeFit: boolean;
  /** The referrer's first name on their invite, for those who agreed to it (ADR 0025, item 24). */
  readonly referrerNameOnInvite: boolean;
  readonly ipHashSalt: string;
  /** Where alerts are posted. Optional locally only. */
  readonly alertWebhookUrl: string | null;
  /** Where new-lead notices are posted: LEAD_WEBHOOK_URL, or else the alert webhook. */
  readonly leadWebhookUrl: string | null;
  /** URGENT_WEBHOOK_URL: a second space the urgent alerts are posted to as well, its phones set to ring. Optional. */
  readonly urgentWebhookUrl: string | null;
  /** HEARTBEAT_URL: the outside monitor the cron pings after each run (src/providers/heartbeat.ts). Optional. */
  readonly heartbeatUrl: string | null;
  /** BACKUP_PUBLIC_KEY: the public key the weekly backup is encrypted to (src/domain/platform/backups.ts). */
  readonly backupPublicKey: string | null;
  /** SENTRY_DSN: where each error line is reported (src/providers/error-tracking.ts). Optional: unset, none is. */
  readonly sentryDsn: SentryDsn | null;
  /** Present when CRM_PROVIDER is "zoho". */
  readonly zohoCrm: ZohoSettings | null;
  /** Present when BOOKS_PROVIDER is "zoho". */
  readonly zohoBooks: ZohoBooksSettings | null;
  /**
   * Present when PAYMENTS_PROVIDER is "razorpay", and for the stub, with no keys: locally its payments arrive by the
   * same signed webhook, with a placeholder secret (docs/getting-started.md).
   */
  readonly razorpay: RazorpaySettings | null;
  /** Present when HR_PROVIDER is "frappe" (./hr-settings.ts). */
  readonly frappe: FrappeSettings | null;
  /** Present when a provider is set up for the calls of a flow, whether or not any is placed (./calling-settings.ts). */
  readonly calling: CallingSettings | null;
  /** Staging alone: the token of the one test call; null for none (./calling-settings.ts). */
  readonly callTestToken: string | null;
  /** Present when ACCESS_PROVIDER is "cloudflare". */
  readonly access: AccessSettings | null;
  /**
   * The people who hold every department nationally whatever the Staff list says, so a new environment's empty list
   * cannot lock everyone out of the console (STAFF_BOOTSTRAP_ADMINS).
   */
  readonly staffBootstrapAdmins: readonly string[];
  /**
   * Staging alone: the person on the Staff list whose roles a listed service token acts with, so a test run can use
   * the console's own controls. Null everywhere else, where a service token only views (SERVICE_TOKEN_ACTS_AS).
   */
  readonly serviceTokenActsAs: string | null;
  /** The address search: its key when there is one, and its daily ceiling always. */
  readonly geocode: GeocodeSettings;
  /** The dispatch board's drive times and day map: Google's key, or null unless ROUTES_PROVIDER is "google". */
  readonly routes: { readonly apiKey: string | null };
  /**
   * The nightly reporting copy: the secret its client keys are made with, so a key stays the same from night to night
   * and only the API can trace it back. Null unless ANALYTICS_PROVIDER is "supabase".
   */
  readonly analytics: { readonly clientKeySecret: string | null };
  /** PostHog, for the milestones from our own records (docs/posthog/DESIGN.md). */
  readonly usage: UsageSettings;
  readonly login: LoginSettings;
  readonly tryon: TryonSettings;
  /** The key pair the technicians' pushes are signed with; null where none is set, and no push is sent. */
  readonly push: VapidKeys | null;
  readonly messaging: MessagingSettings;
  /** Our Instagram account's messages; null where its token is not set (docs/decisions/0414-instagram-in-the-inbox.md). */
  readonly instagram: InstagramSettings | null;
  /** Sending conversions to Meta and Google: each platform's secrets, and whether it runs in test mode (ADR 0288). */
  readonly conversions: ConversionSettings;
  /** The ad accounts our ads' cost is read from, each null until its secrets are set (ADR 0400). */
  readonly adSpend: AdSpendSettings;
  /**
   * DEV_ROUTES=on, locally only: the routes that stand in on a laptop for what a technician's phone does, such as
   * closing a job (src/routes/dev-visits.ts). The guard refuses it anywhere else, and no other environment's app has
   * the routes.
   */
  readonly devRoutes: boolean;
}

/** Staging's test operator, whom a service token may act as; refused anywhere else. */
function readServiceTokenActsAs(read: Reader, environment: EnvironmentName | undefined): string | null {
  const [actsAs = null] = read.emails("SERVICE_TOKEN_ACTS_AS");
  if (actsAs !== null && environment !== "staging") {
    read.problems.push("SERVICE_TOKEN_ACTS_AS is for staging alone: a service token only views anywhere else");
  }
  return actsAs;
}

/**
 * The switches that are a flag and nothing more: the referrer's name on their invite, clients' sign-off in the app, and
 * the fit paid for before it starts.
 */
const readSwitches = (read: Reader) => ({
  referrerNameOnInvite: read.flag("REFERRER_NAME_ON_INVITE"),
  clientSignOff: read.flag("CLIENT_SIGN_OFF"),
  payBeforeFit: read.flag("PAY_BEFORE_FIT"),
});

/**
 * What the Worker sends from the cron: the technicians' pushes, conversions to the ad platforms, leave to HR, the calls
 * of a flow, and the milestones to PostHog; and what it reads there, the ads' cost and Instagram's messages.
 */
const readSenders = (read: Reader, providers: ProvidersRead, environment: EnvironmentName | undefined) => ({
  push: readPush(read),
  conversions: readConversions(read, providers, environment),
  adSpend: readAdSpendSettings(read, providers),
  instagram: readInstagram(read, environment),
  frappe: readFrappe(read, providers, environment),
  calling: readCalling(read, providers, environment),
  callTestToken: readCallTestToken(read, environment),
  usage: readUsageSettings(read, providers, environment),
});

export function readSettings(
  env: Env,
  environment: EnvironmentName | undefined,
  providers: ProvidersRead,
): { settings: Settings; problems: string[] } {
  const read = new Reader(env);
  const isRemote = environment === "staging" || environment === "production";
  const isLocal = environment === "local";

  const turnstileSecret = read.text("TURNSTILE_SECRET");
  if (environment === "production" && TURNSTILE_TEST_SECRETS.has(turnstileSecret)) {
    read.problems.push("TURNSTILE_SECRET is a Cloudflare test secret in production");
  }
  const acceptTurnstileTestToken = read.flag("TURNSTILE_ACCEPT_TEST_TOKEN");
  const selfServeBooking = read.flag("SELF_SERVE_BOOKING");
  if (selfServeBooking && providers.PAYMENTS_PROVIDER === "none") {
    read.problems.push("SELF_SERVE_BOOKING needs a PAYMENTS_PROVIDER: clients would book without paying");
  }
  if (environment === "production" && acceptTurnstileTestToken) {
    read.problems.push("TURNSTILE_ACCEPT_TEST_TOKEN is on in production");
  }
  const ipHashSalt = read.text("IP_HASH_SALT");
  if (ipHashSalt !== "" && ipHashSalt.length < 32) read.problems.push("IP_HASH_SALT must be at least 32 characters");

  const alertWebhookUrl = isRemote ? read.text("ALERT_WEBHOOK_URL") : read.optionalText("ALERT_WEBHOOK_URL");
  if (alertWebhookUrl !== null && alertWebhookUrl !== "" && !alertWebhookUrl.startsWith("https://")) {
    read.problems.push("ALERT_WEBHOOK_URL must be an https:// URL");
  }
  const leadWebhookUrl = read.optionalText("LEAD_WEBHOOK_URL");
  if (leadWebhookUrl !== null && !leadWebhookUrl.startsWith("https://")) {
    read.problems.push("LEAD_WEBHOOK_URL must be an https:// URL");
  }
  const urgentWebhookUrl = read.optionalText("URGENT_WEBHOOK_URL");
  if (urgentWebhookUrl !== null && !urgentWebhookUrl.startsWith("https://")) {
    read.problems.push("URGENT_WEBHOOK_URL must be an https:// URL");
  }
  const watchers = readWatchers(read);
  const zohoClients = readZohoClients(read, providers);
  const razorpay = readRazorpay(read, providers, environment, selfServeBooking);
  const geocode = readGeocode(read, providers, isLocal);
  const access = readAccess(read, providers, environment);

  const clientOn = environment !== undefined && ENABLED_SURFACES[environment].includes("client");
  if (clientOn && providers.BOOKS_PROVIDER === "none") {
    read.problems.push(
      'BOOKS_PROVIDER is "none" while the client surface is on: invoices and receipts come from Zoho Books',
    );
  }
  const login = readLogin(read, providers, { environment, clientOn });

  const devRoutes = read.optionalText("DEV_ROUTES");
  if (devRoutes !== null && environment !== "local") {
    read.problems.push("DEV_ROUTES is set outside local: its routes would close jobs no technician worked");
  }

  const messaging = readMessaging(read, providers, environment);

  const settings: Settings = {
    leadMobileDailyLimit: read.fixedLimit("LEAD_MOBILE_DAILY_LIMIT", isLocal),
    leadIpDailyLimit: read.fixedLimit("LEAD_IP_DAILY_LIMIT", isLocal),
    turnstileSecret,
    acceptTurnstileTestToken,
    selfServeBooking,
    selfServeConsultations: selfServeBooking || read.optionalFlag("SELF_SERVE_CONSULTATIONS"),
    ...readSwitches(read),
    ipHashSalt,
    alertWebhookUrl: alertWebhookUrl === "" ? null : alertWebhookUrl,
    leadWebhookUrl: leadWebhookUrl ?? (alertWebhookUrl === "" ? null : alertWebhookUrl),
    urgentWebhookUrl,
    ...watchers,
    ...zohoClients,
    razorpay,
    access,
    staffBootstrapAdmins: read.emails("STAFF_BOOTSTRAP_ADMINS"),
    serviceTokenActsAs: readServiceTokenActsAs(read, environment),
    geocode,
    routes: { apiKey: providers.ROUTES_PROVIDER === "google" ? read.text("GOOGLE_MAPS_API_KEY") : null },
    analytics: { clientKeySecret: readClientKeySecret(read, providers) },
    login,
    tryon: readTryon(read, providers, isLocal),
    messaging,
    ...readSenders(read, providers, environment),
    devRoutes: environment === "local" && devRoutes === "on",
  };
  return { settings, problems: read.problems };
}

/** The stub copy's key secret, for local runs and tests; a real copy never uses it. */
const STUB_CLIENT_KEY = "the stub reporting copy, which no one reads";

/**
 * The reporting copy's key secret, long enough that a key cannot be guessed back to a person. PostHog's keys are made
 * with it too (src/domain/analytics/usage-key.ts), so the two read side by side.
 */
function readClientKeySecret(read: Reader, providers: ProvidersRead): string | null {
  const { ANALYTICS_PROVIDER: copy, POSTHOG_PROVIDER: posthog } = providers;
  if (copy !== "supabase" && posthog !== "posthog")
    return copy === "stub" || posthog === "stub" ? STUB_CLIENT_KEY : null;
  const secret = read.text("ANALYTICS_CLIENT_KEY");
  if (secret.length < 32) read.problems.push("ANALYTICS_CLIENT_KEY must be at least 32 characters");
  return secret;
}
