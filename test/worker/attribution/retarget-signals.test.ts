// A try-on look shared (docs/decisions/0362-tryon-look-shared.md): recorded once a try-on when WhatsApp's first receipt
// for the message carrying the look reaches MSG91's webhook, never on any other message; never sent of a test record,
// one who asked us to stop, a claim under a gate notice that did not tell of it, or a visitor who declined the cookie
// bar; GA4 sent it only on a GA4 visitor; and each platform's sends tried again and given up as the conversions' are.
// Every name and number here is made up.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ANALYTICS_IDS } from "../../../site/src/lib/analytics-ids.ts";
import { type ConversionSettings, GA4_MEASUREMENT_IDS } from "../../../src/config/conversions.ts";
import type { Settings } from "../../../src/config/settings.ts";
import { stopSharing } from "../../../src/domain/attribution/attribution.ts";
import { sendSignals } from "../../../src/domain/attribution/retarget-signals.ts";
import type { RaisedAlert } from "../../../src/domain/platform/alerts.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { DAY_MS } from "../../../src/lib/durations.ts";
import { createLogger } from "../../../src/log.ts";
import { createMetaSignals, metaSignalEvent } from "../../../src/providers/conversions/meta.ts";
import { createGa4Signals, ga4Body } from "../../../src/providers/retarget/ga4.ts";
import {
  createSignalPlatforms,
  type SignalPlatforms,
  type SignalToSend,
} from "../../../src/providers/retarget/index.ts";
import { createStubSignals, STUB_SIGNAL_ANSWER, STUB_SIGNALS_SENT } from "../../../src/providers/retarget/stub.ts";
import {
  appFor,
  eraseByMobile,
  fakeDependencies,
  fakeFetch,
  fakeQueue,
  json,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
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
  /** The cookie bar's answer on the claim's touch, and on the job (null unless given). */
  readonly consent?: "granted" | "denied" | null;
  readonly jobConsent?: "granted" | "denied" | null;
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
    ad_consent: extra.jobConsent ?? null,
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

/** What runs told ops: each alert's key as it was raised, and as it was settled. */
function opsTold() {
  const raised: string[] = [];
  const resolved: string[] = [];
  const alerts = {
    alertOnce: (alert: RaisedAlert) => {
      raised.push(alert.key);
      return Promise.resolve();
    },
    resolveAlert: (key: string) => {
      resolved.push(key);
      return Promise.resolve();
    },
  };
  return { raised, resolved, alerts };
}

const run = (platforms: SignalPlatforms, now = NOW, alerts = opsTold().alerts) =>
  sendSignals(env.DB, platforms, { now, budget: createCallBudget(100), log, origin: "https://maneman.test", alerts });

/** A second try-on of p1's, its look sent as `msg-look-2`, claimed under gate-v8 with no GA4 visitor. */
async function anotherLookSent() {
  await insertJob({ id: "job-2", state: "ready", person_id: "p1", gate_notice: "gate-v8" });
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, provider_message_id, sent_at)
     VALUES ('m-look-2', ?1, 'p1', 'tryon_result', 'job-2', 'sent', 'msg-look-2', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
}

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

  // The job keeps the claim's answer, as the claim's touch is written after it and may fail; a Decline after the claim
  // marks the touch (src/domain/attribution/page-visit.ts). Either is enough.
  it.each([
    ["at the claim, though the claim's touch holds no answer", { jobConsent: "denied", consent: null }],
    ["after the claim", { jobConsent: "granted", consent: "denied" }],
    ["at a claim from before the job kept the answer", { jobConsent: null, consent: "denied" }],
  ] as const)("is skipped for a visitor who declined the cookie bar %s", async (_, claimed) => {
    await aLookSent(claimed);
    await post(report("msg-look", "delivered"));
    expect(await signals()).toMatchObject([
      { meta_state: "skipped", meta_error: "ad_consent_denied", ga4_state: "skipped", ga4_error: "ad_consent_denied" },
    ]);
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

  it("holds every waiting send of a platform that refuses our account for an hour, tells ops once, and sends the other's", async () => {
    await aLookSent();
    await anotherLookSent();
    await post([report("msg-look", "delivered"), report("msg-look-2", "delivered")]);
    const ops = opsTold();
    const at = new Date(NOW.getTime() + MINUTE);
    const anHourOn = new Date(at.getTime() + 60 * MINUTE).toISOString();

    STUB_SIGNAL_ANSWER.meta = { kind: "held", error: "401 190 Error validating access token" };
    await run(stubs(), at, ops.alerts);
    const held = await signals();
    expect(held.map((row) => [row.meta_state, row.meta_tries, row.meta_next_at])).toEqual([
      ["pending", 0, anHourOn],
      ["pending", 0, anHourOn],
    ]);
    // The one tried says why; the other was not tried.
    expect(held.map((row) => row.meta_error).sort()).toEqual(["401 190 Error validating access token", null]);
    expect(ops.raised).toEqual(["signals_held:meta"]);
    expect(ops.resolved).not.toContain("signals_held:meta");
    expect(STUB_SIGNALS_SENT.map((sent) => sent.platform)).toEqual(["ga4"]);

    // Nothing goes to Meta for the hour; then both go, and ops' alert is settled.
    STUB_SIGNAL_ANSWER.meta = null;
    await run(stubs(), new Date(at.getTime() + 30 * MINUTE), ops.alerts);
    expect(STUB_SIGNALS_SENT.map((sent) => sent.platform)).toEqual(["ga4"]);
    await run(stubs(), new Date(at.getTime() + 61 * MINUTE), ops.alerts);
    expect((await signals()).map((row) => row.meta_state)).toEqual(["sent", "sent"]);
    expect(ops.raised).toEqual(["signals_held:meta"]);
    expect(ops.resolved).toContain("signals_held:meta");
  });

  it("holds GA4's sends as it does Meta's, and Meta's go on", async () => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    const ops = opsTold();
    STUB_SIGNAL_ANSWER.ga4 = { kind: "held", error: "403" };
    await run(stubs(), new Date(NOW.getTime() + MINUTE), ops.alerts);
    expect(await signals()).toMatchObject([{ meta_state: "sent", ga4_state: "pending", ga4_error: "403" }]);
    expect(ops.raised).toEqual(["signals_held:ga4"]);
  });

  it("waits, untried, for a platform switched off", async () => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    await run({ meta: createStubSignals("meta", log), ga4: null }, new Date(NOW.getTime() + MINUTE));
    expect(await signals()).toMatchObject([{ meta_state: "sent", ga4_state: "pending", ga4_error: null }]);
  });

  it("waits, untried, once the run's calls are spent", async () => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    await sendSignals(env.DB, stubs(), {
      now: new Date(NOW.getTime() + MINUTE),
      budget: createCallBudget(0),
      log,
      origin: "https://maneman.test",
      alerts: opsTold().alerts,
    });
    expect(STUB_SIGNALS_SENT).toEqual([]);
    expect(await signals()).toMatchObject([{ meta_state: "pending", meta_tries: 0, ga4_state: "pending" }]);
  });

  // Meta takes a website's event for a week; GA4 backdates one by 72 hours, and we stop an hour short of that.
  it.each([
    [2, "sent", "sent"],
    [4, "sent", "skipped"],
    [8, "skipped", "skipped"],
  ])("sent %i days after the receipt: to Meta %s, to GA4 %s", async (days, meta, ga4) => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    await run(stubs(), new Date(NOW.getTime() + days * DAY_MS));
    expect(await signals()).toMatchObject([
      {
        meta_state: meta,
        meta_error: meta === "skipped" ? "too_old" : null,
        ga4_state: ga4,
        ga4_error: ga4 === "skipped" ? "too_old" : null,
      },
    ]);
  });

  it("is let go on both platforms when the person asks that nothing more go to Google or Meta", async () => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    await stopSharing(env.DB, {
      personId: "p1",
      actor: { kind: "staff", id: "care@maneman.test" },
      requestId: "r-1",
      now: NOW,
    });
    expect(await signals()).toMatchObject([
      {
        meta_state: "skipped",
        meta_error: "sharing_stopped",
        meta_next_at: null,
        ga4_state: "skipped",
        ga4_error: "sharing_stopped",
      },
    ]);
    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    expect(STUB_SIGNALS_SENT).toEqual([]);
  });

  it("is let go once the person is erased, their GA4 IDs blanked with them", async () => {
    await aLookSent();
    await post(report("msg-look", "delivered"));
    await eraseByMobile(MOBILE, NOW);
    await run(stubs(), new Date(NOW.getTime() + MINUTE));
    expect(STUB_SIGNALS_SENT).toEqual([]);
    expect(await signals()).toMatchObject([
      { meta_state: "skipped", meta_error: "erased", ga4_state: "skipped", ga4_error: "erased" },
    ]);
    const ids = await env.DB.prepare("SELECT ga_client_id, ga_session_id FROM tryon_jobs WHERE id = 'job-1'").first();
    expect(ids).toEqual({ ga_client_id: null, ga_session_id: null });
  });
});

const signal: SignalToSend = {
  eventId: "tryon_look_shared.job-1",
  signal: "tryon_look_shared",
  occurredAt: NOW,
  sourceUrl: "https://maneman.test/try",
  phone: "hashed-number",
  externalId: "hashed-person",
  browser: { fbc: null, fbp: "fb.1.1764750000000.1234567890", ip: "203.0.113.9", userAgent: "Mozilla/5.0" },
  ga: { clientId: "1234567890.1764750000", sessionId: "1764750000" },
};

describe("each platform's answer", () => {
  const noAnswer = (): Response => {
    throw new DOMException("no answer", "TimeoutError");
  };
  const unreachable = (): Response => {
    throw new TypeError("fetch failed");
  };
  const status = (code: number) => () => new Response(null, { status: code });
  const ga4 = (answer: () => Response) =>
    createGa4Signals({ measurementId: "G-TEST000000", apiSecret: "ga4-test-secret" }, false, {
      fetch: fakeFetch({ "https://www.google-analytics.com/": answer }).fetch,
      log,
    }).send(signal);
  const meta = (answer: () => Response) =>
    createMetaSignals(
      { datasetId: "1234567890", token: "meta-test-token", testEventCode: null, chats: null, audience: null },
      false,
      { fetch: fakeFetch({ "https://graph.facebook.com/": answer }).fetch, log },
    ).send(signal);

  it("GA4: one with no answer is given up, as GA4 would count it twice; GA4's own trouble is tried again", async () => {
    expect(await ga4(noAnswer)).toMatchObject({
      kind: "refused",
      error: expect.stringContaining("not sent again") as string,
    });
    expect((await ga4(unreachable)).kind).toBe("retry");
    for (const code of [500, 503, 429]) expect(await ga4(status(code))).toEqual({ kind: "retry", error: String(code) });
  });

  it("GA4: a 401 or 403, from in front of it, holds every send; any other refusal gives up the one", async () => {
    for (const code of [401, 403]) expect(await ga4(status(code))).toEqual({ kind: "held", error: String(code) });
    expect(await ga4(status(400))).toEqual({ kind: "refused", error: "400" });
    expect(await ga4(status(204))).toEqual({ kind: "sent" });
  });

  it("Meta: one with no answer is tried again, as Meta counts an event once by its ID", async () => {
    expect((await meta(noAnswer)).kind).toBe("retry");
  });

  it("GA4 in test mode: what the validation server would refuse gives the send up; nothing to refuse sends it", async () => {
    const validated = (answer: () => Response) =>
      createGa4Signals({ measurementId: "G-TEST000000", apiSecret: "ga4-test-secret" }, true, {
        fetch: fakeFetch({ "https://www.google-analytics.com/debug/mp/collect": answer }).fetch,
        log,
      }).send(signal);
    expect(await validated(() => json({ validationMessages: [{ description: "Unknown event" }, {}] }))).toEqual({
      kind: "refused",
      error: "Unknown event; invalid",
    });
    expect(await validated(() => json({ validationMessages: [] }))).toEqual({ kind: "sent" });
    expect(await validated(() => new Response("not json"))).toEqual({ kind: "sent" });
  });

  it("GA4: a signal with no GA4 visitor is never sent", async () => {
    const { fetch, calls } = fakeFetch({});
    const ga4Platform = createGa4Signals({ measurementId: "G-TEST000000", apiSecret: "ga4-test-secret" }, false, {
      fetch,
      log,
    });
    expect(await ga4Platform.send({ ...signal, ga: null })).toEqual({ kind: "refused", error: "no GA4 visitor" });
    expect(calls).toEqual([]);
  });
});

describe("the platforms a signal goes to", () => {
  const conversions: ConversionSettings = {
    testMode: false,
    sendsFrom: null,
    google: null,
    meta: { datasetId: "1234567890", token: "meta-test-token", testEventCode: null, chats: null, audience: null },
    ga4: { measurementId: "G-TEST000000", apiSecret: "ga4-test-secret" },
  };
  const live = { META_CAPI_PROVIDER: "meta", GA4_MP_PROVIDER: "ga4" };

  it("each as its provider var names it, sending to the platform itself", async () => {
    const { fetch, calls } = fakeFetch({
      "https://graph.facebook.com/": () => json({ events_received: 1 }),
      "https://www.google-analytics.com/": () => new Response(null, { status: 204 }),
    });
    const platforms = createSignalPlatforms(live, conversions, { fetch, log });
    await platforms.meta?.send(signal);
    await platforms.ga4?.send(signal);
    expect(calls.map((call) => new URL(call.url).host)).toEqual(["graph.facebook.com", "www.google-analytics.com"]);
  });

  it("none where switched off, or where its settings are missing, so its signals wait", () => {
    const deps = { fetch: fakeFetch({}).fetch, log };
    const off = { META_CAPI_PROVIDER: "none", GA4_MP_PROVIDER: "none" };
    expect(createSignalPlatforms(off, conversions, deps)).toEqual({ meta: null, ga4: null });
    expect(createSignalPlatforms(live, { ...conversions, meta: null, ga4: null }, deps)).toEqual({
      meta: null,
      ga4: null,
    });
  });

  it("the stubs, with no settings, sending nowhere", async () => {
    const { fetch, calls } = fakeFetch({});
    const stubs = { META_CAPI_PROVIDER: "stub", GA4_MP_PROVIDER: "stub" };
    const platforms = createSignalPlatforms(stubs, { ...conversions, meta: null, ga4: null }, { fetch, log });
    expect(await platforms.meta?.send(signal)).toEqual({ kind: "sent" });
    expect(await platforms.ga4?.send(signal)).toEqual({ kind: "sent" });
    expect(calls).toEqual([]);
  });
});

describe("what each platform is told", () => {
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
    // With no session, or one GA4 could not read as a number, the event goes on the client ID alone.
    for (const sessionId of [null, "not-a-number"]) {
      const [event] = (ga4Body({ ...signal, ga: { clientId: "1234567890.1764750000", sessionId } })?.events ?? []) as {
        params: Record<string, unknown>;
      }[];
      expect(event?.params).toEqual({ engagement_time_msec: 1 });
    }
  });

  // The look shared lands in the stream the visitor's own pages sent to.
  it("GA4: the stream each environment's pages send to", () => {
    expect(GA4_MEASUREMENT_IDS).toEqual({
      production: ANALYTICS_IDS.production.ga4,
      staging: ANALYTICS_IDS.staging.ga4,
    });
  });
});
