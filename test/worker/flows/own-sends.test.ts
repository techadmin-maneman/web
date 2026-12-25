// A queued message whose words ops wrote, looked at again as it is sent (src/domain/flows/own-sends.ts,
// src/queues/send-content.ts): it goes only while its flow sends it, to someone who agrees to its kind, in words WhatsApp
// has passed and with each detail they say. NOW is Monday 21 September 2026, 12 noon in India. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { composeOwnMessage } from "../../../src/domain/flows/own-sends.ts";
import { switchFlow } from "../../../src/domain/flows/switching.ts";
import { createLogger } from "../../../src/log.ts";
import { stopByReply } from "../../../src/domain/messages/stop-messages.ts";
import { changeOwnMessage, copyMessage, ownMessage } from "../../../src/domain/messages/own-messages.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import type { OwnMessageId } from "../../../src/policy/own-messages.ts";
import type { OutboundMessage } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { aCallTo } from "../calls/someone-to-call.ts";
import { aChat, aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { aboutTheirVisit, added, ASHA, passAll, promotional, standAll } from "../messages/own-message-fixtures.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "../messages/visit-messages-fixtures.ts";
import { remindOfCredits } from "./timed-pass.ts";

const MOBILE = "+919810000001";
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const RUN = "run-1";
const MESSAGE = "message-1";
/** A service done 25 days before NOW: the next falls due in five. */
const SERVED = "2026-08-27T06:30:00.000Z";
const SKIPPED = { sent: [], state: "skipped" };

const run = (sql: string, ...values: (string | number | null)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

/**
 * A flow whose one step sends `template`, the run of it that wrote MESSAGE, and what that run is about: the visit booked,
 * or the service due after one done.
 */
async function queued(template: string, { visit = false, kind = "flow_message" } = {}): Promise<void> {
  const due = { flow: "next", event: "service_due", moment: "service_due", subject: "served", start: SERVED };
  const booked = { flow: "day", event: "visit_booked", moment: "visit", subject: VISIT, start: THURSDAY_NOON };
  const { flow, event, moment, subject, start } = visit ? booked : due;
  if (!visit)
    await aVisit({ id: "served", person_id: PERSON, type: "service", status: "completed", window_start: SERVED });
  const steps = [
    { id: "wait", kind: "wait", until: { before: moment, by: { days: 10 } }, next: "say" },
    { id: "say", kind: "message", template, goes: "any_time", late: "until_moment", next: "end" },
    { id: "end", kind: "end", outcome: "done" },
  ];
  const at = NOW.toISOString();
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES (?1, 3, ?2, ?3, ?4)",
    ...[flow, at, ENGINE],
    JSON.stringify({ starts: [{ event, often: "once_a_subject" }], only_for: [], leaves: [], steps }),
  );
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
       started_at) VALUES (?1, ?2, 3, ?3, 'appointment', ?4, ?5, ?6, ?6, ?7)`,
    ...[RUN, flow, PERSON, subject, event, start, at],
  );
  await run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
       flow_run_id, flow_step) VALUES (?1, ?2, ?3, ?4, 'appointment', ?5, 'queued', ?2, ?6, 'say')`,
    ...[MESSAGE, at, PERSON, kind, subject, RUN],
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

/** A flow switched off as ops do, whoever is in it stopped or let finish. */
async function switchedOff(id: string, stop_them: boolean, now = NOW): Promise<void> {
  expect(await switchFlow(env.DB, { ...ASHA, now, id, on: false, stop_them, others: {} }, createLogger())).toEqual({
    kind: "done",
  });
}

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
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "what it is about has changed" });
  });

  // No flow that a cancelled visit starts is run yet, so what it would say is asked for alone.
  it("says the day of a visit that was cancelled, where its flow starts from one", async () => {
    await aDemo({ status: "cancelled" });
    const own = { id: await passedAboutVisit(), kind: "visit", visitId: VISIT } as const;
    const said = await composeOwnMessage(env.DB, own, {
      personId: PERSON,
      origin: "https://maneman.in",
      written: NOW.toISOString(),
      now: NOW,
    });
    expect(said).toMatchObject({ params: ["Rohit", "Thu 24 Sep", "https://maneman.in/book"] });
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
    await run("UPDATE flows SET is_on = 0");
    await run("UPDATE flow_runs SET ended_at = ?1, outcome = 'done'", NOW.toISOString());
    expect(await changeOwnMessage(env.DB, change, ASHA)).toEqual({ outcome: "changed" });
    await run("UPDATE flows SET is_on = 1");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "no consent to its kind of message" });
    await agreesToLaunches();
    await run("UPDATE outbound_messages SET state = 'queued'");
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "WhatsApp has not passed its words" });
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
    ["they were stopped with its flow", () => switchedOff("next", true)],
    ["its step is off", () => stepAs('"id":"say"', '"id":"say","off":true')],
    ["its flow no longer sends it", () => stepAs('"say"', '"other"')],
    ["the message is not there", () => run("DELETE FROM flow_messages")],
    [
      "its step now sends another message",
      () => run("UPDATE flow_messages SET copied_from = 'credits_expiring_v2', kind = 'visit'"),
    ],
  ])("where %s", async (why, change) => {
    await change();
    expect(await sending()).toMatchObject({ ...SKIPPED, why });
  });

  it("but goes to whoever ops let finish, its flow switched off", async () => {
    await switchedOff("next", false);
    expect((await sending()).state).toBe("sent");
  });

  it("nor to someone stopped by a switch that began before it was written and landed after", async () => {
    await switchedOff("next", true, new Date(NOW.getTime() - 1000));
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "they were stopped with its flow" });
  });

  it("and to whoever is in it anew, its flow having stopped others before", async () => {
    await switchedOff("next", true, new Date(NOW.getTime() - 60_000));
    await run("UPDATE flow_runs SET ended_at = NULL, outcome = NULL");
    expect((await sending()).state).toBe("sent");
  });

  it.each([
    [
      "it was the last of their run",
      () => run("UPDATE flow_runs SET ended_at = ?1, outcome = 'done'", NOW.toISOString()),
    ],
    ["their run was open", () => Promise.resolve()],
  ])("nor once its flow, which stopped them, is on again: %s", async (_what, change) => {
    await change();
    await switchedOff("next", true);
    const on = { ...ASHA, id: "next", on: true, stop_them: false, others: {} };
    expect(await switchFlow(env.DB, on, createLogger())).toEqual({ kind: "done" });
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "they were stopped with its flow" });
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

  it("is not sent to whoever was stopped as its flow went off, as ops' own is not", async () => {
    const id = await reminded({ copied: true });
    await switchedOff("credits", true, FIRST);
    expect(await sending({ id, now: FIRST })).toMatchObject({ ...SKIPPED, why: "they were stopped with its flow" });
  });

  it("goes to someone a fall-off took off the flow since, as the first does", async () => {
    const id = await reminded({ copied: true });
    await run("UPDATE flows SET is_on = 0 WHERE id = 'credits'");
    await run("UPDATE flow_runs SET ended_at = ?1, outcome = 'left'", FIRST.toISOString());
    expect((await sending({ id, now: FIRST })).state).toBe("sent");
  });

  it("is not sent in the first's words where its own are let go", async () => {
    const id = await reminded({ copied: true });
    await run("UPDATE message_wordings SET let_go_at = ?1", NOW.toISOString());
    expect(await sending({ id, now: FIRST })).toMatchObject({ ...SKIPPED, why: "WhatsApp has not passed its words" });
  });

  it("is held to the day its words name, as the first is", async () => {
    await aVisit({ id: VISIT, person_id: PERSON, type: "service", window_start: THURSDAY_NOON, technician_id: "t1" });
    const copy = await copyMessage(env.DB, { from: "visit_reminder_v1", name: "Reminder (copy)" }, ASHA);
    if (copy.outcome !== "copied") throw new Error(copy.outcome);
    await queued(await passed(copy.id), { visit: true, kind: "visit_reminder" });
    expect(await sending()).toMatchObject({ ...SKIPPED, why: "the visit is not tomorrow" });
    await run("UPDATE outbound_messages SET state = 'queued'");
    await run("UPDATE message_wording_texts SET body = replace(body, 'see you tomorrow', 'see you then')");
    const { state, text } = await sending();
    expect(state).toBe("sent");
    expect(text).toContain("see you then");
  });

  it("changes nothing of the first, which goes though its flow was switched off after it was queued", async () => {
    const id = await reminded({ copied: false });
    await run("UPDATE flows SET is_on = 0 WHERE id = 'credits'");
    expect((await sending({ id, now: FIRST })).state).toBe("sent");
  });
});

describe("one about their visit, while a call may hold a wish that we stop", () => {
  const words = {
    en: { text: "Hi {{1}}, how is it going?", labels: [] },
    hi: { text: "नमस्ते {{1}}, कैसा चल रहा है?", labels: [] },
  };
  const sayingNoDay = async () => passed(await added({ ...aboutTheirVisit(), words }));
  const held = () =>
    aCallTo(PERSON, { state: "ended", result: "failed", seconds: 40 }, new Date(NOW.getTime() - 60_000));

  it("goes while the visit is ahead", async () => {
    await aDemo();
    await queued(await sayingNoDay(), { visit: true });
    await held();
    expect(await sending()).toMatchObject({ state: "sent" });
  });

  it.each<readonly [string, boolean, object]>([
    ["no visit of theirs is booked", false, {}],
    [
      "the visit has begun",
      true,
      { status: "in_progress", window_start: new Date(NOW.getTime() - 60_000).toISOString() },
    ],
    ["the visit is done", true, { status: "completed", window_start: new Date(NOW.getTime() - 60_000).toISOString() }],
  ])("is not sent where %s", async (_what, visit, row) => {
    if (visit) await aDemo(row);
    await queued(await sayingNoDay(), { visit });
    await held();
    expect((await sending()).sent).toEqual([]);
  });

  it("waits where no visit of theirs is booked, and goes once the call is read", async () => {
    await queued(await sayingNoDay());
    await held();
    expect(await sending()).toMatchObject({ state: "queued" });
    await run("UPDATE calls SET result = 'done'");
    expect(await sending({ now: new Date(NOW.getTime() + 60 * 60_000) })).toMatchObject({ state: "sent" });
  });
});

describe.each([
  ["ends with it", '"next":"end"}'],
  [
    "goes on two days after the visit",
    '"next":"on"},{"id":"on","kind":"wait","until":{"after":"visit","by":{"days":2}},"next":"end"}',
  ],
])("one that goes until the visit begins, held by a call and let go that day, where its flow %s", (_what, then) => {
  const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);
  /** Held at noon for a visit at one, the call read since, and sent so many minutes on. */
  const letGoAt = async (count: number) => {
    await agreesToLaunches();
    await aDemo({ window_start: minutes(60).toISOString() });
    await queued(await passedPromotional(), { visit: true });
    await run('UPDATE flow_versions SET definition = replace(definition, \'"next":"end"}\', ?1)', then);
    await run("UPDATE flow_runs SET counted_from = ?1, moment_at = ?1", minutes(60).toISOString());
    await aCallTo(PERSON, { state: "ended", result: "failed", seconds: 40 }, minutes(-1));
    expect(await sending()).toMatchObject({ sent: [], state: "queued" });
    await run("UPDATE calls SET result = 'done'");
    return sending({ now: minutes(count) });
  };

  it("goes while it is still to come", async () => {
    expect(await letGoAt(30)).toMatchObject({ state: "sent" });
  });

  it("does not go once its time has come, though nobody has begun it", async () => {
    expect(await letGoAt(120)).toMatchObject({ ...SKIPPED, why: "its step would not go now" });
  });
});
