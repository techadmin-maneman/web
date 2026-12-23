// A queued message whose words ops wrote, looked at again as it is sent (src/domain/flows/own-sends.ts,
// src/queues/send-content.ts): it goes only while its flow sends it, to someone who agrees to its kind, in words WhatsApp
// has passed and with each detail they say. NOW is Monday 21 September 2026, 12 noon in India. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { stopByReply } from "../../../src/domain/messages/stop-messages.ts";
import { changeOwnMessage, copyMessage, ownMessage } from "../../../src/domain/messages/own-messages.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import type { OwnMessageId } from "../../../src/policy/own-messages.ts";
import type { OutboundMessage } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { aChat, aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { aboutTheirVisit, added, ASHA, passAll, promotional, standAll } from "../messages/own-message-fixtures.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "../messages/visit-messages-fixtures.ts";
import { remindOfCredits } from "./timed-pass.ts";

const MOBILE = "+919810000001";
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const RUN = "run-1";
const MESSAGE = "message-1";
const SKIPPED = { sent: [], state: "skipped" };

const run = (sql: string, ...values: (string | number | null)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

/** What a flow's one message goes after, and how late. */
interface Timed {
  readonly event?: string;
  readonly until?: object;
  readonly late?: string;
}

/** A flow whose one step sends `template`, the run of it that wrote MESSAGE, and what that run is about. */
async function queued(
  template: string,
  { visit = false, kind = "flow_message", ...timed }: Timed & { visit?: boolean; kind?: string } = {},
): Promise<void> {
  const { event = visit ? "visit_booked" : "credits_ending", until, late = "any" } = timed;
  const steps = [
    ...(until === undefined ? [] : [{ id: "wait", kind: "wait", until, next: "say" }]),
    { id: "say", kind: "message", template, goes: "any_time", late, next: "end" },
    { id: "end", kind: "end", outcome: "done" },
  ];
  const at = NOW.toISOString();
  const subject = visit ? ["appointment", VISIT] : ["person", PERSON];
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('credits', 3, ?1, ?2, ?3)",
    at,
    ENGINE,
    JSON.stringify({ starts: [{ event, often: "once_a_subject" }], only_for: [], leaves: [], steps }),
  );
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
       started_at) VALUES (?1, 'credits', 3, ?2, ?3, ?4, ?6, ?5, ?5, ?5)`,
    ...[RUN, PERSON, ...subject, at, event],
  );
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
       flow_run_id, flow_step) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'queued', ?2, ?7, 'say')`,
    ...[MESSAGE, at, PERSON, kind, ...subject, RUN],
  );
}

/** What the provider is handed for a queued message, and how it stands after. */
async function sending({ id = MESSAGE, msg91 = true, now = NOW } = {}) {
  const sent: OutboundMessage[] = [];
  const deps = fakeDependencies({
    now: () => now,
    messaging: {
      send: (each) => {
        sent.push(each);
        return Promise.resolve({ ok: true, providerMessageId: "wa-1" });
      },
      connection: () => Promise.resolve({ open: true }),
    },
  });
  await sendMessage({ db: env.DB, config: config(msg91 ? { msg91: MSG91 } : {}), deps, log, messageId: id });
  const row = await env.DB.prepare("SELECT state, last_error AS why, text FROM outbound_messages WHERE id = ?1")
    .bind(id)
    .first<{ state: string; why: string | null; text: string | null }>();
  return { sent, state: row?.state, why: row?.why, text: row?.text };
}

const aDemo = (row = {}) =>
  aVisit({
    id: VISIT,
    person_id: PERSON,
    type: "consultation",
    window_start: THURSDAY_NOON,
    technician_id: "t1",
    ...row,
  });
const agreesToLaunches = (granted = 1) =>
  aConsent(PERSON, { purpose: "whatsapp_launches", granted, created_at: NOW.toISOString() });

/** A message with its words named, as an approval names them, and passed by WhatsApp. */
async function passed(id: OwnMessageId): Promise<OwnMessageId> {
  await run("UPDATE message_wordings SET name = 'words_w1' WHERE message = ?1", id);
  await passAll(id);
  return id;
}
const passedPromotional = async () => passed(await added(promotional()));
/** One about a visit, which says its day. */
const passedAboutVisit = async () => passed(await added(aboutTheirVisit()));

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: MOBILE });
  await aConsent(PERSON);
});

it("a promotional message is not sent to someone who agreed to messages about their visits alone", async () => {
  await queued(await passedPromotional());
  expect(await sending()).toMatchObject({ ...SKIPPED, why: "no consent to its kind of message" });
});

describe("a promotional message of ops' own", () => {
  beforeEach(async () => {
    await agreesToLaunches();
    await queued(await passedPromotional());
  });
  const setButtons = (language: string, buttons: string) =>
    run("UPDATE message_wording_texts SET buttons = ?1 WHERE language = ?2", buttons, language);

  it("goes in its words, with the link that stops its kind", async () => {
    const { sent, state, text } = await sending();
    expect(state).toBe("sent");
    expect(text).toBe("Hi Rohit, sorry this day went.\nPick another: https://maneman.in/book");
    expect(sent).toMatchObject([{ language: "en", form: { category: "marketing" } }]);
    const token = new URL(sent[0]?.stopLink ?? "").hash.slice(1);
    const answer = await request(appFor("local", fakeDependencies({ now: () => NOW })), "/api/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    expect(answer.status).toBe(200);
    const stopped = await env.DB.prepare("SELECT purpose FROM consents WHERE granted = 0").all();
    expect(stopped.results).toEqual([{ purpose: "whatsapp_launches" }]);
  });

  it("is not sent once they reply STOP, though it was queued before", async () => {
    await stopByReply(env.DB, { mobileE164: MOBILE, requestId: "r-stop", now: NOW }, () => Promise.resolve([]));
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "no consent to its kind of message" });
  });

  it("is not sent to someone who asked not to be contacted", async () => {
    await run(
      "INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES (?1, 1, ?2)",
      ...[PERSON, NOW.toISOString()],
    );
    await run("UPDATE people SET contactable = 0 WHERE id = ?1", PERSON);
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "they asked not to be contacted" });
  });

  it.each(["en", "hi"])("is not sent without its stop button in %s", async (language) => {
    await setButtons(language, "[]");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "its words have no stop button" });
  });

  it("is not sent in words filed as a visit's", async () => {
    await run("UPDATE message_wordings SET category = 'utility'");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "its words are filed as another kind" });
  });

  it("is not sent where a row of its words is broken", async () => {
    await setButtons("hi", '[{"kind":"none"}]');
    const { sent, state, why } = await sending();
    expect({ sent, state }).toEqual(SKIPPED);
    expect(why).toMatch(/^a row of its new words is broken \(buttons/);
  });

  it("is not sent to someone we have no name for, as its words say it", async () => {
    await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "its words say a detail there is nothing for" });
  });

  it("is not sent by the bridge", async () => {
    expect(await sending({ msg91: false })).toMatchObject(SKIPPED);
  });

  it.each(["draft", "with_whatsapp", "refused", "promotional"])("is not sent in words that are %s", async (status) => {
    const id = await env.DB.prepare("SELECT id FROM flow_messages").first<string>("id");
    await standAll(id ?? "", status);
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "WhatsApp has not passed its words" });
  });
});

describe("a message about their visit", () => {
  it("says the visit's day, and carries no stop link", async () => {
    await aDemo();
    await queued(await passedAboutVisit(), { visit: true });
    const { sent, text } = await sending();
    expect(text).toBe("Hi Rohit, we see you on Thu 24 Sep then.");
    expect(sent[0]).not.toHaveProperty("stopLink");
  });

  it("goes in Hindi to someone who reads it, the day too", async () => {
    await aDemo();
    await aChat({ mobile_e164: MOBILE, language: "hi", last_inbound_at: NOW.toISOString() });
    await queued(await passedAboutVisit(), { visit: true });
    const { sent, text } = await sending();
    expect(sent).toMatchObject([{ language: "hi" }]);
    expect(text).toBe("नमस्ते Rohit, हम गुरु 24 सितंबर को मिलते हैं।");
  });

  it("is not sent once they stop messages about their visits", async () => {
    await aDemo();
    await queued(await passedAboutVisit(), { visit: true });
    await aConsent(PERSON, { granted: 0, created_at: NOW.toISOString() });
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "no consent to its kind of message" });
  });

  it.each([
    ["was cancelled", { status: "cancelled" }],
    ["was deleted", { deleted_at: NOW.toISOString() }],
  ])("is not sent where the visit %s", async (_what, row) => {
    await aDemo(row);
    await queued(await passedAboutVisit(), { visit: true });
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "its visit is not there" });
  });

  it("is not sent where its flow is about no visit", async () => {
    await aDemo();
    await queued(await passedAboutVisit());
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "its words say a detail there is nothing for" });
  });

  it("is not sent once ops make it promotional while its flow is off, until those words have passed", async () => {
    await aDemo();
    const id = await passedAboutVisit();
    await queued(id, { visit: true });
    const { revision = "" } = (await ownMessage(env.DB, id)) ?? {};
    const change = { id, name: "The day before", kind: "promotional", revision } as const;
    await run("UPDATE flows SET is_on = 0 WHERE id = 'credits'");
    expect(await changeOwnMessage(env.DB, change, ASHA)).toEqual({ outcome: "changed" });
    await run("UPDATE flows SET is_on = 1 WHERE id = 'credits'");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "no consent to its kind of message" });
    await agreesToLaunches();
    await run("UPDATE outbound_messages SET state = 'queued'");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "WhatsApp has not passed its words" });
  });
});

describe("a message ahead of a visit, whose words say no day", () => {
  const TOMORROW = "2026-09-22T06:30:00.000Z";
  const EVENING_BEFORE: Timed = { until: { before: "visit", by: { days: 1 } }, late: "same_day" };
  const TWO_HOURS_BEFORE: Timed = { until: { before: "visit", by: { minutes: 120 } }, late: "until_moment" };
  const late = (iso: string) => ({ now: new Date(iso) });

  async function queuedFor(start: string, timed: Timed): Promise<void> {
    await aDemo({ window_start: start, status: "scheduled" });
    const words = {
      en: { text: "Hi {{1}}, keep an hour free for our technician.", labels: [] },
      hi: { text: "नमस्ते {{1}}, हमारे टेक्नीशियन के लिए एक घंटा खाली रखें।", labels: [] },
    };
    await queued(await passed(await added({ ...aboutTheirVisit(), words })), { visit: true, ...timed });
  }
  /** The visit moved to `start` by ops after the message was queued. */
  async function moved(start: string): Promise<void> {
    const at = new Date(NOW.getTime() + 60_000).toISOString();
    await run(
      `INSERT INTO dispatch_moves (id, appointment_id, was_start, now_start, reason, actor, created_at, updated_at)
       SELECT 'move-1', id, window_start, ?2, 'client_asked', 'asha@team.test', ?3, ?3 FROM appointments WHERE id = ?1`,
      ...[VISIT, start, at],
    );
    await run("UPDATE appointments SET window_start = ?2 WHERE id = ?1", VISIT, start);
  }

  it("goes while the visit stands", async () => {
    await queuedFor(TOMORROW, EVENING_BEFORE);
    expect(await sending()).toMatchObject({ state: "sent" });
  });

  it("goes where the visit moved to another time that day", async () => {
    await queuedFor(TOMORROW, EVENING_BEFORE);
    await moved("2026-09-22T09:30:00.000Z");
    expect(await sending()).toMatchObject({ state: "sent" });
  });

  it("is not sent once the visit moves off its day, whatever it goes after", async () => {
    await queuedFor(TOMORROW, {});
    await moved("2026-09-29T06:30:00.000Z");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "the visit moved off the day it was for" });
  });

  it("is not sent once the visit moves to where its time has not come", async () => {
    await queuedFor("2026-09-21T08:00:00.000Z", TWO_HOURS_BEFORE);
    await moved("2026-09-21T13:00:00.000Z");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "the visit moved, and its time has not come" });
  });

  it("is not sent the morning of the visit where it was for the day before", async () => {
    await queuedFor(TOMORROW, EVENING_BEFORE);
    const why = "too late for the day it was for";
    expect(await sending(late("2026-09-22T03:30:00.000Z"))).toMatchObject({ ...SKIPPED, why });
  });

  it.each([
    ["at its time", {}, "2026-09-22T06:30:00.000Z"],
    ["as its technician begins it early", { status: "in_progress" }, "2026-09-21T06:31:00.000Z"],
  ])("is not sent once the visit has begun, %s", async (_when, row: { status?: string }, at) => {
    await queuedFor(TOMORROW, {});
    if (row.status !== undefined) await run("UPDATE appointments SET status = ?2 WHERE id = ?1", VISIT, row.status);
    expect(await sending(late(at))).toMatchObject({ ...SKIPPED, why: "the visit has begun" });
  });
});

describe("a message that follows a visit", () => {
  const YESTERDAY = "2026-09-20T06:30:00.000Z";

  it.each([
    ["a day it waits for", { event: "demo_done", until: { after: "visit", by: { days: 1 } } }],
    [
      "a run that began as the visit was booked",
      { event: "visit_booked", until: { after: "visit", by: { hours: 3 } } },
    ],
  ])("goes days late, after %s", async (_what, timed) => {
    await aDemo({ window_start: YESTERDAY, status: "completed" });
    await queued(await passedAboutVisit(), { visit: true, late: "same_day", ...timed });
    const { state, text } = await sending({ now: new Date("2026-09-24T06:30:00.000Z") });
    expect({ state, text }).toEqual({ state: "sent", text: "Hi Rohit, we see you on Sun 20 Sep then." });
  });

  it("says no day where its flow is about the service to come, though it runs from the visit before", async () => {
    await aDemo({ window_start: YESTERDAY, status: "completed" });
    await queued(await passedAboutVisit(), { visit: true, event: "service_due" });
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "its words say a detail there is nothing for" });
  });
});

describe("a message ops wrote, once queued, is not sent", () => {
  beforeEach(async () => {
    await agreesToLaunches();
    await queued(await passedPromotional());
  });
  const stepAs = (from: string, to: string) =>
    run("UPDATE flow_versions SET definition = replace(definition, ?1, ?2) WHERE version = 3", from, to);

  it.each([
    ["no flow sends it", () => run("UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL")],
    ["its flow is off", () => run("UPDATE flows SET is_on = 0 WHERE id = 'credits'")],
    ["its step is off", () => stepAs('"id":"say"', '"id":"say","off":true')],
    ["its flow no longer sends it", () => stepAs('"say"', '"other"')],
    [
      "its flow started again",
      () => run("UPDATE flow_runs SET ended_at = ?1, outcome = 'superseded'", NOW.toISOString()),
    ],
    ["the message is not there", () => run("DELETE FROM flow_messages")],
    [
      "its step now sends another message",
      () => run("UPDATE flow_messages SET copied_from = 'credits_expiring_v2', kind = 'visit'"),
    ],
  ])("where %s", async (why, change) => {
    await change();
    expect(await sending()).toMatchObject({ ...SKIPPED, why });
  });
});

describe("a copy of one of the code's messages", () => {
  const FIRST = new Date("2026-09-21T12:30:00.000Z");

  /** The credits flow's first reminder, queued for Rohit's visit; its steps send a copy in words of its own where asked. */
  async function reminded({ copied }: { readonly copied: boolean }): Promise<string> {
    const given = { personId: PERSON, visits: 1, source: "ops", sourceId: "o1" } as const;
    const expiresAt = new Date("2026-10-21T18:29:59.999Z");
    await grantCredits(env.DB, { ...given, now: new Date("2026-01-05T12:30:00.000Z"), expiresAt }).run();
    if (copied) {
      const copy = await copyMessage(env.DB, { from: "credits_expiring_v2", name: "Credits (copy)" }, ASHA);
      if (copy.outcome !== "copied") throw new Error(copy.outcome);
      await run("UPDATE message_wording_texts SET body = 'New words. ' || body");
      await run(
        `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
         SELECT wording_id, 'hi', body, takes, buttons, status FROM message_wording_texts`,
      );
      await passed(copy.id);
      await run(
        `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
         SELECT flow_id, 3, live_at, ?1, replace(definition, '"credits_expiring_v2"', ?2)
         FROM flow_versions WHERE flow_id = 'credits' AND version = 2`,
        ...[ENGINE, `"${copy.id}"`],
      );
    }
    const [id] = await remindOfCredits(FIRST);
    if (id === undefined) throw new Error("no reminder");
    return id;
  }

  it("goes with the first's details, in its own words", async () => {
    const id = await reminded({ copied: true });
    const { state, text } = await sending({ id, now: FIRST });
    expect(state).toBe("sent");
    expect(text).toMatch(/^New words\. .*Rohit.*21 Oct/s);
  });

  it("is not sent once its flow is off, as ops' own is not", async () => {
    const id = await reminded({ copied: true });
    await run("UPDATE flows SET is_on = 0 WHERE id = 'credits'");
    expect(await sending({ id, now: FIRST })).toMatchObject({ ...SKIPPED, why: "its flow is off" });
  });

  it("is not sent in the first's words where its own are let go", async () => {
    const id = await reminded({ copied: true });
    await run("UPDATE message_wordings SET let_go_at = ?1", NOW.toISOString());
    expect(await sending({ id, now: FIRST })).toMatchObject({ ...SKIPPED, why: "WhatsApp has not passed its words" });
  });

  it("changes nothing of the first, which goes though its flow was switched off after it was queued", async () => {
    const id = await reminded({ copied: false });
    await run("UPDATE flows SET is_on = 0 WHERE id = 'credits'");
    expect((await sending({ id, now: FIRST })).state).toBe("sent");
  });
});
