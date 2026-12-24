// A message ops wrote in a flow ops made, through to the send (src/domain/flows/still-goes.ts), and held to the day's limit
// of promotional ones (src/domain/flows/promotions.ts). Everyone is made up. NOW is Monday 21 September 2026, 6 pm in
// India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { aConsent, aHold, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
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

interface More {
  readonly often?: "every_time" | "anew";
  readonly falls?: readonly object[];
  /** Steps after the message. */
  readonly then?: readonly { readonly id: string }[];
}
/** A flow ops made, on since ten minutes ago, that says `template` at once or the day before the visit. */
async function aFlow(
  id: string,
  events: string | readonly string[],
  template: string,
  waits: "none" | "the day before" = "none",
  { often = "every_time", falls = [], then = [] }: More = {},
) {
  const at = later(-10).toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES (?1, ?1, 90, 1, 0, '{}', ?2, ?2)`,
    ...[id, at],
  );
  const wait = { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "say" };
  const steps = [
    ...(waits === "none" ? [] : [wait]),
    { id: "say", kind: "message", template, goes: "any_time", late: "any", next: then[0]?.id ?? "end" },
    ...then,
    { id: "end", kind: "end", outcome: "done" },
  ];
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition) VALUES (?1, 1, ?2, ?2, ?3, ?4)",
    ...[id, at, ENGINE],
    JSON.stringify({
      starts: [events].flat().map((event) => ({ event, often })),
      ...{ only_for: [], leaves: [], steps, falls },
    }),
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

/** The visit is moved, by the client, to so many minutes on. */
async function moved(from: number, to: number, minute: number): Promise<void> {
  const [was_start, now_start] = [later(from).toISOString(), later(to).toISOString()];
  const change = { kind: "moved", notice: "free", was_start, now_start, created_at: later(minute).toISOString() };
  await writeRow(
    "visit_changes",
    { id: `c-${String(minute)}`, appointment_id: "v", person_id: CLIENT, ...change } as const,
    {},
  );
  await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", now_start);
}
/** The same, late and charged: another visit in its place, and the first cancelled. */
async function replaced(to: number, minute: number): Promise<void> {
  const at = later(minute).toISOString();
  await booked({ id: "v-new", window_start: later(to).toISOString(), first_seen_at: at });
  await aHold({
    ...{
      id: "h",
      person_id: CLIENT,
      technician_id: "t1",
      appointment_id: "v-new",
      state: "booked",
      move_kind: "replace",
    },
  });
  const change = {
    kind: "replaced",
    notice: "late",
    was_start: later(TOMORROW).toISOString(),
    created_at: at,
  } as const;
  await writeRow("visit_changes", { id: "r", appointment_id: "v", person_id: CLIENT, hold_id: "h", ...change }, {});
  await run("UPDATE appointments SET status = 'cancelled' WHERE id = 'v'");
}
const BOOKED_OR_MOVED = ["visit_booked", "visit_moved"];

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

  it("goes once where the visit is moved again before the first has gone", async () => {
    await aFlow("news", "visit_moved", await passed(aboutTheirVisit()), "none", { often: "anew" });
    await booked({ first_seen_at: later(-DAY).toISOString() });
    await moved(TOMORROW, TOMORROW + DAY, -1);
    const [first = ""] = await looks();
    await moved(TOMORROW + DAY, TOMORROW + 5 * DAY, 10);
    const [second = ""] = await looks(later(11));
    expect(await sent(first, HOUR)).toMatchObject({ state: "skipped", why: "a later one says it" });
    expect(await sent(second, HOUR)).toMatchObject({ state: "sent", text: expect.stringMatching(/27 Sep/) as string });
  });

  describe("about a visit called off since", () => {
    const calledOff = () => run("UPDATE appointments SET status = 'cancelled' WHERE id = 'v'");

    it("does not go where nothing in the flow asks of that", async () => {
      await aFlow("ready", BOOKED_OR_MOVED, await passed(aboutTheirVisit()), "the day before");
      await booked();
      await calledOff();
      const [message = ""] = await looks();
      expect(await sent(message, 1)).toMatchObject({ state: "skipped", why: "its visit was called off" });
    });

    const asks = (when: object) => [
      { id: "asks", kind: "branch", paths: [{ when: [when], next: "end" }], otherwise: "end" },
    ];
    it.each([
      ["asks of it only once it has said it", "visit_booked", { fact: "visit_cancelled" }],
      ["asks what started it", ["visit_booked", "visit_cancelled"], { event: "visit_cancelled" }],
    ] as const)("does not go where the flow %s", async (_what, event, when) => {
      await aFlow("ready", event, await passed(aboutTheirVisit()), "the day before", { then: asks(when) });
      await booked();
      await calledOff();
      const [message = ""] = await looks();
      expect(await sent(message, 1)).toMatchObject({ state: "skipped", why: "its visit was called off" });
    });

    it("does not go in the code's words either", async () => {
      await aFlow("ready", BOOKED_OR_MOVED, "first_check_in_v1", "the day before");
      await booked();
      const [message = ""] = await looks();
      await calledOff();
      expect(await sent(message, 1)).toMatchObject({ state: "skipped" });
    });

    it("goes where the flow has a way of its own for it", async () => {
      const falls = [{ id: "off", happens: "visit_called_off", next: "say" }];
      await aFlow("ready", BOOKED_OR_MOVED, await passed(aboutTheirVisit()), "the day before", { falls });
      await booked();
      await calledOff();
      const [message = ""] = await looks();
      expect(await sent(message, 1)).toMatchObject({ state: "sent" });
    });
  });
});

describe("a visit moved within its day, once a flow ops made has reminded of it", () => {
  const reminds = async (words: "ops' own" | "our reminder's") => {
    const template = words === "ops' own" ? await passed(aboutTheirVisit()) : "visit_reminder_v1";
    await aFlow("ready", BOOKED_OR_MOVED, template, "the day before", { often: "anew" });
    await booked();
    expect(await looks()).toHaveLength(1);
  };
  const WORDS = ["ops' own", "our reminder's"] as const;

  it.each(WORDS)("is not reminded of again, in %s words", async (words) => {
    await reminds(words);
    const at = later(1).toISOString();
    await run("UPDATE outbound_messages SET state = 'sent', sent_at = ?1, delivered_at = ?1", at);
    await moved(TOMORROW, TOMORROW + 2 * HOUR, 30);
    expect(await looks(later(31))).toEqual([]);
    expect(await looks(later(40))).toEqual([]);
  });

  it.each(WORDS)("is not where another visit took its place, by this flow or another, in %s words", async (words) => {
    await reminds(words);
    const at = later(1).toISOString();
    await run("UPDATE outbound_messages SET state = 'sent', sent_at = ?1, delivered_at = ?1", at);
    await replaced(TOMORROW + 2 * HOUR, 30);
    // Another that is on takes the new one alone; ours is off by then, or both are on.
    await aFlow("other", "visit_moved", "visit_reminder_v1", "the day before");
    if (words === "ops' own") await run("UPDATE flows SET is_on = 0, takes_until = ?1 WHERE id = 'ready'", at);
    expect(await looks(later(31))).toEqual([]);
    expect(await looks(later(40))).toEqual([]);
  });

  it.each(WORDS)("is reminded of once where two runs of the flow have it, in %s words", async (words) => {
    const template = words === "ops' own" ? await passed(aboutTheirVisit()) : "visit_reminder_v1";
    await aFlow("ready", BOOKED_OR_MOVED, template, "the day before");
    await booked({ window_start: later(TOMORROW + DAY).toISOString() });
    expect(await looks()).toEqual([]);
    await moved(TOMORROW + DAY, TOMORROW, 1);
    expect(await looks(later(2))).toHaveLength(1);
    expect(await looks(later(3))).toEqual([]);
    const at = later(4).toISOString();
    await run("UPDATE outbound_messages SET state = 'sent', sent_at = ?1, delivered_at = ?1", at);
    expect(await looks(later(5))).toEqual([]);
    const open = await env.DB.prepare("SELECT COUNT(*) AS runs, SUM(ended_at IS NULL) AS open FROM flow_runs").first();
    expect(open).toEqual({ runs: 2, open: 0 });
  });

  it.each(WORDS)("is where the first was refused, and not before that is known, in %s words", async (words) => {
    await reminds(words);
    await moved(TOMORROW, TOMORROW + 2 * HOUR, 30);
    expect(await looks(later(31))).toEqual([]);
    await run("UPDATE outbound_messages SET state = 'failed'");
    expect(await looks(later(32))).toHaveLength(1);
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

  it("counts one still waiting from the day before, and the day it went as its day", async () => {
    const midnight = 6 * HOUR;
    await aFlow("one", "number_left", await passed(promotional()));
    await aLead(CLIENT, { source: "form", created_at: later(midnight - 6).toISOString() });
    await looks(later(midnight - 5));
    await aFlow("two", "number_left", "own_patch_nudge_v1");
    await looks(later(midnight + 1));
    expect(await written()).toEqual(["flow_message"]);
    // Held, not dropped: the one before may never go, and then this one has its place.
    await run("UPDATE outbound_messages SET state = 'failed'");
    await looks(later(midnight + 2));
    expect(await written()).toEqual(["flow_message", "own_patch_nudge"]);
    await run("DELETE FROM outbound_messages WHERE kind = 'own_patch_nudge'");
    await run("UPDATE outbound_messages SET state = 'sent', sent_at = ?1", later(midnight + 2).toISOString());
    await aFlow("three", "number_left", "own_patch_nudge_v1");
    await looks(later(midnight + 3));
    expect(await written()).toEqual(["flow_message"]);
    // The next day has its own place.
    await aFlow("four", "number_left", "own_patch_nudge_v1");
    await run("UPDATE outbound_messages SET sent_at = ?1", later(midnight - 1).toISOString());
    await looks(later(midnight + 4));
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
