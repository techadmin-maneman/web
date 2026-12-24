// A message ops wrote in a flow ops made, through to the send (src/domain/flows/still-goes.ts), and held to the day's limit
// of promotional ones (src/domain/flows/promotions.ts). Everyone is made up. NOW is Monday 21 September 2026, 6 pm in
// India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { moveTold } from "../../../src/domain/flows/moving.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { aConsent, aHold, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { ASHA, aboutTheirVisit, added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { FIGURES, minute } from "./timed-pass.ts";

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
const looks = async (now = NOW, figures = FIGURES) => {
  const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures });
  return (await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB))).messages;
};

/** A message of ops' own, its words passed by WhatsApp. */
async function passed(message: Parameters<typeof added>[0]): Promise<string> {
  return passedAs(await added(message));
}
async function passedAs(id: string): Promise<string> {
  await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", id);
  await passAll(id);
  return id;
}

/** A copy of one of the code's, in the same words. */
async function copied(from = "first_check_in_v1"): Promise<string> {
  const copy = await copyMessage(env.DB, { from, name: "How it goes (copy)" }, ASHA);
  if (copy.outcome !== "copied") throw new Error(copy.outcome);
  // The first goes in English alone, and a copy goes only once both languages have passed.
  await run(
    `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
     SELECT wording_id, 'hi', body, takes, buttons, status FROM message_wording_texts t
     WHERE NOT EXISTS (SELECT 1 FROM message_wording_texts o WHERE o.wording_id = t.wording_id AND o.language = 'hi')`,
  );
  return passedAs(copy.id);
}

interface More {
  readonly often?: "every_time" | "anew" | "once_a_person";
  readonly falls?: readonly object[];
  /** The step between the wait and the message. */
  readonly first?: { readonly id: string };
  /** Steps only a fall-off leads to. */
  readonly also?: readonly { readonly id: string }[];
  /** Steps after the message. */
  readonly then?: readonly { readonly id: string }[];
}
/** A flow ops made, on since ten minutes ago, that says `template` at once or the day before the visit. */
async function aFlow(
  id: string,
  events: string | readonly string[],
  template: string,
  waits: "none" | "the day before" = "none",
  { often = "every_time", falls = [], first, then = [], also = [] }: More = {},
) {
  const at = later(-10).toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES (?1, ?1, 90, 1, 0, '{}', ?2, ?2)`,
    ...[id, at],
  );
  const wait = { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: first?.id ?? "say" };
  const steps = [
    ...(waits === "none" ? [] : [wait]),
    ...(first === undefined ? [] : [first]),
    { id: "say", kind: "message", template, goes: "any_time", late: "any", next: then[0]?.id ?? "end" },
    ...then,
    ...also,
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

  it.each([
    ["tomorrow", "कल", 1, "sent", null],
    ["today", "आज", 1, "skipped", "the visit is not today"],
    ["tomorrow", "कल", TOMORROW - 2 * HOUR, "skipped", "the visit is not tomorrow"],
    ["today", "आज", TOMORROW - 2 * HOUR, "sent", null],
  ])("says %s (%s) of a visit only where that is so: %i minutes on, %s", async (en, hi, minute, state, why) => {
    const words = {
      en: { text: `Hi {{1}}, see you ${en}.`, labels: [] },
      hi: { text: `नमस्ते {{1}}, ${hi} मिलते हैं।`, labels: [] },
    };
    await aFlow("ready", "visit_booked", await passed({ ...aboutTheirVisit(), words }), "the day before");
    await booked();
    const [message = ""] = await looks();
    expect(await sent(message, minute)).toMatchObject({ state, why });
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

    // The visit is called off once the message is queued; before the message, the flow asks whether it was.
    it.each(
      (["the code's", "a copy"] as const).flatMap((words) => [
        [words, "ends it where it was", { fact: "visit_cancelled" }, "end", "say"] as const,
        [words, "goes on where it was not", { not: "visit_cancelled" }, "say", "end"] as const,
      ]),
    )("does not go in %s words where the flow asks first, and %s", async (words, _what, when, next, otherwise) => {
      const template = words === "a copy" ? await copied() : "first_check_in_v1";
      const first = { id: "asks", kind: "branch", paths: [{ when: [when], next }], otherwise };
      await aFlow("ready", "visit_booked", template, "the day before", { first });
      await booked();
      const [message = ""] = await looks();
      await calledOff();
      expect(await sent(message, 1)).toMatchObject({ state: "skipped", why: "its visit was called off" });
    });

    it.each(["move_proposed", "technician_running_late"] as const)(
      "does not go where %s started the flow",
      async (event) => {
        await aFlow("ready", event, await passed(aboutTheirVisit()));
        await booked({ first_seen_at: later(-DAY).toISOString() });
        const said = { appointment_id: "v", technician_id: "t1", created_at: later(-1).toISOString() };
        const until = later(TOMORROW).toISOString();
        const asked = {
          date: "2026-09-25",
          window_label: "morning",
          reason: "client_asked",
          proposed_by: "ops@localhost",
        };
        await (event === "move_proposed"
          ? writeRow("move_proposals", { id: "m", ...said, ...asked, expected_start: until, expires_at: until }, {})
          : writeRow(
              "technician_updates",
              { id: "w", ...said, written_at: said.created_at, preset: "running_late" },
              {},
            ));
        const [message = ""] = await looks();
        await calledOff();
        expect(await sent(message, 1)).toMatchObject({ state: "skipped", why: "its visit was called off" });
      },
    );

    const CALLED_OFF = { fact: "visit_cancelled" };
    const STANDS = { not: "visit_cancelled" };
    const check = (id: string, paths: readonly (readonly [object, string])[], otherwise: string) => ({
      ...{ id, kind: "branch", otherwise },
      paths: paths.map(([when, next]) => ({ when: [when], next })),
    });
    // The visit is called off once the message, which is for one that stands, is queued.
    it.each([
      ["asks twice", check("asks", [[CALLED_OFF, "again"]], "again"), [check("again", [[CALLED_OFF, "end"]], "say")]],
      [
        "asks twice, the second time whether it stands",
        check("asks", [[CALLED_OFF, "again"]], "again"),
        [check("again", [[STANDS, "say"]], "end")],
      ],
      [
        "asks something else before whether it stands",
        check(
          "asks",
          [
            [{ not: "own_patch" }, "say"],
            [STANDS, "end"],
          ],
          "end",
        ),
        [],
      ],
    ])("does not go where the flow %s", async (_what, first, also) => {
      await aFlow("ready", "visit_booked", "first_check_in_v1", "the day before", { first, also });
      await booked();
      const [message = ""] = await looks();
      await calledOff();
      expect(await sent(message, 1)).toMatchObject({ state: "skipped", why: "its visit was called off" });
    });

    it("goes by the way the flow has for one that was not left standing", async () => {
      const first = {
        ...{
          id: "asks",
          kind: "branch",
          paths: [{ when: [{ not: "visit_cancelled" }], next: "end" }],
          otherwise: "say",
        },
      };
      await aFlow("ready", "visit_booked", await passed(aboutTheirVisit()), "the day before", { first });
      await booked();
      await calledOff();
      const [message = ""] = await looks();
      expect(await sent(message, 1)).toMatchObject({ state: "sent" });
    });

    it("goes where the flow has a way of its own for it", async () => {
      const falls = [{ id: "off", happens: "visit_called_off", next: "say" }];
      await aFlow("ready", BOOKED_OR_MOVED, await passed(aboutTheirVisit()), "the day before", { falls });
      await booked();
      await calledOff();
      const [message = ""] = await looks();
      expect(await sent(message, 1)).toMatchObject({ state: "sent" });
    });

    it.each([
      ["straight", [], "any"],
      ["by a check", [check("which", [[{ fact: "own_patch" }, "end"]], "sorry")], "any"],
      ["straight, that day only", [], "same_day"],
    ])("goes once by a way out that leads to it %s, with no wait before it", async (_how, checks, late) => {
      const sorry = { id: "sorry", kind: "message", template: await passed(aboutTheirVisit()), goes: "any_time", late };
      const falls = [{ id: "off", happens: "visit_called_off", next: checks[0]?.id ?? "sorry" }];
      const also = [...checks, { ...sorry, next: "end" }];
      await aFlow("ready", "visit_booked", "visit_reminder_v1", "the day before", { falls, also });
      await booked({ window_start: later(TOMORROW + 6 * DAY).toISOString() });
      expect(await looks()).toEqual([]);
      await calledOff();
      await moveTold({ db: env.DB, now: later(3 * DAY), log: createLogger() }, () => Promise.resolve(FIGURES));
      const [message = "", ...others] = await looks(later(3 * DAY));
      expect(others).toEqual([]);
      expect(await looks(later(3 * DAY + 1))).toEqual([]);
      expect(await sent(message, 3 * DAY + 1)).toMatchObject({ state: "sent" });
    });
  });
});

describe("a visit another took the place of, in a flow that says a visit was cancelled", () => {
  const SORRY = {
    id: "sorry",
    kind: "message",
    template: "first_check_in_v1",
    goes: "any_time",
    late: "any",
    next: "end",
  };
  const falls = [{ id: "off", happens: "visit_called_off", next: "called_off" }];
  const also = [
    { id: "called_off", kind: "wait", until: { after: "trigger", by: { minutes: 0 } }, next: "sorry" },
    SORRY,
  ];
  const went = async () =>
    (
      await env.DB.prepare(
        "SELECT flow_step AS step, subject_id AS visit FROM outbound_messages ORDER BY created_at",
      ).all<{ step: string; visit: string }>()
    ).results.map(({ step, visit }) => `${step} ${visit}`);
  const looksAll = async (minutes: number) => {
    await minute(later(minutes));
    await looks(later(minutes));
  };

  it("says nothing of the first, whose run ends, and reminds of the new one", async () => {
    await aFlow("ready", BOOKED_OR_MOVED, "visit_reminder_v1", "the day before", { falls, also });
    await booked({ window_start: later(TOMORROW + DAY).toISOString() });
    await looksAll(0);
    await replaced(TOMORROW + DAY + 2 * HOUR, 30);
    for (const at of [31, 32, 33]) await looksAll(at);
    expect(await went()).toEqual([]);
    await looksAll(DAY);
    expect(await went()).toEqual(["say v-new"]);
    const ends = await env.DB.prepare("SELECT subject_id AS visit, outcome FROM flow_runs ORDER BY started_at").all();
    expect(ends.results).toEqual([
      { visit: "v", outcome: "left" },
      { visit: "v-new", outcome: "done" },
    ]);
  });

  it.each([
    ["takes a person once", BOOKED_OR_MOVED, "once_a_person", 1],
    ["starts by bookings alone", ["visit_booked"], "every_time", 1],
    ["went off with them in it", BOOKED_OR_MOVED, "every_time", 0],
  ] as const)("goes on about the new one in a flow that %s", async (_what, events, often, isOn) => {
    await aFlow("ready", events, "visit_reminder_v1", "the day before", { falls, also, often });
    await booked({ window_start: later(TOMORROW + DAY).toISOString() });
    await looksAll(0);
    await run("UPDATE flows SET is_on = ?1, takes_until = ?2", isOn, isOn === 1 ? null : later(10).toISOString());
    await replaced(TOMORROW + 3 * DAY, 30);
    for (const at of [31, 32, 33, DAY]) await looksAll(at);
    expect(await went()).toEqual([]);
    await looksAll(3 * DAY);
    expect(await went()).toEqual(["say v-new"]);
    const runs = await env.DB.prepare("SELECT subject_id AS visit, outcome FROM flow_runs").all();
    expect(runs.results).toEqual([{ visit: "v-new", outcome: "done" }]);
  });

  it("still says so of one that was cancelled", async () => {
    await aFlow("ready", BOOKED_OR_MOVED, "visit_reminder_v1", "the day before", { falls, also });
    await booked({ window_start: later(TOMORROW + DAY).toISOString() });
    await looksAll(0);
    await run("UPDATE appointments SET status = 'cancelled' WHERE id = 'v'");
    for (const at of [31, 32, 33]) await looksAll(at);
    expect(await went()).toEqual(["sorry v"]);
  });

  it("drops what it had queued of the first, though a visit called off leads to the same step", async () => {
    const same = [{ id: "off", happens: "visit_called_off", next: "say" }];
    await aFlow("ready", BOOKED_OR_MOVED, "first_check_in_v1", "the day before", { falls: same });
    await booked();
    const [message = ""] = await looks();
    await replaced(TOMORROW + 2 * HOUR, 30);
    expect(await sent(message, 31)).toMatchObject({ state: "skipped", why: "its visit was called off" });
  });
});

describe("a reminder of a visit booked days before it goes", () => {
  it.each(["our own", "a copy of it"])("is sent, but not once the visit is moved to another day: %s", async (which) => {
    const template = which === "our own" ? "visit_reminder_v1" : await copied("visit_reminder_v1");
    await aFlow("ready", "visit_booked", template, "the day before");
    const [visit, evening] = [TOMORROW + 6 * DAY, 6 * DAY];
    await booked({ window_start: later(visit).toISOString() });
    expect(await looks()).toEqual([]);
    const [message = ""] = await looks(later(evening));
    expect(await sent(message, evening + 1)).toMatchObject({ state: "sent" });
    await run("UPDATE outbound_messages SET state = 'queued', sent_at = NULL, sending_at = NULL");
    await moved(visit, visit + 2 * DAY, evening + 2);
    expect(await sent(message, evening + 30)).toMatchObject({
      state: "skipped",
      why: "the visit moved off the day this reminder was for",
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

  it("is not again where it was moved away and back past midnight, by a reminder some hours before", async () => {
    // Fourteen hours before it, at ten the evening before; then moved, and moved back an hour past midnight.
    const [evening, midnight] = [TOMORROW - 14 * HOUR, 6 * HOUR];
    const first = { id: "hours", kind: "wait", until: { before: "visit", by: { hours: 14 } }, next: "say" };
    await aFlow("ready", BOOKED_OR_MOVED, "visit_reminder_v1", "the day before", { often: "anew", first });
    await booked();
    expect(await looks()).toEqual([]);
    expect(await looks(later(evening + 1))).toHaveLength(1);
    await moved(TOMORROW, TOMORROW + 3 * DAY, evening + 10);
    expect(await looks(later(evening + 11))).toEqual([]);
    await moved(TOMORROW + 3 * DAY, TOMORROW, midnight + HOUR);
    expect(await looks(later(midnight + HOUR + 1))).toEqual([]);
    await run("UPDATE outbound_messages SET state = 'failed'");
    expect(await looks(later(midnight + HOUR + 2))).toHaveLength(1);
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
    // No hours hold them here, so that the day turns between two looks (./promotion-hours.test.ts has the hours).
    const allDay = { ...FIGURES, promotionTimes: { opens: 0, closes: 24 * HOUR } };
    const looksAt = (minute: number) => looks(later(minute), allDay);
    await aFlow("one", "number_left", await passed(promotional()));
    await aLead(CLIENT, { source: "form", created_at: later(midnight - 6).toISOString() });
    await looksAt(midnight - 5);
    await aFlow("two", "number_left", "own_patch_nudge_v1");
    await looksAt(midnight + 1);
    expect(await written()).toEqual(["flow_message"]);
    // Held, not dropped: the one before may never go, and then this one has its place.
    await run("UPDATE outbound_messages SET state = 'failed'");
    await looksAt(midnight + 2);
    expect(await written()).toEqual(["flow_message", "own_patch_nudge"]);
    await run("DELETE FROM outbound_messages WHERE kind = 'own_patch_nudge'");
    await run("UPDATE outbound_messages SET state = 'sent', sent_at = ?1", later(midnight + 2).toISOString());
    await aFlow("three", "number_left", "own_patch_nudge_v1");
    await looksAt(midnight + 3);
    expect(await written()).toEqual(["flow_message"]);
    // The next day has its own place.
    await aFlow("four", "number_left", "own_patch_nudge_v1");
    await run("UPDATE outbound_messages SET sent_at = ?1", later(midnight - 1).toISOString());
    await looksAt(midnight + 4);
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
