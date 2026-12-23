// Each section of the settings, read from the Worker's vars and secrets (./settings.ts): Zoho and Books, the GST
// registration, Razorpay, geocoding, Access, the sign-in, the try-on, WhatsApp, the watchers and web push.

import type { Reader } from "./env-reader.ts";
import { ACCESS_TEAM_DOMAIN, ENABLED_SURFACES, type EnvironmentName, type ProviderVar } from "./environments.ts";
import { MAX_RESULT_RETENTION_DAYS } from "./tryon.ts";
import type {
  Settings,
  ZohoSettings,
  ZohoBooksSettings,
  ZohoExpenseSettings,
  RazorpaySettings,
  GeocodeSettings,
  AccessSettings,
  LoginSettings,
  TryonSettings,
  MessagingSettings,
} from "./settings.ts";
import { type GstRegistration, GSTIN_FORMAT, STATE_CODE_FORMAT } from "./gst.ts";
import type { EvolutionSettings } from "./evolution.ts";
import { parseDsn } from "../lib/sentry-dsn.ts";
import { fromBase64Url } from "../lib/base64url.ts";
import { toE164 } from "../lib/mobile.ts";
import type { VapidKeys } from "./web-push.ts";
import type { Msg91Settings, Msg91SmsSettings } from "./msg91.ts";
import { LOOK_FORMS } from "./look-form.ts";
import { QUESTIONS_FORMS } from "./questions-form.ts";
import { BOOKING_FORMS, type WhatsappFormSettings } from "./whatsapp-forms.ts";

/**
 * The most GEOCODE_DAILY_CEILING may be set to. Google's India price list gives
 * the Geocoding SKU 70,000 free calls a month; 80% of that over a 31-day month
 * is 1,806 a day, so a ceiling at or below this cannot reach the free
 * allowance however many days run at it. Expected use is about ten a day
 * (docs/decisions/0054-address-capture.md).
 */
const GEOCODE_CEILING_MAX = 1800;

/**
 * Cloudflare's published Turnstile test secrets. Any of them in production
 * would accept every token, or none.
 */
export const TURNSTILE_TEST_SECRETS = new Set([
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
]);

const ZOHO_HOST = /^[a-z0-9.-]+\.(zoho|zohoapis)\.[a-z.]+$/;

/** The provider vars as the guard read them, before it has refused any: one that failed its check is missing. */
export type ProvidersRead = Partial<Record<ProviderVar, string>>;

/**
 * What watches mm-api from outside it, the cron's heartbeat, the error tracker, and the key its weekly backup is
 * encrypted to.
 */
export function readWatchers(read: Reader): Pick<Settings, "heartbeatUrl" | "sentryDsn" | "backupPublicKey"> {
  const heartbeatUrl = read.optionalText("HEARTBEAT_URL");
  if (heartbeatUrl !== null && !heartbeatUrl.startsWith("https://")) {
    read.problems.push("HEARTBEAT_URL must be an https:// URL");
  }
  const dsn = read.optionalText("SENTRY_DSN");
  const sentryDsn = dsn === null ? null : parseDsn(dsn);
  if (dsn !== null && sentryDsn === null)
    read.problems.push("SENTRY_DSN must be a Sentry DSN: https://<key>@<host>/<project>");
  const backupPublicKey = read.optionalText("BACKUP_PUBLIC_KEY");
  if (backupPublicKey !== null && !/^[A-Za-z0-9+/]{300,}={0,2}$/.test(backupPublicKey)) {
    read.problems.push("BACKUP_PUBLIC_KEY must be the base64 public key scripts/ops/backup-keys.ts prints");
  }
  return { heartbeatUrl, sentryDsn, backupPublicKey };
}

/** Each Zoho host named, which must be a hostname without https://. */
function checkZohoHosts(read: Reader, hosts: readonly (readonly [name: string, host: string])[]): void {
  for (const [name, host] of hosts) {
    if (host !== "" && !ZOHO_HOST.test(host)) read.problems.push(`${name} must be a Zoho hostname, without https://`);
  }
}

/** The CRM's and Books' Zoho clients, each only where its provider is zoho. */
export function readZohoClients(read: Reader, providers: ProvidersRead): Pick<Settings, "zohoCrm" | "zohoBooks"> {
  return {
    zohoCrm: readZoho(read, providers),
    zohoBooks: readZohoBooks(read, providers),
  };
}

/** The CRM's Zoho client, when CRM_PROVIDER is zoho. */
function readZoho(read: Reader, providers: ProvidersRead): ZohoSettings | null {
  if (providers.CRM_PROVIDER !== "zoho") return null;
  const zoho: ZohoSettings = {
    clientId: read.text("ZOHO_CLIENT_ID"),
    clientSecret: read.text("ZOHO_CLIENT_SECRET"),
    refreshToken: read.text("ZOHO_REFRESH_TOKEN"),
    accountsHost: read.text("ZOHO_ACCOUNTS_HOST"),
    apiHost: read.text("ZOHO_API_HOST"),
    larId: read.optionalText("ZOHO_LAR_ID"),
  };
  checkZohoHosts(read, [
    ["ZOHO_ACCOUNTS_HOST", zoho.accountsHost],
    ["ZOHO_API_HOST", zoho.apiHost],
  ]);
  return zoho;
}

/** Zoho Expense on Books' client: its organisation and the account reimbursements are paid from, both or neither. */
function readZohoExpense(read: Reader): ZohoExpenseSettings | null {
  const orgId = read.optionalText("ZOHO_EXPENSE_ORG_ID");
  const accountId = read.optionalText("ZOHO_EXPENSE_ACCOUNT_ID");
  if ((orgId === null) !== (accountId === null)) {
    read.problems.push("ZOHO_EXPENSE_ORG_ID and ZOHO_EXPENSE_ACCOUNT_ID are set together, or neither");
  }
  return orgId === null || accountId === null ? null : { orgId, accountId };
}

/** Books' own Zoho client, its organisation and refund account, when BOOKS_PROVIDER is zoho. */
function readZohoBooks(read: Reader, providers: ProvidersRead): ZohoBooksSettings | null {
  if (providers.BOOKS_PROVIDER !== "zoho") return null;
  const zohoBooks: ZohoBooksSettings = {
    clientId: read.text("ZOHO_BOOKS_CLIENT_ID"),
    clientSecret: read.text("ZOHO_BOOKS_CLIENT_SECRET"),
    refreshToken: read.text("ZOHO_BOOKS_REFRESH_TOKEN"),
    accountsHost: read.text("ZOHO_BOOKS_ACCOUNTS_HOST"),
    apiHost: read.text("ZOHO_BOOKS_API_HOST"),
    orgId: read.text("ZOHO_BOOKS_ORG_ID"),
    expense: readZohoExpense(read),
    refundAccountId: read.optionalText("BOOKS_REFUND_ACCOUNT_ID"),
    bankAccountId: read.optionalText("BOOKS_BANK_ACCOUNT_ID"),
    gatewayFeesAccountId: read.optionalText("BOOKS_GATEWAY_FEES_ACCOUNT_ID"),
    gateway: readGateway(read),
    gst: readGstRegistration(read),
    itemPush: read.flag("BOOKS_ITEM_PUSH"),
    billAccounts: readBillAccounts(read),
  };
  checkZohoHosts(read, [
    ["ZOHO_BOOKS_ACCOUNTS_HOST", zohoBooks.accountsHost],
    ["ZOHO_BOOKS_API_HOST", zohoBooks.apiHost],
  ]);
  return zohoBooks;
}

/** The three accounts a receipt's bill posts to, or none while any is unset. */
function readBillAccounts(read: Reader): ZohoBooksSettings["billAccounts"] {
  const hairSystems = read.optionalText("BOOKS_BILL_HAIR_SYSTEMS_ACCOUNT");
  const consumables = read.optionalText("BOOKS_BILL_CONSUMABLES_ACCOUNT");
  const tools = read.optionalText("BOOKS_BILL_TOOLS_ACCOUNT");
  return hairSystems === null || consumables === null || tools === null ? null : { hairSystems, consumables, tools };
}

/** Razorpay's GST registration, as its tax invoice to us names it; null until both are set. */
function readGateway(read: Reader): ZohoBooksSettings["gateway"] {
  const gstin = read.optionalText("BOOKS_GATEWAY_GSTIN");
  const stateCode = read.optionalText("BOOKS_GATEWAY_GST_STATE");
  if (gstin !== null && !GSTIN_FORMAT.test(gstin)) {
    read.problems.push("BOOKS_GATEWAY_GSTIN is not a GSTIN: 15 characters, such as 29AAGCR4375J1ZU");
  }
  if (stateCode !== null && !STATE_CODE_FORMAT.test(stateCode)) {
    read.problems.push("BOOKS_GATEWAY_GST_STATE must be the two-letter GST code of Razorpay's state, such as KA");
  }
  if ((gstin === null) !== (stateCode === null)) {
    read.problems.push("BOOKS_GATEWAY_GSTIN and BOOKS_GATEWAY_GST_STATE are set together: Books needs both");
  }
  return gstin === null || stateCode === null ? null : { gstin, stateCode };
}

/** The GST registration, each part empty until the CA gives it. */
function readGstRegistration(read: Reader): GstRegistration {
  const gstin = read.optionalText("BOOKS_GSTIN");
  const stateCode = read.optionalText("BOOKS_GST_STATE");
  if (gstin !== null && !GSTIN_FORMAT.test(gstin)) {
    read.problems.push("BOOKS_GSTIN is not a GSTIN: 15 characters, such as 06AAACM1234A1Z5");
  }
  if (stateCode !== null && !STATE_CODE_FORMAT.test(stateCode)) {
    read.problems.push("BOOKS_GST_STATE must be the two-letter GST code of the state registered in, such as HR");
  }
  if (gstin !== null && stateCode === null) {
    read.problems.push(
      "BOOKS_GST_STATE must be set with BOOKS_GSTIN: it is the place of supply of a client whose city is not known",
    );
  }
  return { gstin, stateCode };
}

/** Razorpay's keys, when PAYMENTS_PROVIDER is razorpay; the stub's webhook secret, when it is the stub. */
export function readRazorpay(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
  selfServeBooking: boolean,
): RazorpaySettings | null {
  if (environment === "production") refuseProductionWithoutRazorpay(read, providers, selfServeBooking);
  if (providers.PAYMENTS_PROVIDER === "stub") {
    return { keyId: "", keySecret: "", webhookSecret: read.optionalText("RAZORPAY_WEBHOOK_SECRET") };
  }
  if (providers.PAYMENTS_PROVIDER !== "razorpay") return null;
  const razorpay: RazorpaySettings = {
    keyId: read.text("RAZORPAY_KEY_ID"),
    keySecret: read.text("RAZORPAY_KEY_SECRET"),
    webhookSecret: readWebhookSecret(read, selfServeBooking),
  };
  // Test keys move no money; live keys must never be anywhere else.
  if (environment === "production" && !razorpay.keyId.startsWith("rzp_live_") && razorpay.keyId !== "") {
    read.problems.push("RAZORPAY_KEY_ID is not a live key in production");
  }
  if (environment !== "production" && razorpay.keyId.startsWith("rzp_live_")) {
    read.problems.push("RAZORPAY_KEY_ID is a live key outside production: it would take real money");
  }
  return razorpay;
}

/**
 * Production takes every payment through Razorpay, and its clients book for themselves; only in an outage, with
 * OUTAGE_REQUESTS_ONLY set, are bookings requests ops confirm, still paid by a Razorpay link (ADR 0257).
 */
function refuseProductionWithoutRazorpay(read: Reader, providers: ProvidersRead, selfServeBooking: boolean): void {
  if (providers.PAYMENTS_PROVIDER !== "razorpay") {
    read.problems.push("PAYMENTS_PROVIDER is not razorpay in production: every payment goes through Razorpay");
  }
  if (!selfServeBooking && !read.optionalFlag("OUTAGE_REQUESTS_ONLY")) {
    read.problems.push("SELF_SERVE_BOOKING is off in production without OUTAGE_REQUESTS_ONLY: clients cannot book");
  }
}

/**
 * The only proof a payment event is Razorpay's. Self-serve booking hears of every payment through it, so it must be
 * set then; set, it must be long enough to sign with.
 */
function readWebhookSecret(read: Reader, selfServeBooking: boolean): string | null {
  const secret = read.optionalText("RAZORPAY_WEBHOOK_SECRET");
  if (secret === null) {
    if (selfServeBooking) {
      read.problems.push("RAZORPAY_WEBHOOK_SECRET is not set: self-serve booking would never hear that a client paid");
    }
    return null;
  }
  if (secret.length < 32) read.problems.push("RAZORPAY_WEBHOOK_SECRET must be at least 32 characters");
  return secret;
}

/** The address search: its key when there is one, and its daily ceiling always. */
export function readGeocode(read: Reader, providers: ProvidersRead, isLocal: boolean): GeocodeSettings {
  const geocode: GeocodeSettings = {
    apiKey: providers.GEOCODE_PROVIDER === "google" ? read.text("GOOGLE_MAPS_API_KEY") : null,
    dailyCeiling: read.fixedLimit("GEOCODE_DAILY_CEILING", isLocal),
  };
  // A ceiling of nought is the runbook's kill switch and is deliberate; a
  // ceiling this high is not, and a card pays for it.
  if (geocode.dailyCeiling > GEOCODE_CEILING_MAX) {
    read.problems.push(
      `GEOCODE_DAILY_CEILING must be at most ${String(GEOCODE_CEILING_MAX)}: ` +
        "a day above that could take a month past Google's free allowance",
    );
  }
  return geocode;
}

/** Cloudflare Access, when ACCESS_PROVIDER is cloudflare. A stub is refused in staging. */
export function readAccess(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
): AccessSettings | null {
  if (providers.ACCESS_PROVIDER !== "cloudflare") {
    if (environment === "staging" && providers.ACCESS_PROVIDER === "stub") {
      read.problems.push("ACCESS_PROVIDER is a stub in staging: staff identity is verified everywhere but locally");
    }
    return null;
  }
  const teamDomain = ACCESS_TEAM_DOMAIN;
  const opsOn = environment !== undefined && ENABLED_SURFACES[environment].includes("ops");
  return { teamDomain, opsAudience: opsOn ? read.text("ACCESS_OPS_AUD") : read.optionalText("ACCESS_OPS_AUD") };
}

/**
 * The codes' pepper: a signing key where the client app signs in with them, and present wherever the site is on, since
 * every booking from it proves its number with one (docs/decisions/0285-every-site-booking-is-a-sign-in.md).
 */
function readPepper(read: Reader, environment: EnvironmentName | undefined, clientOn: boolean): string {
  if (clientOn) return read.key("OTP_PEPPER");
  if (environment !== undefined && ENABLED_SURFACES[environment].includes("public")) return read.text("OTP_PEPPER");
  return read.optionalText("OTP_PEPPER") ?? "";
}

/** The login codes: their pepper, their limits, locally a fixed code, and who sends them by SMS. */
export function readLogin(
  read: Reader,
  providers: ProvidersRead,
  { environment, clientOn }: { environment: EnvironmentName | undefined; clientOn: boolean },
): LoginSettings {
  const isLocal = environment === "local";
  const login: LoginSettings = {
    codePepper: readPepper(read, environment, clientOn),
    codeMobileDailyLimit: read.fixedLimit("OTP_MOBILE_DAILY_LIMIT", isLocal),
    codeIpHourlyLimit: read.fixedLimit("OTP_IP_HOURLY_LIMIT", isLocal),
    codeDailyCeiling: read.fixedLimit("OTP_DAILY_CEILING", isLocal),
    formCodeDailyCeiling: read.fixedLimit("FORM_CODE_DAILY_CEILING", isLocal),
    techCodeDailyCeiling: read.fixedLimit("OTP_TECH_DAILY_CEILING", isLocal),
    fixedCode: read.optionalText("OTP_FIXED_CODE"),
    testRecordCode: read.optionalText("STAGING_TEST_RECORD_CODE"),
    sms: readSms(read, providers),
  };
  if (login.fixedCode !== null && !isLocal) {
    read.problems.push("OTP_FIXED_CODE is set outside local: every login code would be known");
  } else if (login.fixedCode !== null && !/^\d{6}$/.test(login.fixedCode)) {
    read.problems.push("OTP_FIXED_CODE must be six digits");
  }
  if (login.testRecordCode !== null && environment !== "staging") {
    read.problems.push("STAGING_TEST_RECORD_CODE is set outside staging: test records' codes would be known");
  } else if (login.testRecordCode !== null && !/^\d{6}$/.test(login.testRecordCode)) {
    read.problems.push("STAGING_TEST_RECORD_CODE must be six digits");
  }
  return login;
}

/** The try-on's limits, ceilings, retention and keys. */
export function readTryon(read: Reader, providers: ProvidersRead, isLocal: boolean): TryonSettings {
  const tryon: TryonSettings = {
    uploadIpHourlyLimit: read.fixedLimit("TRYON_UPLOAD_IP_HOURLY_LIMIT", isLocal),
    generateIpHourlyLimit: read.fixedLimit("TRYON_GENERATE_IP_HOURLY_LIMIT", isLocal),
    claimMobileDailyLimit: read.fixedLimit("TRYON_CLAIM_MOBILE_DAILY_LIMIT", isLocal),
    resultMessageMobileDailyLimit: read.fixedLimit("RESULT_MESSAGE_MOBILE_DAILY_LIMIT", isLocal),
    renderDailyCeiling: read.count("RENDER_DAILY_CEILING"),
    uploadDailyCeiling: read.count("UPLOAD_DAILY_CEILING"),
    resultReadDailyCeiling: read.count("RESULT_READ_DAILY_CEILING"),
    resultRetentionDays: read.count("RESULT_RETENTION_DAYS"),
    linkSigningKey: {
      current: read.key("RESULT_SIGNING_KEY"),
      previous: read.optionalText("RESULT_SIGNING_KEY_PREVIOUS"),
    },
    youcamApiKey: providers.IMAGE_PROVIDER === "youcam" ? read.text("YOUCAM_API_KEY") : null,
    refsUrl: read.text("TRYON_REFS_URL"),
  };
  // Which version is the image provider's own; test/node/site/tryon-references.test.ts holds the deployed URL to it.
  if (!/\/refs\/v\d+$/.test(tryon.refsUrl)) {
    read.problems.push("TRYON_REFS_URL must end in the references' version, as /refs/v1");
  }
  if (!isLocal && !tryon.refsUrl.startsWith("https://")) {
    read.problems.push("TRYON_REFS_URL must be https: YouCam fetches each reference from it");
  }
  if (tryon.resultRetentionDays < 1 || tryon.resultRetentionDays > MAX_RESULT_RETENTION_DAYS) {
    read.problems.push(
      `RESULT_RETENTION_DAYS must be 1 to ${String(MAX_RESULT_RETENTION_DAYS)}: the photo notice promises the look is deleted within fourteen days`,
    );
  }
  return tryon;
}

/** Evolution's bridge, when MESSAGING_PROVIDER is evolution. */
function readEvolution(read: Reader, providers: ProvidersRead): EvolutionSettings | null {
  if (providers.MESSAGING_PROVIDER !== "evolution") return null;
  const evolution: EvolutionSettings = {
    baseUrl: read.text("EVOLUTION_API_URL").replace(/\/+$/, ""),
    apiKey: read.text("EVOLUTION_API_KEY"),
    instance: read.text("EVOLUTION_INSTANCE_NAME"),
    webhookToken: read.optionalText("EVOLUTION_WEBHOOK_TOKEN"),
  };
  if (evolution.webhookToken !== null && evolution.webhookToken.length < 32) {
    read.problems.push("EVOLUTION_WEBHOOK_TOKEN must be at least 32 characters");
  }
  if (evolution.baseUrl !== "" && !evolution.baseUrl.startsWith("https://")) {
    read.problems.push("EVOLUTION_API_URL must be an https:// URL");
  }
  return evolution;
}

/** MSG91's SMS, when SMS_PROVIDER is msg91: the same key as its WhatsApp, and the template DLT approved. */
function readSms(read: Reader, providers: ProvidersRead): Msg91SmsSettings | null {
  if (providers.SMS_PROVIDER !== "msg91") return null;
  return { authKey: read.text("MSG91_AUTH_KEY"), templateId: read.text("MSG91_SMS_TEMPLATE_ID") };
}

/**
 * The test phones production hands to staging, with staging's webhook token; null, so their messages stay here, while
 * either is missing. Nothing wrong with them is a problem, which would stop production: they are set one at a time.
 */
function readStagingPhones(read: Reader, environment: EnvironmentName | undefined) {
  if (environment !== "production") return null;
  const entries = (read.optionalText("WHATSAPP_STAGING_NUMBERS") ?? "").split(",");
  const numbers = entries.map((entry) => toE164(entry.trim())).filter((number) => number !== null);
  const token = read.optionalText("WHATSAPP_STAGING_TOKEN");
  return numbers.length === 0 || token === null ? null : { numbers, token };
}

/**
 * The forms inside WhatsApp; null, so the site's and the app's pages open instead, while either secret is missing. Nothing wrong
 * with them is a problem, which would stop production: a key that cannot be read fails the form alone.
 */
function readWhatsappForms(read: Reader, environment: EnvironmentName | undefined): WhatsappFormSettings | null {
  const privateKey = read.optionalText("WHATSAPP_FORM_PRIVATE_KEY");
  const appSecret = read.optionalText("META_APP_SECRET");
  if (privateKey === null || appSecret === null || environment === undefined) return null;
  return {
    privateKey,
    appSecret,
    booking: BOOKING_FORMS[environment],
    look: LOOK_FORMS[environment],
    questions: QUESTIONS_FORMS[environment],
  };
}

/** MSG91's WhatsApp Business Platform, when MESSAGING_PROVIDER is msg91. */
function readMsg91(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
): Msg91Settings | null {
  if (providers.MESSAGING_PROVIDER !== "msg91") return null;
  const msg91: Msg91Settings = {
    authKey: read.text("MSG91_AUTH_KEY"),
    integratedNumber: read.text("MSG91_INTEGRATED_NUMBER").replace(/\D/g, ""),
    webhookToken: read.optionalText("MSG91_WEBHOOK_TOKEN"),
    staging: readStagingPhones(read, environment),
    forms: readWhatsappForms(read, environment),
    submitsWords: read.optionalFlag("MESSAGE_WORDS_SUBMITTED"),
  };
  if (msg91.webhookToken !== null && msg91.webhookToken.length < 32) {
    read.problems.push("MSG91_WEBHOOK_TOKEN must be at least 32 characters");
  }
  // Staging may share production's number, so its made-up words would sit among the real templates there.
  const isAllowed = read.optionalFlag("MESSAGE_WORDS_STAGING_ALLOWED");
  if (environment === "staging" && msg91.submitsWords && !isAllowed) {
    read.problems.push('MESSAGE_WORDS_SUBMITTED is "true" on staging: its words would go to WhatsApp for approval');
  }
  if (msg91.integratedNumber !== "" && !/^\d{11,15}$/.test(msg91.integratedNumber)) {
    read.problems.push("MSG91_INTEGRATED_NUMBER must be the sending number with its country code, as 919810000000");
  }
  return msg91;
}

/** WhatsApp: whether it is on, the allowlist, and who sends it. */
export function readMessaging(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
): MessagingSettings {
  const everyone = (read.optionalText("MESSAGING_ALLOWLIST") ?? "").trim() === "*";
  const messaging: MessagingSettings = {
    enabled: read.flag("MESSAGING_ENABLED"),
    allowlist: everyone ? [] : read.mobiles("MESSAGING_ALLOWLIST"),
    everyone,
    evolution: readEvolution(read, providers),
    msg91: readMsg91(read, providers, environment),
  };
  if (environment === "staging" && messaging.enabled && messaging.allowlist.length === 0 && !everyone) {
    read.problems.push('MESSAGING_ALLOWLIST must name the test handsets, or be "*", while messaging is on in staging');
  }
  if (environment === "production" && everyone) read.problems.push('MESSAGING_ALLOWLIST is never "*" in production');
  return messaging;
}

/** Who the push services may contact about our pushes (RFC 8292): the site, which names us. */
const VAPID_SUBJECT = "https://maneman.in";

/**
 * The key pair the technicians' pushes are signed with, set together; none where pushes are not sent yet, as locally,
 * where each push is logged instead (src/providers/web-push.ts).
 */
export function readPush(read: Reader): VapidKeys | null {
  const publicKey = read.optionalText("VAPID_PUBLIC_KEY");
  const privateKey = read.optionalText("VAPID_PRIVATE_KEY");
  if (publicKey === null && privateKey === null) return null;
  if (publicKey === null || privateKey === null) {
    read.problems.push("VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set together");
    return null;
  }
  if (fromBase64Url(publicKey)?.length !== 65) {
    read.problems.push("VAPID_PUBLIC_KEY must be a P-256 public key, 65 bytes in base64url");
  }
  if (fromBase64Url(privateKey)?.length !== 32) {
    read.problems.push("VAPID_PRIVATE_KEY must be a P-256 private key, 32 bytes in base64url");
  }
  return { publicKey, privateKey, subject: VAPID_SUBJECT };
}
