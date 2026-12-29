import { env } from "cloudflare:workers";
import { expect, vi, type MockInstance } from "vitest";
import { EXPECTED_DATABASE_NAME, SURFACE_HOSTS } from "../../src/config/environments.ts";
import type { Settings } from "../../src/config/settings.ts";
import { POSTHOG_PROJECT_ID } from "../../src/config/usage.ts";
import type { Dependencies } from "../../src/dependencies.ts";
import { mobileHashOf } from "../../src/domain/clients/number-codes.ts";
import { createAlertOnce, createResolveAlert } from "../../src/domain/platform/alerts.ts";
import type { StaticConfig } from "../../src/guard.ts";
import { createLogger } from "../../src/log.ts";
import { CODE_TTL_MS } from "../../src/policy/one-time-code.ts";
import { createStubBooks } from "../../src/providers/books/stub.ts";
import { createAccessVerifier } from "../../src/providers/cloudflare-access.ts";
import type { CodeChannel } from "../../src/providers/codes.ts";
import type { CrmProvider } from "../../src/providers/crm/index.ts";
import { createStubCrm } from "../../src/providers/crm/stub.ts";
import { createGeocodeProvider } from "../../src/providers/geocode/index.ts";
import { createStubHr } from "../../src/providers/hr/stub.ts";
import { createImageProvider } from "../../src/providers/image/index.ts";
import { createStubMessaging } from "../../src/providers/messaging/stub.ts";
import { createStubPayments } from "../../src/providers/payments/stub.ts";
import { createStubRoutes } from "../../src/providers/routes/stub.ts";
import { recordingCards } from "./cards.ts";
import { NOW } from "./clock.ts";

// What a Worker test needs short of the app itself. A test that never calls the app imports from here and not from
// helpers.ts, which loads every route: a file spends most of its time loading modules, not running tests.

export const TURNSTILE_TEST_SECRET = "1x0000000000000000000000000000000AA";

export const LOCAL_SETTINGS: Settings = {
  leadMobileDailyLimit: 15,
  leadIpDailyLimit: 100,
  turnstileSecret: TURNSTILE_TEST_SECRET,
  acceptTurnstileTestToken: false,
  selfServeBooking: true,
  selfServeConsultations: true,
  clientSignOff: true,
  payBeforeFit: false,
  referrerNameOnInvite: true,
  ipHashSalt: "test-salt-that-is-long-enough-000000",
  alertWebhookUrl: null,
  urgentWebhookUrl: null,
  leadWebhookUrl: null,
  heartbeatUrl: null,
  backupPublicKey: null,
  sentryDsn: null,
  zohoCrm: null,
  zohoBooks: null,
  razorpay: null,
  frappe: null,
  calling: null,
  callTestToken: null,
  geocode: { apiKey: null, dailyCeiling: 200 },
  routes: { apiKey: null },
  analytics: { clientKeySecret: "a-local-analytics-key-of-thirty-two-chars" },
  usage: { token: null, projectId: POSTHOG_PROJECT_ID, apiKey: null },
  access: null,
  staffBootstrapAdmins: ["ops@localhost"],
  serviceTokenActsAs: null,
  login: {
    codePepper: "test-login-code-pepper-that-is-long-enough",
    codeMobileDailyLimit: 5,
    codeIpHourlyLimit: 10,
    codeDailyCeiling: 300,
    formCodeDailyCeiling: 1000,
    techCodeDailyCeiling: 100,
    fixedCode: null,
    testRecordCode: null,
    sms: null,
  },
  tryon: {
    uploadIpHourlyLimit: 5,
    generateIpHourlyLimit: 5,
    claimMobileDailyLimit: 3,
    resultMessageMobileDailyLimit: 3,
    renderDailyCeiling: 20,
    uploadDailyCeiling: 40,
    resultReadDailyCeiling: 400,
    resultRetentionDays: 30,
    linkSigningKey: { current: "test-link-signing-key-that-is-long-enough", previous: null },
    youcamApiKey: null,
    refsUrl: "https://maneman.in/refs/v1",
  },
  messaging: { enabled: true, allowlist: [], everyone: false, evolution: null, msg91: null },
  devRoutes: false,
  push: null,
  conversions: { testMode: true, meta: null, google: null, ga4: null, sendsFrom: null },
  adSpend: { google: null, meta: null, ga4: null },
  instagram: null,
};

export const LOCAL_CONFIG: StaticConfig = {
  environment: "local",
  providers: {
    IMAGE_PROVIDER: "stub",
    CRM_PROVIDER: "stub",
    MESSAGING_PROVIDER: "stub",
    CALLING_PROVIDER: "none",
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
  },
  settings: LOCAL_SETTINGS,
};

export async function markDatabase(databaseName: string = EXPECTED_DATABASE_NAME.local): Promise<void> {
  await env.DB.prepare("INSERT INTO deployment_identity (id, database_name) VALUES (1, ?)").bind(databaseName).run();
}

/**
 * A booking as the site's first form left one, which D1 still holds from before POST /api/lead was removed
 * (docs/open-points.md, item 107): the person, their consent to be contacted, and a lead for a weekday morning, with
 * the Wednesday after NOW proposed. A city we do not serve left a waitlist lead with no day. Its ID.
 */
export async function phaseOneLead(mobileE164 = "+919810000001", city = "Gurgaon"): Promise<string> {
  const leadId = crypto.randomUUID();
  const at = NOW.toISOString();
  const served = await env.DB.prepare("SELECT served FROM cities WHERE name = ?1").bind(city).first<number>("served");
  const person = "(SELECT id FROM people WHERE mobile_e164 = ?1)";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES (?1, ?2, ?3, 'Arjun Mehta', 1)
       ON CONFLICT (mobile_e164) DO UPDATE SET contactable = 1`,
    ).bind(crypto.randomUUID(), at, mobileE164),
    env.DB.prepare(
      `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at)
       VALUES (?2, ${person}, 'contact', 'booking-v1', 1, ?3)`,
    ).bind(mobileE164, crypto.randomUUID(), at),
    env.DB.prepare(
      `INSERT INTO leads (id, person_id, created_at, source, city, first_choice_window, loss_extent,
         proposed_visit_date, request_id)
       VALUES (?2, ${person}, ?3, ?4, ?5, 'weekday_am', 'crown', ?6, 'test')`,
    ).bind(mobileE164, leadId, at, served === 1 ? "form" : "waitlist", city, served === 1 ? "2026-09-23" : null),
  ]);
  return leadId;
}

/** Counts every row D1 says each statement read, however the statement was run. */
export function countRowsRead(): () => number {
  let read = 0;
  const counted = <T extends D1Result>(result: T): T => {
    read += result.meta.rows_read;
    return result;
  };
  const statement = Object.getPrototypeOf(env.DB.prepare("SELECT 1")) as D1PreparedStatement;
  const database = Object.getPrototypeOf(env.DB) as D1Database;
  // The real methods, each called below on the statement or database it belongs to.
  const real = {
    all: Reflect.get(statement, "all") as (this: D1PreparedStatement) => Promise<D1Result>,
    run: Reflect.get(statement, "run") as (this: D1PreparedStatement) => Promise<D1Result>,
    batch: Reflect.get(database, "batch") as (
      this: D1Database,
      statements: D1PreparedStatement[],
    ) => Promise<D1Result[]>,
  };
  vi.spyOn(statement, "all").mockImplementation(async function (this: D1PreparedStatement) {
    return counted(await real.all.call(this));
  });
  vi.spyOn(statement, "run").mockImplementation(async function (this: D1PreparedStatement) {
    return counted(await real.run.call(this));
  });
  // first() carries no meta, so it is answered from all().
  vi.spyOn(statement, "first").mockImplementation(async function (this: D1PreparedStatement, column?: string) {
    const [row] = counted(await real.all.call(this)).results as Record<string, unknown>[];
    if (row === undefined) return null;
    return column === undefined ? row : (row[column] ?? null);
  });
  vi.spyOn(database, "batch").mockImplementation(async function (this: D1Database, statements) {
    const results = await real.batch.call(this, statements);
    for (const result of results) counted(result);
    return results;
  });
  return () => read;
}

/** A WhatsApp code entered for this number at `now`, as POST /api/number-code/verify leaves it. Its ID proves it. */
export async function provedNumberCode(mobileE164: string, now: Date = NOW): Promise<string> {
  const id = crypto.randomUUID();
  const at = now.toISOString();
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS).toISOString();
  await env.DB.prepare(
    `INSERT INTO number_codes (id, created_at, mobile_hash, code_hash, attempts, expires_at, verified_at)
     VALUES (?1, ?2, ?3, 'entered', 1, ?4, ?2)`,
  )
    .bind(id, at, await mobileHashOf(LOCAL_SETTINGS.ipHashSalt, mobileE164), expiresAt)
    .run();
  return id;
}

// ---------------------------------------------------------------------------
// Fake outbound HTTP
// ---------------------------------------------------------------------------

export interface RecordedCall {
  readonly method: string;
  readonly url: string;
  readonly body: string;
  readonly headers: Headers;
}

type Handler = (call: RecordedCall) => Response | Promise<Response>;

/**
 * A fetch that answers by URL prefix and records every call. A URL with no
 * matching route fails the test rather than reaching the internet.
 */
export function fakeFetch(routes: Readonly<Record<string, Handler>>): { fetch: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const call: RecordedCall = {
      method: request.method,
      url: request.url,
      body: request.method === "GET" ? "" : await request.text(),
      headers: request.headers,
    };
    calls.push(call);
    const prefix = Object.keys(routes).find((candidate) => call.url.startsWith(candidate));
    const handler = prefix === undefined ? undefined : routes[prefix];
    if (handler === undefined) throw new Error(`unexpected outbound request: ${call.method} ${call.url}`);
    return handler(call);
  };
  return { fetch: fetchImpl, calls };
}

export const TURNSTILE_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Cloudflare passing a token solved on staging's site: a test runs as local, which checks no page, or as staging. */
export const turnstilePasses: Handler = () => json({ success: true, hostname: SURFACE_HOSTS.staging.public });

// ---------------------------------------------------------------------------
// App and dependencies
// ---------------------------------------------------------------------------

export { NOW };

export interface SentCode {
  readonly channel: CodeChannel;
  readonly to: string;
  readonly code: string;
}

export interface TestDependencies extends Dependencies {
  readonly alerts: string[];
  readonly leadNotices: string[];
  /** Every login code sent, as the phone would receive it. */
  readonly sentCodes: SentCode[];
  /** Every push sent, by the push service's address: a fake push service that takes them all. */
  readonly pushes: string[];
}

export function fakeDependencies(overrides: Partial<Dependencies> = {}): TestDependencies {
  const alerts: string[] = [];
  const leadNotices: string[] = [];
  const sentCodes: SentCode[] = [];
  const pushes: string[] = [];
  const now = overrides.now ?? (() => NOW);
  const alert =
    overrides.alert ??
    ((message: string) => {
      alerts.push(message);
      return Promise.resolve();
    });
  return {
    fetch: fakeFetch({ [TURNSTILE_URL]: turnstilePasses }).fetch,
    now,
    crm: createStubCrm(createLogger()),
    image: createImageProvider(null, { fetch, now, log: createLogger(), refsUrl: "https://maneman.in/refs/v1" }),
    geocode: createGeocodeProvider("stub", null, { fetch, log: createLogger() }),
    routes: createStubRoutes(),
    calling: null,
    callAgents: null,
    hr: createStubHr(),
    expense: null,
    messaging: createStubMessaging(createLogger()),
    alert,
    alertOnce: createAlertOnce({ db: env.DB, alert, now, environment: "local", log: createLogger() }),
    resolveAlert: createResolveAlert({ db: env.DB, now }),
    alerts,
    notifyLead: (message) => {
      leadNotices.push(message);
      return Promise.resolve();
    },
    leadNotices,
    access: createAccessVerifier(null, { fetch, now, log: createLogger() }),
    codes: {
      smsAvailable: true,
      send: (channel, to, code) => {
        sentCodes.push({ channel, to, code });
        return Promise.resolve({ ok: true, providerMessageId: `code-${String(sentCodes.length)}` });
      },
    },
    sentCodes,
    books: createStubBooks(),
    payments: createStubPayments(),
    cards: recordingCards(),
    instagram: null,
    formPhotos: { fetch: () => Promise.resolve(null), jpeg: (photo) => Promise.resolve(photo) },
    push: (endpoint) => {
      pushes.push(endpoint);
      return Promise.resolve("sent");
    },
    pushes,
    ...overrides,
  };
}

/** Whether a batch changed anything: a batch of reads alone, as the board's, is not the change it waits for. */
export const wroteSomething = (results: readonly D1Result[]): boolean =>
  results.some((result) => result.meta.changes > 0);

/**
 * The database, failing every statement prepared after its first batch that writes has committed, as a connection D1
 * loses between two calls does: what a route does once its change is written can be seen to fail loudly, or not at all.
 */
export function failingAfterTheFirstBatch(db: D1Database): D1Database {
  let committed = false;
  const failing: Pick<D1Database, "prepare" | "batch"> = {
    prepare: (sql) => {
      if (committed) throw new Error("D1_ERROR: Network connection lost.");
      return db.prepare(sql);
    },
    batch: async <T = unknown>(statements: D1PreparedStatement[]) => {
      const results = await db.batch<T>(statements);
      if (wroteSomething(results)) committed = true;
      return results;
    },
  };
  return failing as D1Database;
}

/** The database, refusing a booking the lease on its hold, as a request whose connection is lost just then. */
export function leaseRefused(db: D1Database): D1Database {
  const lost = () => Promise.reject(new Error("D1_ERROR: Network connection lost."));
  const prepare = (sql: string) => {
    if (!sql.includes("SET booking_until = ?2")) return db.prepare(sql);
    return { bind: () => ({ first: lost, run: lost, all: lost }) } as unknown as D1PreparedStatement;
  };
  const refusing: Pick<D1Database, "prepare" | "batch"> = {
    prepare,
    batch: <T = unknown>(statements: D1PreparedStatement[]) => db.batch<T>(statements),
  };
  return refusing as D1Database;
}

/** A queue binding that keeps what is sent, instead of delivering it. */
export function fakeQueue(): Queue & { sent: unknown[] } {
  const sent: unknown[] = [];
  return {
    sent,
    send: (body: unknown) => {
      sent.push(body);
      return Promise.resolve();
    },
    sendBatch: (messages: Iterable<MessageSendRequest>) => {
      for (const message of messages) sent.push(message.body);
      return Promise.resolve();
    },
  } as unknown as Queue & { sent: unknown[] };
}

export function stubCrmThatFails(message: string): CrmProvider {
  const fails = () => Promise.reject(new Error(message));
  return { syncLead: fails, erasePerson: fails, eraseContact: fails, updateContact: fails };
}

/** Captures every JSON log line written through console.*. */
export function captureLogs(): { lines: () => Record<string, unknown>[]; spies: MockInstance[] } {
  const spies = (["debug", "log", "warn", "error"] as const).map((method) => {
    const spy = vi.spyOn(console, method).mockImplementation(() => undefined);
    spy.mockClear(); // spyOn returns an existing spy, calls and all
    return spy;
  });
  return {
    spies,
    lines: () =>
      spies.flatMap((spy) => spy.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>)),
  };
}

/** A payment's reference as we make it: random, "MM-7KQ3-9F2D". */
export const A_REFERENCE = expect.stringMatching(/^MM-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/) as string;

/** An order's or a claim's number as we draw it, at random. */
export const A_NUMBER = expect.any(Number) as number;
