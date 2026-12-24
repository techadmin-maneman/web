// A message ops wrote in a flow ops made, through to the send (src/domain/flows/still-goes.ts), and held to the day's limit
// of promotional ones (src/domain/messages/promotions.ts). Everyone is made up. NOW is Monday 21 September 2026, 6 pm in
// India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { aboutTheirVisit, added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { FIGURES } from "./timed-pass.ts";

const NOW = new Date("2026-09-21T12:30:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const HOUR = 60;
const DAY = 24 * HOUR;
/** Noon the next day. */
const TOMORROW = 18 * HOUR;
const CLIENT = "asha";

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const looks = async (now = NOW) => {
  const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
  return (await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB))).messages;
};

/** A message of ops' own, its words passed by WhatsApp. */
async function passed(message: Parameters<typeof added>[0]): Promise<string> {
  const id = await added(message);
  await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", id);
  await passAll(id);
  return id;
}

/** A flow ops made, on since ten minutes ago, that says `template` at once or the day before the visit. */
async function aFlow(id: string, event: string, template: string, waits: "none" | "the day before" = "none") {
  const at = later(-10).toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES (?1, ?1, 90, 1, 0, '{}', ?2, ?2)`,
    ...[id, at],
  );
  const wait = { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "say" };
  const steps = [
    ...(waits === "none" ? [] : [wait]),
    { id: "say", kind: "message", template, goes: "any_time", late: "any", next: "end" },
    { id: "end", kind: "end", outcome: "done" },
  ];
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition) VALUES (?1, 1, ?2, ?2, ?3, ?4)",
    ...[id, at, ENGINE],
    JSON.stringify({ starts: [{ event, often: "every_time" }], only_for: [], leaves: [], steps, falls: [] }),
  );
}

/** What becomes of a queued message as it is sent. */
async function sent(id: string, minute: number) {
  const deps = fakeDependencies({
    now: () => later(minute),
    messaging: {
      send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" }),
      connection: () => Promise.resolve({ open: true }),
    },
  });
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
  await sendMessage({ db: env.DB, config: config({ msg91 }), deps, log, messageId: id });
  return env.DB.prepare("SELECT state, last_error AS why, text FROM outbound_messages WHERE id = ?1").bind(id).first();
}

const booked = (row: object = {}) =>
  aVisit({
    ...{ id: "v", person_id: CLIENT, technician_id: "t1", type: "service" },
    ...{ window_start: later(TOMORROW).toISOString(), first_seen_at: later(-1).toISOString(), ...row },
  });

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: CLIENT, mobile_e164: "+919810000001" });
  await aConsent(CLIENT);
  await aConsent(CLIENT, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
});

describe("a message ops wrote, in a flow ops made", () => {
  it("is sent, and names the day of the visit whose cancelling started the flow", async () => {
    await aFlow("sorry", "visit_cancelled", await passed(aboutTheirVisit()));
    await booked({ status: "cancelled", first_seen_at: later(-DAY).toISOString() });
    const change = { kind: "cancelled", notice: "free", created_at: later(-1).toISOString() };
    const was_start = later(TOMORROW).toISOString();
    await writeRow("visit_changes", { id: "c", appointment_id: "v", person_id: CLIENT, was_start, ...change }, {});
    const [message = ""] = await looks();
    expect(await sent(message, 1)).toEqual({
      state: "sent",
      why: null,
      text: expect.stringMatching(/22 Sep/) as string,
    });
  });

  it("is sent the day before a visit that stands, and held once that is moved to a later one", async () => {
    await aFlow("ready", "visit_booked", await passed(aboutTheirVisit()), "the day before");
    await booked();
    await aPerson({ id: "rohit", mobile_e164: "+919810000002" });
    await aConsent("rohit");
    await booked({ id: "v2", person_id: "rohit" });
    const messages = await looks();
    expect(messages).toHaveLength(2);
    await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v2'", later(TOMORROW + 7 * DAY).toISOString());
    const answers = await Promise.all(messages.map((message) => sent(message, 1)));
    expect(answers.map((answer) => answer?.state).toSorted()).toEqual(["sent", "skipped"]);
    const of = await env.DB.prepare(
      "SELECT person_id AS who, last_error AS why FROM outbound_messages WHERE state = 'skipped'",
    ).first();
    expect(of).toEqual({ who: "rohit", why: "its step would not go now" });
  });
});

describe("the day's limit of promotional messages", () => {
  const leaves = () => aLead(CLIENT, { source: "form", created_at: later(-1).toISOString() });
  const written = async () =>
    (
      await env.DB.prepare("SELECT kind FROM outbound_messages ORDER BY created_at, kind").all<{ kind: string }>()
    ).results.map(({ kind }) => kind);

  it("holds one ops wrote as it holds the code's, in one look and at the next", async () => {
    await aFlow("one", "number_left", await passed(promotional()));
    await aFlow("two", "number_left", await passed(promotional({ name: "Another day" })));
    await leaves();
    await looks();
    expect(await written()).toEqual(["flow_message"]);
    await aFlow("three", "number_left", "own_patch_nudge_v1");
    await looks(later(1));
    expect(await written()).toEqual(["flow_message"]);
    // Nothing of it went, so the next has the day's place.
    await run("UPDATE outbound_messages SET state = 'skipped'");
    await aFlow("four", "number_left", "own_patch_nudge_v1");
    await looks(later(2));
    expect(await written()).toEqual(["flow_message", "own_patch_nudge"]);
  });

  it("is not reached by one ops wrote about a visit", async () => {
    const plain = {
      en: { labels: [], text: "Hi {{1}}, a line from the team at Mane Man." },
      hi: { labels: [], text: "नमस्ते {{1}}, मैन मैन की टीम से एक संदेश।" },
    };
    await aFlow("one", "number_left", await passed({ ...promotional(), kind: "visit", words: plain }));
    await aFlow("two", "number_left", await passed(promotional()));
    await leaves();
    await looks();
    await looks(later(1));
    expect(await written()).toEqual(["flow_message", "flow_message"]);
  });
});
