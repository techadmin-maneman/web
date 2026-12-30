import { describe, expect, it } from "vitest";
import { LOOK_FORMS } from "../../../src/config/look-form.ts";
import { QUESTIONS_FORMS } from "../../../src/config/questions-form.ts";
import { BOOKING_FORMS } from "../../../src/config/whatsapp-forms.ts";
import { validateStaticConfig } from "../../../src/guard.ts";
import { STUBS, SETTINGS, ZOHO_BOOKS, production, stagingBase, problemsOf } from "./guard-fixtures.ts";

/** `env` without the named vars and secrets. */
function without(env: Record<string, unknown>, names: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !names.includes(name)));
}

describe("validateStaticConfig: Cloudflare Access", () => {
  it("reads the team domain, and needs the ops audience where the ops surface is on", () => {
    expect(validateStaticConfig(production).settings.access).toEqual({
      teamDomain: "summer-math-0275.cloudflareaccess.com",
      opsAudience: "ops-audience-tag",
    });
    const { ACCESS_OPS_AUD: _omitted, ...withoutAudience } = production;
    expect(problemsOf(withoutAudience)).toEqual(["ACCESS_OPS_AUD is not set"]);
  });

  it("refuses the stub in staging as well as production, since staff identity is always verified there", () => {
    expect(problemsOf({ ...stagingBase, ACCESS_PROVIDER: "stub" })).toEqual([
      "ACCESS_PROVIDER is a stub in staging: staff identity is verified everywhere but locally",
    ]);
    expect(problemsOf({ ...production, ACCESS_PROVIDER: "stub" })).toEqual(["ACCESS_PROVIDER is a stub in production"]);
  });

  it("signs staff in through the one Access team, in code, not a var", () => {
    expect(validateStaticConfig(production).settings.access?.teamDomain).toBe("summer-math-0275.cloudflareaccess.com");
  });

  it("needs the ops audience wherever the ops surface is switched on, which includes staging", () => {
    const { ACCESS_OPS_AUD: _omitted, ...withoutAudience } = SETTINGS;
    const local = { ENVIRONMENT: "local", ...STUBS, ...withoutAudience, ACCESS_PROVIDER: "cloudflare" };
    expect(problemsOf(local)).toEqual(["ACCESS_OPS_AUD is not set"]);
    const { ACCESS_OPS_AUD: _alsoOmitted, ...productionWithoutAudience } = production;
    expect(problemsOf({ ...productionWithoutAudience, ENVIRONMENT: "staging" })).toContain("ACCESS_OPS_AUD is not set");
    expect(validateStaticConfig({ ...local, ACCESS_OPS_AUD: "aud-tag" }).settings.access?.opsAudience).toBe("aud-tag");
  });
});

describe("validateStaticConfig: Zoho Books", () => {
  it("reads Books' own client, its hosts, its organisation and the refund account in staging", () => {
    expect(validateStaticConfig(stagingBase).settings.zohoBooks).toEqual({
      clientId: "1000.BOOKSCLIENT",
      clientSecret: "books-secret",
      refreshToken: "1000.books-refresh",
      accountsHost: "accounts.zoho.in",
      apiHost: "www.zohoapis.in",
      orgId: "60088931635",
      expense: null,
      refundAccountId: null,
      bankAccountId: null,
      gatewayFeesAccountId: null,
      gateway: null,
      gst: { gstin: null, stateCode: null },
      itemPush: false,
      billAccounts: null,
    });
    const withAccount = validateStaticConfig({ ...stagingBase, BOOKS_REFUND_ACCOUNT_ID: "bank-7" });
    expect(withAccount.settings.zohoBooks?.refundAccountId).toBe("bank-7");
    const settling = validateStaticConfig({
      ...stagingBase,
      BOOKS_BANK_ACCOUNT_ID: "bank-kotak",
      BOOKS_GATEWAY_FEES_ACCOUNT_ID: "acct-fees",
      BOOKS_GATEWAY_GSTIN: "29AAGCR4375J1ZU",
      BOOKS_GATEWAY_GST_STATE: "KA",
    });
    expect(settling.settings.zohoBooks).toMatchObject({
      bankAccountId: "bank-kotak",
      gatewayFeesAccountId: "acct-fees",
      gateway: { gstin: "29AAGCR4375J1ZU", stateCode: "KA" },
    });
  });

  it("reads Zoho Expense's organisation and paying account together, and refuses one without the other", () => {
    const expense = { ZOHO_EXPENSE_ORG_ID: "60012345678", ZOHO_EXPENSE_ACCOUNT_ID: "4242595000001689024" };
    expect(validateStaticConfig({ ...stagingBase, ...expense }).settings.zohoBooks?.expense).toEqual({
      orgId: "60012345678",
      accountId: "4242595000001689024",
    });
    expect(problemsOf({ ...stagingBase, ZOHO_EXPENSE_ORG_ID: "60012345678" })).toEqual([
      "ZOHO_EXPENSE_ORG_ID and ZOHO_EXPENSE_ACCOUNT_ID are set together, or neither",
    ]);
  });

  it("refuses Razorpay's GST registration malformed, or half of it", () => {
    expect(
      problemsOf({ ...stagingBase, BOOKS_GATEWAY_GSTIN: "29AAGCR4375J", BOOKS_GATEWAY_GST_STATE: "Karnataka" }),
    ).toEqual([
      "BOOKS_GATEWAY_GSTIN is not a GSTIN: 15 characters, such as 29AAGCR4375J1ZU",
      "BOOKS_GATEWAY_GST_STATE must be the two-letter GST code of Razorpay's state, such as KA",
    ]);
    expect(problemsOf({ ...stagingBase, BOOKS_GATEWAY_GSTIN: "29AAGCR4375J1ZU" })).toEqual([
      "BOOKS_GATEWAY_GSTIN and BOOKS_GATEWAY_GST_STATE are set together: Books needs both",
    ]);
  });

  it("reads the accounts a bill posts to only when all three are set", () => {
    const one = { ...stagingBase, BOOKS_BILL_HAIR_SYSTEMS_ACCOUNT: "acct-1" };
    expect(validateStaticConfig(one).settings.zohoBooks?.billAccounts).toBeNull();
    const two = { ...one, BOOKS_BILL_CONSUMABLES_ACCOUNT: "acct-2" };
    expect(validateStaticConfig(two).settings.zohoBooks?.billAccounts).toBeNull();
    const all = { ...two, BOOKS_BILL_TOOLS_ACCOUNT: "acct-3" };
    expect(validateStaticConfig(all).settings.zohoBooks?.billAccounts).toEqual({
      hairSystems: "acct-1",
      consumables: "acct-2",
      tools: "acct-3",
    });
  });

  it("reads the GST registration Books' invoices and items carry, once the CA has given it", () => {
    const registered = { BOOKS_GSTIN: "06AAACM1234A1Z5", BOOKS_GST_STATE: "HR" };
    expect(validateStaticConfig({ ...stagingBase, ...registered }).settings.zohoBooks?.gst).toEqual({
      gstin: "06AAACM1234A1Z5",
      stateCode: "HR",
    });
  });

  it("refuses a GST registration that is malformed, or a GSTIN without the state it is registered in", () => {
    const malformed = { BOOKS_GSTIN: "06AAACM1234A1", BOOKS_GST_STATE: "Haryana" };
    expect(problemsOf({ ...stagingBase, ...malformed })).toEqual([
      "BOOKS_GSTIN is not a GSTIN: 15 characters, such as 06AAACM1234A1Z5",
      "BOOKS_GST_STATE must be the two-letter GST code of the state registered in, such as HR",
    ]);
    expect(problemsOf({ ...stagingBase, BOOKS_GSTIN: "06AAACM1234A1Z5" })).toEqual([
      "BOOKS_GST_STATE must be set with BOOKS_GSTIN: it is the place of supply of a client whose city is not known",
    ]);
  });

  it("requires every Books setting while Books is Zoho", () => {
    const booksSettings = Object.keys(ZOHO_BOOKS).filter((name) => name !== "BOOKS_PROVIDER");
    expect(problemsOf(without(stagingBase, booksSettings))).toEqual([
      "ZOHO_BOOKS_CLIENT_ID is not set",
      "ZOHO_BOOKS_CLIENT_SECRET is not set",
      "ZOHO_BOOKS_REFRESH_TOKEN is not set",
      "ZOHO_BOOKS_ACCOUNTS_HOST is not set",
      "ZOHO_BOOKS_API_HOST is not set",
      "ZOHO_BOOKS_ORG_ID is not set",
      "BOOKS_ITEM_PUSH is not set",
      'BOOKS_ITEM_PUSH must be "true" or "false"',
    ]);
  });

  it("reads Books' client in production too", () => {
    const config = validateStaticConfig({ ...production, ...ZOHO_BOOKS });
    expect(config.settings.zohoBooks?.clientId).toBe("1000.BOOKSCLIENT");
  });

  it("needs nothing from Zoho for the stubs", () => {
    const local = validateStaticConfig({ ENVIRONMENT: "local", ...STUBS, ...SETTINGS });
    expect(local.settings.zohoBooks).toBeNull();
  });

  it("refuses Books off where the client surface is on", () => {
    expect(problemsOf({ ...stagingBase, BOOKS_PROVIDER: "none" })).toEqual([
      'BOOKS_PROVIDER is "none" while the client surface is on: invoices and receipts come from Zoho Books',
    ]);
    expect(problemsOf({ ...production, BOOKS_PROVIDER: "none" })).toEqual([
      'BOOKS_PROVIDER is "none" while the client surface is on: invoices and receipts come from Zoho Books',
    ]);
    expect(problemsOf(production)).toEqual([]);
  });

  it("refuses a Zoho host given as a URL", () => {
    expect(problemsOf({ ...stagingBase, ZOHO_BOOKS_ACCOUNTS_HOST: "https://accounts.zoho.in" })).toEqual([
      "ZOHO_BOOKS_ACCOUNTS_HOST must be a Zoho hostname, without https://",
    ]);
  });
});

describe("validateStaticConfig: Razorpay", () => {
  const RAZORPAY = { PAYMENTS_PROVIDER: "razorpay", RAZORPAY_KEY_SECRET: "key-secret" };

  it("reads the key, its secret and an optional webhook secret", () => {
    const staging = validateStaticConfig({ ...stagingBase, ...RAZORPAY, RAZORPAY_KEY_ID: "rzp_test_abc" });
    expect(staging.settings.razorpay).toEqual({ keyId: "rzp_test_abc", keySecret: "key-secret", webhookSecret: null });
  });

  it("refuses a live key outside production, where it would take real money", () => {
    expect(problemsOf({ ...stagingBase, ...RAZORPAY, RAZORPAY_KEY_ID: "rzp_live_abc" })).toEqual([
      "RAZORPAY_KEY_ID is a live key outside production: it would take real money",
    ]);
  });

  it("refuses a test key in production", () => {
    expect(problemsOf({ ...production, ...RAZORPAY, RAZORPAY_KEY_ID: "rzp_test_abc" })).toEqual([
      "RAZORPAY_KEY_ID is not a live key in production",
    ]);
  });

  // Production ran with payments off and clients sent to ops, though every payment goes through Razorpay (ADR 0257).
  it("refuses production without Razorpay, or with self-serve booking off but in an outage", () => {
    expect(problemsOf(production)).toEqual([]);
    expect(problemsOf({ ...production, PAYMENTS_PROVIDER: "none", SELF_SERVE_BOOKING: "false" })).toEqual([
      "PAYMENTS_PROVIDER is not razorpay in production: every payment goes through Razorpay",
      "SELF_SERVE_BOOKING is off in production without OUTAGE_REQUESTS_ONLY: clients cannot book",
    ]);
    const requests = { ...production, SELF_SERVE_BOOKING: "false" };
    expect(problemsOf(requests)).toEqual([
      "SELF_SERVE_BOOKING is off in production without OUTAGE_REQUESTS_ONLY: clients cannot book",
    ]);
    expect(problemsOf({ ...requests, OUTAGE_REQUESTS_ONLY: "true" })).toEqual([]);
    expect(problemsOf({ ...stagingBase, SELF_SERVE_BOOKING: "false" })).toEqual([]);
  });

  // Self-serve booking started without the webhook secret, and a short one was taken.
  it("requires a webhook secret of at least 32 characters for self-serve booking", () => {
    const selfServe = { ...stagingBase, ...RAZORPAY, RAZORPAY_KEY_ID: "rzp_test_abc", SELF_SERVE_BOOKING: "true" };
    expect(problemsOf(selfServe)).toEqual([
      "RAZORPAY_WEBHOOK_SECRET is not set: self-serve booking would never hear that a client paid",
    ]);
    expect(problemsOf({ ...selfServe, RAZORPAY_WEBHOOK_SECRET: "too-short" })).toEqual([
      "RAZORPAY_WEBHOOK_SECRET must be at least 32 characters",
    ]);
    expect(problemsOf({ ...selfServe, RAZORPAY_WEBHOOK_SECRET: "a-webhook-secret-of-at-least-32-chars" })).toEqual([]);
  });

  it("refuses a short webhook secret without self-serve booking too", () => {
    const staging = { ...stagingBase, ...RAZORPAY, RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_WEBHOOK_SECRET: "short" };
    expect(problemsOf(staging)).toEqual(["RAZORPAY_WEBHOOK_SECRET must be at least 32 characters"]);
  });

  // Locally the webhook answered 404, so nothing past a booking's payment could be run there.
  it("reads the webhook secret for the local stub too, whose payments arrive by the same signed webhook", () => {
    const local = { ENVIRONMENT: "local", ...STUBS, ...SETTINGS, RAZORPAY_WEBHOOK_SECRET: "a-local-placeholder" };
    expect(validateStaticConfig(local).settings.razorpay).toEqual({
      keyId: "",
      keySecret: "",
      webhookSecret: "a-local-placeholder",
    });
    expect(validateStaticConfig({ ENVIRONMENT: "local", ...STUBS, ...SETTINGS }).settings.razorpay?.webhookSecret).toBe(
      null,
    );
  });
});

describe("validateStaticConfig: Frappe HR", () => {
  // Made up, and built here so no secret-shaped literal sits in the file.
  const webhookSecret = "w".repeat(40);
  const FRAPPE = {
    HR_PROVIDER: "frappe",
    FRAPPE_URL: "https://hr.example.frappe.cloud",
    FRAPPE_API_KEY: "k".repeat(15),
    FRAPPE_API_SECRET: "s".repeat(15),
    FRAPPE_WEBHOOK_SECRET: webhookSecret,
  };

  it("reads the site, the integration user's key and the webhook secret, test employees only on staging", () => {
    const staging = validateStaticConfig({ ...stagingBase, ...FRAPPE, FRAPPE_TEST_EMPLOYEES_ONLY: "true" });
    expect(staging.settings.frappe).toEqual({
      url: "https://hr.example.frappe.cloud",
      apiKey: "k".repeat(15),
      apiSecret: "s".repeat(15),
      webhookSecret,
      testOnly: true,
    });
  });

  it("needs the site and the key wherever Frappe is the provider", () => {
    const { FRAPPE_URL: _url, FRAPPE_API_SECRET: _key, ...partial } = FRAPPE;
    expect(problemsOf({ ...stagingBase, ...partial, FRAPPE_TEST_EMPLOYEES_ONLY: "true" })).toEqual([
      "FRAPPE_URL is not set",
      "FRAPPE_API_SECRET is not set",
    ]);
  });

  it("refuses staging without the test-only guard, since it shares the company's real HR site", () => {
    expect(problemsOf({ ...stagingBase, ...FRAPPE })).toEqual([
      "FRAPPE_TEST_EMPLOYEES_ONLY must be true in staging: it shares the company's real HR site",
    ]);
  });

  it("refuses the test-only guard in production, where it would pass over every real employee", () => {
    expect(problemsOf({ ...production, ...FRAPPE, FRAPPE_TEST_EMPLOYEES_ONLY: "true" })).toEqual([
      "FRAPPE_TEST_EMPLOYEES_ONLY is set in production: the console would pass over every real employee",
    ]);
    expect(validateStaticConfig({ ...production, ...FRAPPE }).settings.frappe?.testOnly).toBe(false);
  });

  it("refuses a site that is not https, and a short webhook secret", () => {
    const staging = { ...stagingBase, ...FRAPPE, FRAPPE_TEST_EMPLOYEES_ONLY: "true" };
    expect(problemsOf({ ...staging, FRAPPE_URL: "http://hr.example.frappe.cloud" })).toEqual([
      "FRAPPE_URL must be an https:// URL",
    ]);
    expect(problemsOf({ ...staging, FRAPPE_WEBHOOK_SECRET: "w".repeat(8) })).toEqual([
      "FRAPPE_WEBHOOK_SECRET must be at least 32 characters",
    ]);
  });

  it("holds no Frappe settings where HR is off or a stand-in", () => {
    expect(validateStaticConfig(production).settings.frappe).toBeNull();
    expect(validateStaticConfig({ ENVIRONMENT: "local", ...STUBS, ...SETTINGS }).settings.frappe).toBeNull();
  });
});

describe("validateStaticConfig: the calls of a flow", () => {
  // Made up, and built here so no secret-shaped literal sits in the file.
  const CALLING = {
    CALLING_PROVIDER: "bolna",
    CALLING_API_KEY: "k".repeat(15),
    CALL_AGENTS_PROVIDER: "bolna",
    CALLING_WEBHOOK_TOKEN: "w".repeat(40),
    CALLING_ALLOWLIST: "98100 00001",
  };

  it("reads who may be called on staging, and calls from the provider's own number without one of ours", () => {
    expect(validateStaticConfig({ ...stagingBase, ...CALLING }).settings.calling).toEqual({
      apiKey: "k".repeat(15),
      fromNumber: null,
      webhookToken: "w".repeat(40),
      allowlist: ["+919810000001"],
    });
  });

  it("refuses staging without the staff numbers it may call, and a list of everyone", () => {
    const unnamed = "CALLING_ALLOWLIST must name the staff numbers that staging may call";
    expect(problemsOf({ ...stagingBase, ...CALLING, CALLING_ALLOWLIST: "" })).toEqual([unnamed]);
    expect(problemsOf({ ...stagingBase, ...CALLING, CALLING_ALLOWLIST: "*" })).toEqual([
      "CALLING_ALLOWLIST has an entry that is not an Indian mobile number",
      unnamed,
    ]);
  });

  it("needs the key and the agent, and a webhook secret long enough", () => {
    const { CALLING_API_KEY: _key, ...partial } = CALLING;
    expect(problemsOf({ ...production, ...partial, CALLING_WEBHOOK_TOKEN: "short" })).toEqual([
      "CALLING_API_KEY is not set",
      "CALLING_WEBHOOK_TOKEN must be at least 32 characters",
    ]);
  });

  it("needs the token our agents ask us with, whether or not anybody is called", () => {
    const unset = "CALLING_WEBHOOK_TOKEN is not set: our agents ask us with it during a call";
    for (const places of ["bolna", "none"])
      expect(problemsOf({ ...stagingBase, ...CALLING, CALLING_PROVIDER: places, CALLING_WEBHOOK_TOKEN: "" })).toEqual([
        unset,
      ]);
  });

  it("reads the test call's token on staging alone, whoever places calls there, and one long enough", () => {
    const CALL_TEST_TOKEN = "t".repeat(32);
    expect(validateStaticConfig({ ...stagingBase, CALL_TEST_TOKEN }).settings).toMatchObject({
      calling: null,
      callTestToken: CALL_TEST_TOKEN,
    });
    expect(validateStaticConfig(stagingBase).settings.callTestToken).toBeNull();
    expect(validateStaticConfig({ ...production, CALL_TEST_TOKEN }).settings.callTestToken).toBeNull();
    expect(problemsOf({ ...stagingBase, CALL_TEST_TOKEN: "short" })).toEqual([
      "CALL_TEST_TOKEN must be at least 32 characters",
    ]);
  });

  it("holds nothing where nobody is called", () => {
    expect(validateStaticConfig(production).settings.calling).toBeNull();
    expect(validateStaticConfig({ ENVIRONMENT: "local", ...STUBS, ...SETTINGS }).settings.calling).toBeNull();
  });
});

describe("validateStaticConfig: the local dev routes", () => {
  it("are switched on locally by DEV_ROUTES=on, and off without it", () => {
    const local = { ENVIRONMENT: "local", ...STUBS, ...SETTINGS };
    expect(validateStaticConfig({ ...local, DEV_ROUTES: "on" }).settings.devRoutes).toBe(true);
    expect(validateStaticConfig(local).settings.devRoutes).toBe(false);
  });

  it("stop staging and production from starting, where they would close jobs no technician worked", () => {
    for (const environment of [stagingBase, production]) {
      expect(problemsOf({ ...environment, DEV_ROUTES: "on" })).toContain(
        "DEV_ROUTES is set outside local: its routes would close jobs no technician worked",
      );
    }
  });
});

describe("the address search", () => {
  it("needs the Google key only for the real provider", () => {
    expect(problemsOf({ ...stagingBase, GEOCODE_PROVIDER: "google" })).toEqual(["GOOGLE_MAPS_API_KEY is not set"]);
    expect(validateStaticConfig(stagingBase).settings.geocode.apiKey).toBeNull();
  });

  it("reads the ceiling everywhere, so the stub is capped too", () => {
    expect(validateStaticConfig(stagingBase).settings.geocode.dailyCeiling).toBe(200);
  });

  it("takes the ceiling from the fixed limits, which only a local run may raise", () => {
    expect(problemsOf({ ...stagingBase, GEOCODE_DAILY_CEILING: "1000" })).toEqual([
      "GEOCODE_DAILY_CEILING is fixed in src/config/limits.ts: only a local run may set it",
    ]);
  });
});

describe("validateStaticConfig: login codes by SMS", () => {
  it("reads MSG91's key and the login code's template while MSG91 sends SMS, and nothing while SMS is off", () => {
    const sms = { SMS_PROVIDER: "msg91", MSG91_AUTH_KEY: "msg91-key", MSG91_SMS_TEMPLATE_ID: "tmpl-login" };
    expect(validateStaticConfig({ ...production, ...sms }).settings.login.sms).toEqual({
      authKey: "msg91-key",
      templateId: "tmpl-login",
    });
    expect(validateStaticConfig(production).settings.login.sms).toBeNull();
  });

  it("requires both while MSG91 sends SMS", () => {
    expect(problemsOf({ ...production, SMS_PROVIDER: "msg91" })).toEqual([
      "MSG91_AUTH_KEY is not set",
      "MSG91_SMS_TEMPLATE_ID is not set",
    ]);
  });
});

describe("validateStaticConfig: MSG91", () => {
  const msg91 = {
    MESSAGING_PROVIDER: "msg91",
    MSG91_AUTH_KEY: "msg91-key",
    MSG91_INTEGRATED_NUMBER: "+91 98000 00000",
  };

  it("reads the key and the sending number, digits only, and leaves Evolution unread", () => {
    const config = validateStaticConfig({ ...production, ...msg91 });
    expect(config.settings.messaging.msg91).toEqual({
      authKey: "msg91-key",
      integratedNumber: "919800000000",
      webhookToken: null,
      staging: null,
      forms: null,
      submitsWords: false,
    });
    expect(config.settings.messaging.evolution).toBeNull();
  });

  it("reads the test phones production hands to staging, and starts without them until both secrets are set", () => {
    const phones = { WHATSAPP_STAGING_NUMBERS: "98100 00001, +919810000002", WHATSAPP_STAGING_TOKEN: "token" };
    const read = (env: object) =>
      validateStaticConfig({ ...production, ...msg91, ...env }).settings.messaging.msg91?.staging;
    expect(read(phones)).toEqual({ numbers: ["+919810000001", "+919810000002"], token: "token" });
    expect(read({ ...phones, WHATSAPP_STAGING_NUMBERS: "not a number, 9810000001" })?.numbers).toEqual([
      "+919810000001",
    ]);
    for (const name of ["WHATSAPP_STAGING_NUMBERS", "WHATSAPP_STAGING_TOKEN"])
      expect(read(without(phones, [name]))).toBeNull();
  });

  it("reads what the forms inside WhatsApp need, and starts without them until both secrets are set", () => {
    const secrets = { WHATSAPP_FORM_PRIVATE_KEY: "our half of the lock", META_APP_SECRET: "the app's secret" };
    const read = (env: object) => validateStaticConfig({ ...production, ...msg91, ...env }).settings.messaging.msg91;
    expect(read(secrets)?.forms).toEqual({
      privateKey: "our half of the lock",
      appSecret: "the app's secret",
      booking: BOOKING_FORMS.production,
      look: LOOK_FORMS.production,
      questions: QUESTIONS_FORMS.production,
    });
    for (const name of ["WHATSAPP_FORM_PRIVATE_KEY", "META_APP_SECRET"])
      expect(read(without(secrets, [name]))?.forms).toBeNull();
  });

  it("sends ops' new words to WhatsApp only where the environment says so", () => {
    const read = (env: object) =>
      validateStaticConfig({ ...production, ...msg91, ...env }).settings.messaging.msg91?.submitsWords;
    expect(read({ MESSAGE_WORDS_SUBMITTED: "true" })).toBe(true);
    expect(read({ MESSAGE_WORDS_SUBMITTED: "false" })).toBe(false);
  });

  it("sends none from staging, which may share production's number, unless staging's own allowance says so too", () => {
    const refusal = 'MESSAGE_WORDS_SUBMITTED is "true" on staging: its words would go to WhatsApp for approval';
    const read = (env: object) => problemsOf({ ...production, ...msg91, ENVIRONMENT: "staging", ...env });
    expect(read({ MESSAGE_WORDS_SUBMITTED: "true" })).toContain(refusal);
    expect(read({ MESSAGE_WORDS_SUBMITTED: "true", MESSAGE_WORDS_STAGING_ALLOWED: "false" })).toContain(refusal);
    expect(read({ MESSAGE_WORDS_SUBMITTED: "true", MESSAGE_WORDS_STAGING_ALLOWED: "true" })).not.toContain(refusal);
    expect(read({ MESSAGE_WORDS_SUBMITTED: "false" })).not.toContain(refusal);
  });
  it("requires both while MSG91 sends, and the number with its country code", () => {
    expect(problemsOf(without({ ...production, ...msg91 }, ["MSG91_AUTH_KEY", "MSG91_INTEGRATED_NUMBER"]))).toEqual([
      "MSG91_AUTH_KEY is not set",
      "MSG91_INTEGRATED_NUMBER is not set",
    ]);
    expect(problemsOf({ ...production, ...msg91, MSG91_INTEGRATED_NUMBER: "98000 00000" })).toEqual([
      "MSG91_INTEGRATED_NUMBER must be the sending number with its country code, as 919810000000",
    ]);
  });
});
