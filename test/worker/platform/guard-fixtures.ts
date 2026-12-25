// What the startup guard's tests share (guard*.test.ts): the real and stubbed providers, the settings each vendor
// needs, production's and staging's vars, and the problems a config is refused for.

import { ConfigError, validateStaticConfig } from "../../../src/guard.ts";

export const REAL = {
  IMAGE_PROVIDER: "youcam",
  CRM_PROVIDER: "zoho",
  MESSAGING_PROVIDER: "evolution",
  CALLING_PROVIDER: "none",
  CALL_AGENTS_PROVIDER: "none",
  ACCESS_PROVIDER: "cloudflare",
  SMS_PROVIDER: "none",
  BOOKS_PROVIDER: "none",
  PAYMENTS_PROVIDER: "none",
  GEOCODE_PROVIDER: "none",
  ROUTES_PROVIDER: "none",
  ANALYTICS_PROVIDER: "none",
  META_CAPI_PROVIDER: "none",
  GA4_MP_PROVIDER: "none",
  GOOGLE_ADS_PROVIDER: "none",
  AD_SPEND_PROVIDER: "none",
  HR_PROVIDER: "none",
  POSTHOG_PROVIDER: "none",
};

export const STUBS = {
  IMAGE_PROVIDER: "stub",
  CRM_PROVIDER: "stub",
  MESSAGING_PROVIDER: "stub",
  CALLING_PROVIDER: "stub",
  CALL_AGENTS_PROVIDER: "none",
  ACCESS_PROVIDER: "stub",
  SMS_PROVIDER: "stub",
  BOOKS_PROVIDER: "stub",
  PAYMENTS_PROVIDER: "stub",
  GEOCODE_PROVIDER: "stub",
  ROUTES_PROVIDER: "stub",
  ANALYTICS_PROVIDER: "stub",
  META_CAPI_PROVIDER: "stub",
  GA4_MP_PROVIDER: "stub",
  GOOGLE_ADS_PROVIDER: "stub",
  AD_SPEND_PROVIDER: "none",
  HR_PROVIDER: "stub",
  POSTHOG_PROVIDER: "stub",
};

/** Vars and secrets every environment needs, with valid values. */
export const SETTINGS = {
  TURNSTILE_SECRET: "0x4AAAAAAAreal-looking-secret",
  TURNSTILE_ACCEPT_TEST_TOKEN: "false",
  SELF_SERVE_BOOKING: "false",
  CLIENT_SIGN_OFF: "false",
  PAY_BEFORE_FIT: "false",
  REFERRER_NAME_ON_INVITE: "true",
  IP_HASH_SALT: "a-salt-of-at-least-thirty-two-characters",
  RENDER_DAILY_CEILING: "20",
  UPLOAD_DAILY_CEILING: "40",
  RESULT_READ_DAILY_CEILING: "400",
  RESULT_RETENTION_DAYS: "14",
  TRYON_REFS_URL: "https://maneman.in/refs/v1",
  RESULT_SIGNING_KEY: "a-signing-key-of-at-least-thirty-two-characters",
  MESSAGING_ENABLED: "false",
  ACCESS_OPS_AUD: "ops-audience-tag",
  OTP_PEPPER: "a-login-code-pepper-of-at-least-thirty-two-chars",
};

export const IMAGE = { YOUCAM_API_KEY: "youcam-key" };

export const EVOLUTION = {
  EVOLUTION_API_URL: "https://bridge.example/",
  EVOLUTION_API_KEY: "evolution-key",
  EVOLUTION_INSTANCE_NAME: "maneman",
};

export const ALERTS = { ALERT_WEBHOOK_URL: "https://chat.example/hook" };

export const ZOHO = {
  ZOHO_CLIENT_ID: "1000.CLIENT",
  ZOHO_CLIENT_SECRET: "secret",
  ZOHO_REFRESH_TOKEN: "1000.refresh",
  ZOHO_ACCOUNTS_HOST: "accounts.zoho.in",
  ZOHO_API_HOST: "www.zohoapis.in",
  ZOHO_LAR_ID: "4876876000000123",
};

/** Books on Zoho, on a client of its own. */
export const ZOHO_BOOKS = {
  BOOKS_PROVIDER: "zoho",
  ZOHO_BOOKS_CLIENT_ID: "1000.BOOKSCLIENT",
  ZOHO_BOOKS_CLIENT_SECRET: "books-secret",
  ZOHO_BOOKS_REFRESH_TOKEN: "1000.books-refresh",
  ZOHO_BOOKS_ACCOUNTS_HOST: "accounts.zoho.in",
  ZOHO_BOOKS_API_HOST: "www.zohoapis.in",
  ZOHO_BOOKS_ORG_ID: "60088931635",
  BOOKS_ITEM_PUSH: "false",
};

const EVERYWHERE = { ...REAL, ...SETTINGS, ...ALERTS, ...ZOHO, ...IMAGE, ...EVOLUTION, ...ZOHO_BOOKS };

/** Stand-ins for Razorpay's two secrets: any text, the webhook's at least 32 characters. */
const KEY_PLACEHOLDER = "razorpay-key-placeholder";
const WEBHOOK_PLACEHOLDER = "a-razorpay-webhook-placeholder-of-32-or-more";

/** Production takes every payment through Razorpay's live account, and its clients book for themselves (ADR 0257). */
export const LIVE_PAYMENTS = {
  PAYMENTS_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_live_abc",
  RAZORPAY_KEY_SECRET: KEY_PLACEHOLDER,
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_PLACEHOLDER,
  SELF_SERVE_BOOKING: "true",
};

/** Every surface is on in production, the client's among them, so Books is connected there. */
export const production = { ENVIRONMENT: "production", ...EVERYWHERE, ...LIVE_PAYMENTS };

export const stagingBase = { ENVIRONMENT: "staging", ...EVERYWHERE };

export function problemsOf(env: Record<string, unknown>): readonly string[] {
  try {
    validateStaticConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  return [];
}
