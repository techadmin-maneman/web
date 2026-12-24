// New words going out that WhatsApp no longer has (docs/decisions/0442-new-wording-goes-to-whatsapp.md): it says so as a
// message is sent, or in its report after. Both languages go back to the words before, and the message goes in those,
// once. NOW is Monday 21 September 2026, 12 noon in India. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { inForce } from "../../../src/config/approved-templates.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import type { Settings } from "../../../src/config/settings.ts";
import { visitMessage } from "../../../src/domain/messages/visit-messages.ts";
import { createMsg91Messaging, SEND_URL } from "../../../src/providers/messaging/msg91.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import {
  appFor,
  captureLogs,
  fakeDependencies,
  fakeFetch,
  fakeQueue,
  json,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { aChat, aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { attribution, ATTRIBUTION, CODE, FRIEND } from "../referrals/referral-grants-fixtures.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";
import { words } from "./wording-fixtures.ts";

const DEMO: TemplateName = "consultation_booked_v1";
const OLD = inForce(DEMO);
const MOBILE = "+919810000001";
const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};

type Answer = () => Response | Promise<Response>;
const taken: Answer = () => json({ hasError: false, status: "success", request_id: "req-1" });
const refused =
  (message: string, status = 400): Answer =>
  () =>
    json({ status: "fail", hasError: true, errors: message }, status);
const GONE = refused("132001: Template name does not exist in the translation");

let logs: ReturnType<typeof captureLogs>;

beforeEach(async () => {
  await markDatabase();
  logs = captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: MOBILE });
  await aConsent(PERSON);
  await aVisit({
    id: VISIT,
    person_id: PERSON,
    type: "consultation",
    window_start: THURSDAY_NOON,
    technician_id: "t1",
  });
});

const messageId = async () =>
  (await env.DB.prepare("SELECT id FROM outbound_messages").first<string>("id")) ?? "no message";

/** The queue sends the message there is, MSG91 giving each answer in turn, then taking it: the templates asked for. */
async function send(...answers: Answer[]): Promise<string[][]> {
  const { fetch, calls } = fakeFetch({ [SEND_URL]: () => (answers.shift() ?? taken)() });
  const deps = fakeDependencies({ messaging: createMsg91Messaging(MSG91, { fetch, log }) });
  await sendMessage({ db: env.DB, config: config({ msg91: MSG91 }), deps, log, messageId: await messageId() });
  return calls.map(({ body }) => {
    const { payload } = JSON.parse(body) as {
      payload: { template: { name: string; language: { code: string } } };
    };
    return [payload.template.name, payload.template.language.code];
  });
}

/** The demo's confirmation, written afresh and sent. */
async function confirm(...answers: Answer[]): Promise<string[][]> {
  await env.DB.prepare("DELETE FROM outbound_messages").run();
  const about = { personId: PERSON, appointmentId: VISIT, now: NOW };
  await visitMessage(env.DB, { ...about, kind: "consultation_confirmation" }).statement.run();
  return send(...answers);
}

const kept = () =>
  env.DB.prepare(
    `SELECT state, attempts, text, template_version AS version, last_error AS error, provider_message_id AS provider,
       sent_at IS NOT NULL AS wasSent FROM outbound_messages`,
  ).first<{ state: string; text: string | null; version: string | null; error: string | null }>();

/** Where each language of a version stands, English first. */
const standsAt = async (name: string) =>
  (
    await env.DB.prepare("SELECT status, reason FROM message_wording_texts WHERE wording_id = ?1 ORDER BY language")
      .bind(name)
      .all<{ status: string; reason: string | null }>()
  ).results.map(({ status, reason }) => [status, reason]);

describe("words WhatsApp says it no longer has as a message is sent", () => {
  it.each([
    ["132001: Template name does not exist in the translation", "DELETED"],
    ["(#132015) Template is paused", "PAUSED"],
    ["132016: Template is disabled", "DISABLED"],
  ])("leave it to go once in the old ones: %s", async (said, reason) => {
    const name = await words();
    expect(await confirm(refused(said))).toEqual([
      [name, "en"],
      [OLD, "en"],
    ]);
    expect(await kept()).toMatchObject({ state: "sent", attempts: 1, version: OLD, error: null });
    expect(await standsAt(name)).toEqual([
      ["refused", reason],
      ["passed", null],
    ]);
  });

  it("go to nobody after, in either language", async () => {
    await aChat({ mobile_e164: MOBILE, language: "en", last_inbound_at: NOW.toISOString() });
    const name = await words();
    await confirm(GONE);
    expect(await confirm()).toEqual([[OLD, "en"]]);
    await env.DB.prepare("UPDATE conversations SET language = 'hi'").run();
    expect(await confirm()).toEqual([[OLD, "hi"]]);
    expect((await standsAt(name))[1]).toEqual(["passed", null]);
  });

  it("leave the old Hindi whole, its details in Hindi too", async () => {
    await aChat({ mobile_e164: MOBILE, language: "hi", last_inbound_at: NOW.toISOString() });
    await confirm();
    const before = (await kept())?.text;
    expect(before).toContain("गुरु");
    const name = await words();
    expect(await confirm(GONE)).toEqual([
      [name, "hi"],
      [OLD, "hi"],
    ]);
    expect((await kept())?.text).toBe(before);
  });

  it("go back to the version before, and to the ones the app came with where that is gone too", async () => {
    const [first, second] = [await words({ version: 1 }), await words({ version: 2 })];
    expect(await confirm(GONE)).toEqual([
      [second, "en"],
      [first, "en"],
    ]);
    const third = await words({ version: 3 });
    expect(await confirm(GONE, GONE)).toEqual([
      [third, "en"],
      [first, "en"],
    ]);
    expect(await kept()).toMatchObject({ state: "failed" });
    expect(await confirm()).toEqual([[OLD, "en"]]);
  });

  it("are told in the log, with why", async () => {
    const name = await words();
    await confirm(GONE);
    const told = logs.lines().filter(({ event }) => event === "message_words_gone");
    expect(told).toEqual([expect.objectContaining({ level: "warn", template: name, reason: "DELETED" })]);
  });

  it.each([
    ["the message's own fault", refused("132000: Number of parameters does not match the template"), "failed"],
    ["our account's", refused("Template messaging is disabled for your account"), "failed"],
    ["our balance's", refused("WhatsApp templates are paused as your wallet balance is low"), "failed"],
    ["a number in an address", refused("Undeliverable to Sector 7, 132001"), "failed"],
    ["our key", refused("132001: Template not found", 401), "queued"],
    ["MSG91's own fault", refused("132001: Template not found", 503), "queued"],
    ["silence", () => Promise.reject(new DOMException("timed out", "TimeoutError")), "failed"],
  ] as const)("are not those it refuses for %s: it is asked once, and they stay", async (_whose, answer, state) => {
    const name = await words();
    expect(await confirm(answer)).toEqual([[name, "en"]]);
    expect(await kept()).toMatchObject({ state });
    expect(await standsAt(name)).toEqual([
      ["passed", null],
      ["passed", null],
    ]);
  });

  it("are not followed by the old ones to someone erased between the two", async () => {
    const name = await words();
    const erasedMeanwhile: Answer = async () => {
      await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), PERSON).run();
      return GONE();
    };
    expect(await confirm(erasedMeanwhile)).toEqual([[name, "en"]]);
    expect(await kept()).toMatchObject({ state: "failed", text: null });
    expect((await standsAt(name))[0]).toEqual(["refused", "DELETED"]);
  });

  it("are not followed by the old ones, to whoever invited a friend erased between the two", async () => {
    await aPerson({ id: FRIEND, mobile_e164: "+919810000002", name: "Karan Bose" });
    await env.DB.prepare("INSERT INTO referral_codes (code, person_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)")
      .bind(CODE, PERSON, NOW.toISOString())
      .run();
    await attribution(ATTRIBUTION, FRIEND);
    await env.DB.prepare("UPDATE referral_attributions SET grant_state = 'rejected'").run();
    await env.DB.prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('told', ?1, ?2, 'referral_rejected', 'referral', ?3, 'queued', ?1)`,
    )
      .bind(NOW.toISOString(), PERSON, ATTRIBUTION)
      .run();
    const name = await words({ message: "referral_rejected_referrer_v1" });
    const erasedMeanwhile: Answer = async () => {
      await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), FRIEND).run();
      return GONE();
    };
    expect(await send(erasedMeanwhile)).toEqual([[name, "en"]]);
    expect(await kept()).toMatchObject({ state: "failed", text: null });
  });

  it("fail the message as any refusal where they are the ones the app came with", async () => {
    expect(await confirm(GONE)).toEqual([[OLD, "en"]]);
    expect(await kept()).toMatchObject({ state: "failed" });
  });
});

describe("words WhatsApp reports gone once MSG91 took the message", () => {
  let queue: ReturnType<typeof fakeQueue>;
  beforeEach(() => {
    queue = fakeQueue();
  });

  /** MSG91's report on the message, `reason` giving a failure's code. */
  const report = (eventName: string, reason?: string) =>
    request(
      appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 } }),
      "/api/hooks/msg91",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({
          companyId: "12345",
          customerNumber: "919810000001",
          requestId: "req-1",
          eventName,
          reason,
          uuid: "wamid.HBgM",
          integratedNumber: MSG91.integratedNumber,
          direction: "1",
          ts: "2026-09-21T12:00:05+05:30",
        }),
      },
      { MESSAGE_QUEUE: queue },
    );
  const PAUSED = "132015: Template is paused";
  const queued = () => queue.sent.map((message) => (message as { message_id: string }).message_id);
  const standing = [
    ["passed", null],
    ["passed", null],
  ];

  it("put it back on the queue once, however often it is reported, to go in the old ones", async () => {
    const name = await words();
    expect(await confirm()).toEqual([[name, "en"]]);
    await Promise.all([report("failed", PAUSED), report("failed", PAUSED)]);
    await report("failed", PAUSED);
    expect(queued()).toEqual([await messageId()]);
    expect(await kept()).toEqual({
      state: "queued",
      attempts: 0,
      text: null,
      version: name,
      error: "refused 132015",
      provider: null,
      wasSent: 0,
    });
    expect(await standsAt(name)).toEqual([
      ["refused", "PAUSED"],
      ["refused", "PAUSED"],
    ]);
    expect(await send()).toEqual([[OLD, "en"]]);
    expect(await kept()).toMatchObject({ state: "sent", version: OLD, error: null });
  });

  it("are not followed by the old ones to someone erased between the send and the report", async () => {
    const name = await words();
    await confirm();
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), PERSON).run();
    await report("failed", PAUSED);
    expect(await send()).toEqual([]);
    expect(await kept()).not.toMatchObject({ state: "sent" });
    expect((await standsAt(name))[0]).toEqual(["refused", "PAUSED"]);
  });

  it("leave one delivered as it is", async () => {
    const name = await words();
    await confirm();
    await report("delivered");
    await report("failed", PAUSED);
    expect([queued(), await standsAt(name)]).toEqual([[], standing]);
    expect(await kept()).toMatchObject({ state: "sent" });
  });

  it("leave one sent over a day before failed, and end all the same", async () => {
    const name = await words();
    await confirm();
    await env.DB.prepare("UPDATE outbound_messages SET sent_at = '2026-09-20T06:29:00.000Z'").run();
    await report("failed", PAUSED);
    expect(queued()).toEqual([]);
    expect(await kept()).toMatchObject({ state: "failed", error: "refused 132015" });
    expect((await standsAt(name))[0]).toEqual(["refused", "PAUSED"]);
  });

  it("are not those it refuses for something else, nor the ones the app came with", async () => {
    const name = await words();
    await confirm();
    await report("failed", "131049: This message was not delivered.");
    expect(await kept()).toMatchObject({ state: "failed", error: "refused 131049" });
    expect(await standsAt(name)).toEqual(standing);
    await env.DB.prepare("UPDATE message_wordings SET let_go_at = ?1").bind(NOW.toISOString()).run();
    await confirm();
    await report("failed", PAUSED);
    expect(await kept()).toMatchObject({ state: "failed", version: OLD });
    expect(queued()).toEqual([]);
  });
});
