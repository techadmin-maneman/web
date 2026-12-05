// A try-on look shared (docs/decisions/0362-tryon-look-shared.md): recorded once a try-on when WhatsApp's first receipt
// for the message carrying the look reaches MSG91's webhook, never on any other message; never sent of a test record,
// one who asked us to stop, a claim under a gate notice that did not tell of it, or a visitor who declined the cookie
// bar; GA4 sent it only on a GA4 visitor; and each platform's sends tried again and given up as the conversions' are.
// Every name and number here is made up.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { sendSignals } from "../../../src/domain/attribution/retarget-signals.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { metaSignalEvent } from "../../../src/providers/conversions/meta.ts";
import { ga4Body } from "../../../src/providers/retarget/ga4.ts";
import type { SignalPlatforms } from "../../../src/providers/retarget/index.ts";
import { createStubSignals, STUB_SIGNAL_ANSWER, STUB_SIGNALS_SENT } from "../../../src/providers/retarget/stub.ts";
import { appFor, fakeDependencies, fakeQueue, LOCAL_SETTINGS, markDatabase, NOW, request } from "../helpers.ts";
import { insertJob, insertPerson } from "../tryon-fixtures.ts";

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};
const MOBILE = "+919810000001";
const MINUTE = 60_000;
const log = createLogger();

interface Claimed {
  readonly consent?: "granted" | "denied" | null;
  readonly ga?: boolean;
  readonly testRecord?: boolean;
  /** The gate's notice the claim agreed to: gate-v8 unless given; null for a claim from before it was recorded. */
  readonly notice?: string | null;
}

/** A try-on claimed by p1 at the site, its look sent on WhatsApp as `msg-look`, and its claim's touch. */
async function aLookSent(extra: Claimed = {}) {
  await insertPerson("p1", MOBILE);
  if (extra.testRecord === true) await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = 'p1'").run();
  await env.DB.prepare(
    `INSERT INTO touches (id, at, via, person_id, channel, campaign_signal, fbp, user_agent, client_ip, ad_consent)
     VALUES ('t1', ?1, 'site', 'p1', 'direct', 0, 'fb.1.1764750000000.1234567890', 'Mozilla/5.0', '203.0.113.9', ?2)`,
  )
    .bind(NOW.toISOString(), extra.consent ?? null)
    .run();
  await env.DB.prepare(
    `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id, touch_id)
     VALUES ('l1', 'p1', ?1, 'tryon', 'crown', 'r1', 't1')`,
  )
    .bind(NOW.toISOString())
    .run();
  await insertJob({
    id: "job-1",
    state: "ready",
    person_id: "p1",
    lead_id: "l1",
    ga_client_id: extra.ga === false ? null : "1234567890.1764750000",
    ga_session_id: extra.ga === false ? null : "1764750000",
    gate_notice: extra.notice === undefined ? "gate-v8" : extra.notice,
  });
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, provider_message_id, sent_at)
     VALUES ('m-look', ?1, 'p1', 'tryon_result', 'job-1', 'sent', 'msg-look', ?1),
            ('m-other', ?1, 'p1', 'visit_reminder', 'a1', 'sent', 'msg-other', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
}

/** MSG91's report of one of our messages. */
const report = (requestId: string, eventName: string) => ({
  crqid: "",
  companyId: "12345",
  customerNumber: "919810000001",
  requestId,
  eventName,
  uuid: "wamid.HBgM",
  integratedNumber: "919800000000",
  direction: "1",
  templateName: "tryon_result_v1",
  ts: "2026-09-21T12:05:00+05:30",
});

const post = (body: unknown) =>
  request(
    appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 } }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

interface SignalRow {
  event_id: string;
  subject_id: string;
  meta_state: string;
  meta_error: string | null;
  ga4_state: string;
  ga4_error: string | null;
  meta_tries: number;
  meta_next_at: string | null;
}

const signals = async () =>
  (await env.DB.prepare("SELECT * FROM retarget_signals ORDER BY event_id").all<SignalRow>()).results;

const stubs = (): SignalPlatforms => ({ meta: createStubSignals("meta", log), ga4: createStubSignals("ga4", log) });

const run = (platforms: SignalPlatforms, now = NOW) =>
  sendSignals(env.DB, platforms, {
    now,
    budget: createCallBudget(100),
    log,
    origin: "https://maneman.test",
    alerts: { alertOnce: () => Promise.resolve(), resolveAlert: () => Promise.resolve() },
  });

beforeEach(async () => {
  await markDatabase();
  STUB_SIGNALS_SENT.length = 0;
});

afterEach(() => {
  STUB_SIGNAL_ANSWER.meta = null;
  STUB_SIGNAL_ANSWER.ga4 = null;
});

describe("a try-on look shared", () => {
  it("is recorded once, by WhatsApp's first receipt for the look, and sent to Meta and GA4", async () => {
    await aLookSent();
    await post(report("msg-other", "delivered"));
    expect(await signals()).toEqual([]);

    await post(report("msg-look", "delivered"));
    await post([report("msg-look", "read"), report("msg-look", "delivered")]);
    expect(await signals()).toMatchObject([
      { event_id: "tryon_look_shared.job-1", subject_id: "job-1", meta_state: "pending", ga4_state: "pending" },
    ]);

    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    expect(STUB_SIGNALS_SENT.map((sent) => sent.platform)).toEqual(["meta", "ga4"]);
    expect(await signals()).toMatchObject([{ meta_state: "sent", ga4_state: "sent" }]);

    // Sent once: a later run sends nothing again.
    await run(stubs(), new Date(NOW.getTime() + 10 * MINUTE));
    expect(STUB_SIGNALS_SENT).toHaveLength(2);
  });

  it("is never fired on the claim or the render: no receipt, no signal", async () => {
    await aLookSent();
    await run(stubs());
    expect(await signals()).toEqual([]);
    expect(STUB_SIGNALS_SENT).toEqual([]);
  });

  it("counts a second look of the same photograph as the same try-on", async () => {
    await aLookSent();
    await insertJob({ id: "job-2", state: "ready", person_id: "p1", parent_job_id: "job-1" });
    await env.DB.prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, provider_message_id, sent_at)
       VALUES ('m-look-2', ?1, 'p1', 'tryon_result', 'job-2', 'sent', 'msg-look-2', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    await post([report("msg-look", "delivered"), report("msg-look-2", "delivered")]);
    expect((await signals()).map((row) => row.event_id)).toEqual(["tryon_look_shared.job-1"]);
  });

  it("is skipped for a test record", async () => {
    await aLookSent({ testRecord: true });
    await post(report("msg-look", "delivered"));
    expect(await signals()).toMatchObject([
      { meta_state: "skipped", meta_error: "test_record", ga4_state: "skipped", ga4_error: "test_record" },
    ]);
  });

  it("is skipped for a visitor who declined the cookie bar at the claim", async () => {
    await aLookSent({ consent: "denied" });
    await post(report("msg-look", "delivered"));
    expect(await signals()).toMatchObject([{ meta_state: "skipped", meta_error: "ad_consent_denied" }]);
    await run(stubs());
    expect(STUB_SIGNALS_SENT).toEqual([]);
  });

  // gate-v7 told of no marketing, and named only YouCam and WhatsApp; counsel approved gate-v8, which tells of it.
  it.each([
    ["gate-v7", "gate-v7"],
    ["no notice recorded, as before gate-v8", null],
  ])("is skipped, and nothing sent, for a claim under %s", async (_name, notice) => {
    await aLookSent({ notice });
    await post(report("msg-look", "delivered"));
    expect(await signals()).toMatchObject([
      {
        meta_state: "skipped",
        meta_error: "notice_without_ads",
        ga4_state: "skipped",
        ga4_error: "notice_without_ads",
      },
    ]);
    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    expect(STUB_SIGNALS_SENT).toEqual([]);
  });

  it("is sent for a claim under gate-v8", async () => {
    await aLookSent({ notice: "gate-v8" });
    await post(report("msg-look", "delivered"));
    expect(await signals()).toMatchObject([{ meta_state: "pending", ga4_state: "pending" }]);
    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    expect(STUB_SIGNALS_SENT.map((sent) => sent.platform)).toEqual(["meta", "ga4"]);
  });

  it("checks the claim's notice again as it is sent", async () => {
    await aLookSent({ notice: "gate-v8" });
    await post(report("msg-look", "delivered"));
    await env.DB.prepare("UPDATE tryon_jobs SET gate_notice = 'gate-v7' WHERE id = 'job-1'").run();
    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    expect(STUB_SIGNALS_SENT).toEqual([]);
    expect(await signals()).toMatchObject([{ meta_state: "skipped", meta_error: "notice_without_ads" }]);
  });

  it("goes to Meta alone where the page had no GA4 visitor", async () => {
    await aLookSent({ ga: false });
    await post(report("msg-look", "delivered"));
    expect(await signals()).toMatchObject([
      { meta_state: "pending", ga4_state: "skipped", ga4_error: "no_ga_visitor" },
    ]);
  });

  it("is let go when the person is made a test record before it is sent", async () => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = 'p1'").run();
    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    expect(STUB_SIGNALS_SENT).toEqual([]);
    expect(await signals()).toMatchObject([{ meta_state: "skipped", meta_error: "test_record" }]);
  });

  it("is tried again after a failure, a longer wait each time, and given up once refused", async () => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    STUB_SIGNAL_ANSWER.meta = { kind: "retry", error: "503" };
    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    const [waiting] = await signals();
    expect(waiting).toMatchObject({ meta_state: "pending", meta_tries: 1, meta_error: "503" });
    STUB_SIGNAL_ANSWER.meta = { kind: "refused", error: "400 100 Invalid parameter" };
    await run(stubs(), new Date(Date.parse(waiting?.meta_next_at ?? "") + MINUTE));
    expect(await signals()).toMatchObject([{ meta_state: "failed", meta_error: "400 100 Invalid parameter" }]);
  });
});

describe("what each platform is told", () => {
  const signal = {
    eventId: "tryon_look_shared.job-1",
    signal: "tryon_look_shared" as const,
    occurredAt: NOW,
    sourceUrl: "https://maneman.test/try",
    phone: "hashed-number",
    externalId: "hashed-person",
    browser: { fbc: null, fbp: "fb.1.1764750000000.1234567890", ip: "203.0.113.9", userAgent: "Mozilla/5.0" },
    ga: { clientId: "1234567890.1764750000", sessionId: "1764750000" },
  };

  it("Meta: a custom event on the website, never a Lead", () => {
    const event = metaSignalEvent(signal);
    expect(event).toMatchObject({
      event_name: "TryOnLookShared",
      action_source: "website",
      event_source_url: "https://maneman.test/try",
      event_id: "tryon_look_shared.job-1",
    });
    expect(JSON.stringify(event)).not.toContain("Lead");
    expect(metaSignalEvent({ ...signal, browser: { fbc: null, fbp: null, ip: null, userAgent: null } })).toMatchObject({
      action_source: "system_generated",
    });
  });

  it("GA4: the event on the visitor's client ID, in their session", () => {
    expect(ga4Body(signal)).toMatchObject({
      client_id: "1234567890.1764750000",
      timestamp_micros: NOW.getTime() * 1000,
      events: [{ name: "tryon_look_shared", params: { session_id: 1764750000 } }],
    });
    expect(ga4Body({ ...signal, ga: null })).toBeNull();
  });
});
