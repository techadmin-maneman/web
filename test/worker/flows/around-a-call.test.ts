// What stands around a flow's call that rings nobody (src/domain/calls/ending-calls.ts, src/domain/flows/promotion-hours.ts):
// a promotional message behind one that ended with the day's hours goes at the next opening, one ahead of a call past its
// time holds up no reminder, a visit moved since is called about anew, and hours set wrong for a minute end nothing.
// The visit is made up; the days are of September 2026, on the clock in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { allSources, madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { moveAll, moveTold } from "../../../src/domain/flows/moving.ts";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { ENGINE, type FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { LIMITS, run } from "../calls/someone-to-call.ts";
import { LINES, type Line } from "../calls/two-providers.ts";
import { aChat, aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { ASHA, aboutTheirVisit, added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { FIGURES, passOf as timedPass } from "./timed-pass.ts";

const on = (day: number, time: string) => new Date(`2026-09-${String(day).padStart(2, "0")}T${time}:00+05:30`);
const PERSON = "asha";
let line: Line;
/** The hours ops set for the calls, in minutes past midnight. */
let set = LIMITS;
/** The hours ops set for promotional messages. */
let promotionTimes = PROMOTION_TIMES;

const CALL = {
  ...{ id: "ring", kind: "call", script: { en: "Hello from Mane Man", hi: "" }, asks: [], tries: 2, hours_apart: 2 },
  ...{ hours: { from: 9, to: 21 }, longest: { hours: 24 }, if_none: "theirs", next: "theirs" },
} as const satisfies FlowStep;
const say = (template: string, more: object = {}): FlowStep => ({
  id: "theirs",
  kind: "message",
  template,
  goes: "any_time",
  late: "any",
  next: "end",
  ...more,
});
/** The evening before the visit, at 7 pm, then the call. */
const EVE: FlowStep = {
  ...{ id: "eve", kind: "wait", next: "ring" },
  until: { before: "visit", by: { days: 1 }, at: "19:00" },
};

const passAt = (now: Date) =>
  passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: { ...FIGURES, promotionTimes } });
const servesCalls = (now: Date, sources: readonly Source[]) =>
  serveCalls(env.DB, () => Promise.resolve(passAt(now)), sources, {
    ...{ provider: line.provider, settings: { allowlist: [] }, requestId: "calls" },
    ...{ limits: () => Promise.resolve(set), budget: createCallBudget(40) },
  });

/** A minute as the cron has it, each time given. */
async function minutes(...all: Date[]): Promise<void> {
  for (const now of all) {
    await moveTold({ db: env.DB, now, log }, () => Promise.resolve({ ...FIGURES, promotionTimes }));
    const sources = await madeSources(env.DB);
    await serveMadeFlows(env.DB, () => Promise.resolve(passAt(now)), sources);
    await servesCalls(now, sources);
  }
}

async function setHours(opens: number, closes: number): Promise<void> {
  set = { ...LIMITS, opens, closes };
  const at = on(1, "12:00").toISOString();
  await run("DELETE FROM ops_settings WHERE name = 'call_hours'");
  await run(
    "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('call_hours', ?1, 'neha@example.com', ?2)",
    JSON.stringify({ opens, closes }),
    at,
  );
}

/** A flow ops made for each visit booked, with these steps. */
const flowOf = (...steps: FlowStep[]) => flowFrom("visit_booked", ...steps);
async function flowFrom(event: string, ...steps: FlowStep[]): Promise<void> {
  const at = on(1, "08:00").toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES ('ready', 'Ready', 90, 1, 0, '{}', ?1, ?1)`,
    at,
  );
  const definition = {
    ...{ starts: [{ event, often: "every_time" }], only_for: [], leaves: [], falls: [] },
    steps: [...steps, { id: "end", kind: "end", outcome: "done" }],
  };
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition) VALUES ('ready', 1, ?1, ?1, ?2, ?3)",
    ...[at, ENGINE, JSON.stringify(definition)],
  );
}

const booked = (at: Date, visit: Date) =>
  aVisit({
    ...{ id: "v", person_id: PERSON, technician_id: "t1", type: "service" },
    ...{ window_start: visit.toISOString(), first_seen_at: at.toISOString() },
  });
const moved = (to: Date) => run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", to.toISOString());
const proved = () => {
  const at = on(1, "12:00").toISOString();
  return aLead(PERSON, { created_at: at, number_proved_at: at });
};
const answersNobody = () => {
  line.ends(line.asked.at(-1)?.reference ?? "", { result: "no_answer" });
};
const passed = async (id: Promise<string>): Promise<string> => {
  const message = await id;
  await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", message);
  await passAll(message);
  return message;
};

/** Each message written, by its step and the minute, in India. */
async function sent(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT flow_step || ' ' || strftime('%d %H:%M', created_at, '+330 minutes') AS sent FROM outbound_messages
     ORDER BY created_at, flow_step`,
  ).all<{ sent: string }>();
  return results.map((row) => row.sent);
}
/** What becomes of the one message written, as the queue sends it then. */
async function sentAt(now: Date) {
  const messaging = {
    send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" } as const),
    connection: () => Promise.resolve({ open: true } as const),
  };
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
  const messageId = (await env.DB.prepare("SELECT id FROM outbound_messages").first<string>("id")) ?? "";
  const deps = fakeDependencies({ now: () => now, messaging });
  await sendMessage({ db: env.DB, config: config({ msg91 }), deps, log, messageId });
  return env.DB.prepare("SELECT state, last_error AS why FROM outbound_messages").first();
}
/** Ops' own hours for promotions, as each pass here is given them and as the sender reads them. */
async function opsSet(times: typeof promotionTimes) {
  promotionTimes = times;
  await run(
    "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('promotion_hours', ?1, 'neha@example.com', ?2)",
    ...[JSON.stringify(times), on(1, "12:00").toISOString()],
  );
}
const SENT = { state: "sent", why: null };
const TOO_LATE = { state: "skipped", why: "its step would not go now" };
const step = () => env.DB.prepare("SELECT state, result FROM flow_steps_done WHERE step = 'ring'").first();

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  line = LINES[0][1]();
  set = LIMITS;
  promotionTimes = PROMOTION_TIMES;
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000001" });
  await aConsent(PERSON);
  const at = on(1, "12:00").toISOString();
  await aConsent(PERSON, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1", created_at: at });
});

describe("a promotional message that goes that day only", () => {
  it("goes at the next opening where the call before it rang nobody until the day's hours were over", async () => {
    // Their number is not proved, and nobody says whether to call it.
    await flowOf(EVE, CALL, say(await passed(added(promotional())), { late: "same_day" }));
    await booked(on(21, "10:00"), on(24, "17:00"));
    await minutes(on(21, "10:01"), on(23, "19:00"), on(23, "20:59"), on(23, "21:00"), on(23, "21:01"));
    expect(await sent()).toEqual([]);
    await minutes(on(24, "08:59"), on(24, "09:00"), on(24, "09:01"));
    expect(await sent()).toEqual(["theirs 24 09:00"]);
  });

  it("goes that evening where the call was over within the hours, and not the next day", async () => {
    await proved();
    await flowOf(EVE, CALL, say(await passed(added(promotional())), { late: "same_day" }));
    await booked(on(21, "10:00"), on(24, "17:00"));
    await minutes(on(21, "10:01"), on(23, "19:00"), on(23, "19:01"));
    answersNobody();
    await minutes(on(23, "19:03"), on(23, "19:04"), on(23, "19:05"));
    expect(await sent()).toEqual([expect.stringMatching(/^theirs 23 19:0[345]$/)]);
  });

  it("is not sent where nothing was looked at until that next day was over too", async () => {
    await flowOf(EVE, CALL, say(await passed(added(promotional())), { late: "same_day" }));
    await booked(on(21, "10:00"), on(28, "17:00"));
    await minutes(on(21, "10:01"), on(27, "19:00"), on(27, "21:01"), on(29, "09:00"));
    expect(await sent()).toEqual([]);
  });

  it("goes at the next opening after a wait whose time comes once the hours are over", async () => {
    const until = { before: "visit", by: { days: 1 }, at: "21:30" } as const;
    const theirs = say(await passed(added(promotional())), { late: "same_day" });
    await flowOf({ id: "eve", kind: "wait", until, next: "theirs" }, theirs);
    await booked(on(21, "10:00"), on(24, "17:00"));
    await minutes(on(21, "10:01"), on(23, "21:30"), on(23, "21:31"), on(24, "09:00"));
    expect(await sent()).toEqual(["theirs 24 09:00"]);
  });
});

describe("a promotional message for that day only, written at the next opening", () => {
  const goesOnly = async () => say(await passed(added(promotional())), { late: "same_day" });
  const WRITTEN = {
    "behind a call that rang nobody until the hours were over": async () => {
      await flowOf(EVE, CALL, await goesOnly());
      await booked(on(21, "10:00"), on(24, "17:00"));
      await minutes(on(21, "10:01"), on(23, "19:00"), on(23, "21:00"), on(23, "21:01"), on(24, "09:00"));
    },
    "after a wait that ends once they are over": async () => {
      const until = { before: "visit", by: { days: 1 }, at: "21:30" } as const;
      await flowOf({ id: "eve", kind: "wait", until, next: "theirs" }, await goesOnly());
      await booked(on(21, "10:00"), on(24, "17:00"));
      await minutes(on(21, "10:01"), on(23, "21:30"), on(24, "09:00"));
    },
    "after a reminder hour that comes once they are over": async () => {
      await opsSet({ opens: 540, closes: 1020 });
      const until = { before: "visit", by: { days: 1 }, at: "10:00" } as const;
      const theirs = { ...(await goesOnly()), goes: "from_reminder_hour" } as FlowStep;
      await flowOf({ id: "eve", kind: "wait", until, next: "theirs" }, theirs);
      await booked(on(21, "10:00"), on(24, "17:00"));
      await minutes(on(21, "10:01"), on(23, "10:00"), on(23, "18:00"), on(24, "09:00"));
    },
  };
  describe.each(Object.entries(WRITTEN))("%s", (_when, write) => {
    it.each([
      ["reaches them that morning", on(24, "09:00"), SENT],
      ["reaches them where it is tried again that day", on(24, "16:00"), SENT],
      ["is let go the day after that", on(25, "09:00"), TOO_LATE],
    ])("%s", async (_what, at, comesTo) => {
      await write();
      expect(await sent()).toEqual(["theirs 24 09:00"]);
      expect(await sentAt(at)).toEqual(comesTo);
    });
  });
});

describe("a promotional message for that day only, whose visit comes before it can go the day after", () => {
  const eveAt = (at: string): FlowStep => ({
    ...{ id: "eve", kind: "wait", next: "theirs" },
    until: { before: "visit", by: { days: 1 }, at },
  });
  const theirs = async (goes: string) =>
    ({ ...say(await passed(added(promotional())), { late: "same_day" }), goes }) as FlowStep;
  const looks = (...times: string[]) =>
    minutes(on(21, "10:01"), on(23, "19:00"), on(23, "21:00"), ...times.map((time) => on(24, time)));

  it.each([
    ["from the reminder hour, after a visit at five", "17:00", "from_reminder_hour", []],
    ["from the reminder hour, as a visit begins", "18:00", "from_reminder_hour", []],
    ["from the reminder hour, before a visit at seven", "19:00", "from_reminder_hour", ["theirs 24 18:00"]],
    ["as the hours open, as a visit begins", "09:00", "any_time", []],
    ["as the hours open, before a visit at ten", "10:00", "any_time", ["theirs 24 09:00"]],
  ])("goes only ahead of it: %s", async (_which, visit, goes, written) => {
    await flowOf(eveAt("21:00"), await theirs(goes));
    await booked(on(21, "10:00"), on(24, visit));
    await looks("09:00", "18:00", "20:00");
    expect(await sent()).toEqual(written);
  });

  it.each([
    ["17:00", []],
    ["19:00", ["theirs 24 18:00"]],
  ])("goes only ahead of it behind a call nobody took, the visit at %s", async (visit, written) => {
    await flowOf(EVE, CALL, await theirs("from_reminder_hour"));
    await booked(on(21, "10:00"), on(24, visit));
    await looks("09:00", "18:00", "20:00");
    expect(await sent()).toEqual(written);
  });

  it.each([
    ["is sent while the visit is still to come", "11:59", SENT],
    ["is let go once it has begun, though written before", "12:00", TOO_LATE],
  ])("%s", async (_what, at, comesTo) => {
    await flowOf(eveAt("21:00"), await theirs("any_time"));
    await booked(on(21, "10:00"), on(24, "12:00"));
    await looks("09:00");
    expect(await sent()).toEqual(["theirs 24 09:00"]);
    expect(await sentAt(on(24, at))).toEqual(comesTo);
  });
});

describe("a promotional message for that day only, carried to the day after in a flow about another day", () => {
  /** A run of theirs of a flow of ops' own, by the day it is about: what was called off, or is due or ends, on the 24th. */
  const about = async (event: string, [kind, id]: readonly [string, string], counted: Date, moment = counted) => {
    await run(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at, started_at)
       VALUES ('r1', 'ready', 1, ?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
      ...[PERSON, kind, id, event, counted.toISOString(), moment.toISOString()],
    );
  };
  const theirs = async (goes: string, en: string, hi = en) => {
    const words = promotional().words;
    const said = {
      en: { ...words.en, text: `Hi {{1}}, ${en}.\nPick a day: {{3}}` },
      hi: { labels: words.hi?.labels ?? [], text: `नमस्ते {{1}}, ${hi}।\nदिन चुनें: {{3}}` },
    };
    const message = await passed(added({ ...promotional(), words: said }));
    return { ...say(message, { late: "same_day" }), goes } as FlowStep;
  };
  const hourOn = (step: string): FlowStep => ({
    ...{ id: "eve", kind: "wait", next: step },
    until: { after: "trigger", by: { hours: 1 } },
  });
  const calledOff = async (visit: string, step: FlowStep) => {
    await flowFrom("visit_cancelled", hourOn("theirs"), step);
    await aVisit({
      ...{ id: "v", person_id: PERSON, type: "service", status: "cancelled" },
      ...{ window_start: on(24, visit).toISOString() },
    });
    await about("visit_cancelled", ["appointment", "v"], on(23, "20:30"));
    await minutes(on(23, "21:30"), on(24, "09:00"), on(24, "18:00"));
  };
  const LATE_FOR_ITS_WORDS = { state: "skipped", why: "it fell due the day before" };

  it.each([
    ["08:30", "any_time", "09:00"],
    ["11:00", "any_time", "09:00"],
    ["17:00", "from_reminder_hour", "18:00"],
    ["19:00", "from_reminder_hour", "18:00"],
  ])("goes about a visit called off that was at %s, as it never begins, %s", async (visit, goes, at) => {
    await calledOff(visit, await theirs(goes, "sorry this one is off", "यह विज़िट नहीं होगी"));
    expect(await sent()).toEqual([`theirs 24 ${at}`]);
    expect(await sentAt(on(24, at))).toEqual(SENT);
  });

  const DAYS = {
    "of free visits that end": async (step: FlowStep, day: number) => {
      const until = { before: "credits_end", by: { days: 24 - day }, at: "21:00" } as const;
      await flowFrom("credits_ending", { id: "eve", kind: "wait", until, next: "theirs" }, step);
      await about("credits_ending", ["credit_ledger", "c1"], on(24, "23:59"), on(20, "10:00"));
    },
    "of a service due": async (step: FlowStep, day: number) => {
      const until = { before: "service_due", by: { days: 24 - day }, at: "21:00" } as const;
      await flowFrom("service_due", { id: "eve", kind: "wait", until, next: "theirs" }, step);
      // Thirty days on, it is due on the 24th.
      const done = new Date("2026-08-25T10:00:00+05:30").toISOString();
      const visit = { id: "v", person_id: PERSON, type: "service", status: "completed" };
      await aVisit({ ...visit, window_start: done, synced_at: done });
      await about("service_due", ["appointment", "v"], new Date(done), on(20, "10:00"));
    },
  };
  describe.each(Object.entries(DAYS))("%s", (_of, start) => {
    it.each([
      ["en", "it is tomorrow", LATE_FOR_ITS_WORDS],
      ["hi", "it is tomorrow", LATE_FOR_ITS_WORDS],
      ["en", "it is soon", SENT],
      ["hi", "it is soon", SENT],
      ["en", "it is today", SENT],
    ])("in %s, the evening before, says no day the wait made untrue: %s", async (language, words, comesTo) => {
      await aChat({ mobile_e164: "+919810000001", language, last_inbound_at: on(23, "12:00").toISOString() });
      const hindi = words.includes("tomorrow") ? "कल है" : "पास है";
      await start(await theirs("any_time", words, hindi), 23);
      await minutes(on(23, "21:00"), on(24, "09:00"));
      expect(await sent()).toEqual(["theirs 24 09:00"]);
      expect(await sentAt(on(24, "09:00"))).toEqual(comesTo);
    });
  });

  /** A message whose words in one language are these, and in the other name no time. */
  const inTheirs = (language: string, words: string) =>
    language === "hi" ? theirs("any_time", "see you", words) : theirs("any_time", words, "मिलते हैं");

  /** Free visits that end on the 24th, by the evening it falls due on and the evening or morning it goes. */
  it.each([
    ["en", 22, "21:00", "they end in 2 days", LATE_FOR_ITS_WORDS],
    ["en", 22, "21:00", "they end the day after tomorrow", LATE_FOR_ITS_WORDS],
    ["en", 22, "21:00", "last 2 days to use them", LATE_FOR_ITS_WORDS],
    ["en", 22, "21:00", "use them within *2 days*", LATE_FOR_ITS_WORDS],
    ["en", 22, "21:00", "offer 1 - 2 days left", LATE_FOR_ITS_WORDS],
    ["en", 22, "21:00", "they end in forty-eight hours", LATE_FOR_ITS_WORDS],
    ["en", 22, "21:00", "we'd love to see you, 2 are left", SENT],
    ["en", 23, "21:00", "feel confident all day", SENT],
    ["en", 22, "21:00", "we reply in 3 days", SENT],
    ["en", 22, "20:00", "they end in 2 days", SENT],
    ["hi", 22, "21:00", "दो दिन में खत्म", LATE_FOR_ITS_WORDS],
    ["hi", 22, "21:00", "परसों खत्म", LATE_FOR_ITS_WORDS],
    ["hi", 22, "21:00", "सिर्फ़ दो दिन", LATE_FOR_ITS_WORDS],
    ["hi", 22, "21:00", "कुछ दिन में खत्म", SENT],
    ["hi", 22, "20:00", "परसों खत्म", SENT],
  ])(
    "in %s, due on the %i at %s, counts no days the wait made untrue: %s",
    async (language, day, due, words, comesTo) => {
      await aChat({ mobile_e164: "+919810000001", language, last_inbound_at: on(day, "12:00").toISOString() });
      const until = { before: "credits_end", by: { days: 24 - day }, at: due } as const;
      await flowFrom(
        "credits_ending",
        { id: "eve", kind: "wait", until, next: "theirs" },
        await inTheirs(language, words),
      );
      await about("credits_ending", ["credit_ledger", "c1"], on(24, "23:59"), on(20, "10:00"));
      await minutes(on(day, due), on(day + 1, "09:00"));
      const at = due === "20:00" ? on(day, due) : on(day + 1, "09:00");
      expect(await sent()).toHaveLength(1);
      expect(await sentAt(at)).toEqual(comesTo);
    },
  );

  it.each([
    ["en", "21:00", "two days ago we met", LATE_FOR_ITS_WORDS],
    ["en", "21:00", "it is day 2 of your new look", LATE_FOR_ITS_WORDS],
    ["en", "20:00", "two days ago we met", SENT],
    ["hi", "21:00", "दो दिन पहले हम मिले", LATE_FOR_ITS_WORDS],
    ["hi", "20:00", "दो दिन पहले हम मिले", SENT],
  ])("in %s, two days after a visit at %s: %s", async (language, due, words, comesTo) => {
    await aChat({ mobile_e164: "+919810000001", language, last_inbound_at: on(23, "12:00").toISOString() });
    const until = { after: "visit", by: { days: 2 }, at: due } as const;
    await flowOf({ id: "eve", kind: "wait", until, next: "theirs" }, await inTheirs(language, words));
    await booked(on(20, "10:00"), on(21, "12:00"));
    await minutes(on(20, "10:01"), on(23, due), on(24, "09:00"));
    expect(await sent()).toHaveLength(1);
    expect(await sentAt(due === "20:00" ? on(23, due) : on(24, "09:00"))).toEqual(comesTo);
  });

  /** A copy of one of ours, in words of ops' own, passed in both languages. */
  const copied = async (from: string, words: string) => {
    const copy = await copyMessage(env.DB, { from, name: "A copy" }, ASHA);
    if (copy.outcome !== "copied") throw new Error(copy.outcome);
    await run(
      `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
       SELECT wording_id, 'hi', body, takes, buttons, status FROM message_wording_texts t
       WHERE NOT EXISTS (SELECT 1 FROM message_wording_texts o WHERE o.wording_id = t.wording_id AND o.language = 'hi')`,
    );
    await run("UPDATE message_wording_texts SET body = body || ?1", ` ${words}`);
    return { ...say(await passed(Promise.resolve(copy.id)), { late: "same_day" }) };
  };
  const eveAt = (at: string): FlowStep => ({
    ...{ id: "eve", kind: "wait", next: "theirs" },
    until: { before: "visit", by: { days: 1 }, at },
  });
  describe.each(["fit_nudge_v1", "referral_nudge_v1", "review_request_v1"])("in a copy of %s", (from) => {
    it.each([
      ["says no tomorrow on the day of the visit", "21:00", "It is tomorrow.", on(24, "09:00"), LATE_FOR_ITS_WORDS],
      ["goes the next morning with no day in its words", "21:00", "See you.", on(24, "09:00"), SENT],
      ["does not go once the visit has begun", "21:00", "See you.", on(24, "12:01"), TOO_LATE],
      ["says tomorrow the evening before", "20:00", "It is tomorrow.", on(23, "20:00"), SENT],
      [
        "counts no day to go on the day of the visit",
        "21:00",
        "A day until we meet.",
        on(24, "09:00"),
        LATE_FOR_ITS_WORDS,
      ],
    ])("%s", async (_what, due, words, at, comesTo) => {
      await flowOf(eveAt(due), await copied(from, words));
      await booked(on(21, "10:00"), on(24, "12:00"));
      await minutes(on(21, "10:01"), on(23, due), on(24, "09:00"));
      expect(await sent()).toHaveLength(1);
      expect(await sentAt(at)).toEqual(comesTo);
    });
  });

  it.each([
    ["en", SENT],
    ["hi", LATE_FOR_ITS_WORDS],
  ])("in %s, may say tomorrow the day after a visit, and not a yesterday gone by", async (language, comesTo) => {
    const [english, hindi] = ["book tomorrow, we have room", "कल की विज़िट कैसी रही"];
    await aChat({ mobile_e164: "+919810000001", language, last_inbound_at: on(23, "12:00").toISOString() });
    const until = { after: "visit", by: { days: 1 }, at: "21:00" } as const;
    await flowOf({ id: "eve", kind: "wait", until, next: "theirs" }, await theirs("any_time", english, hindi));
    await booked(on(21, "10:00"), on(22, "12:00"));
    await minutes(on(21, "10:01"), on(23, "21:00"), on(24, "09:00"));
    expect(await sent()).toEqual(["theirs 24 09:00"]);
    expect(await sentAt(on(24, "09:00"))).toEqual(comesTo);
  });

  it("does not go once their free visits have ended", async () => {
    await DAYS["of free visits that end"](await theirs("any_time", "use what is left", "जो बचा है"), 24);
    await minutes(on(24, "21:00"), on(25, "09:00"), on(25, "18:00"));
    expect(await sent()).toEqual([]);
  });

  it.each([
    ["it is today", LATE_FOR_ITS_WORDS],
    ["it is time", SENT],
  ])("goes the day after a service came due, but where its words say that day: %s", async (words, comesTo) => {
    await DAYS["of a service due"](await theirs("any_time", words, "समय है"), 24);
    await minutes(on(24, "21:00"), on(25, "09:00"));
    expect(await sent()).toEqual(["theirs 25 09:00"]);
    expect(await sentAt(on(25, "09:00"))).toEqual(comesTo);
  });
});

describe("a promotional message for that day only, waiting for the morning by the hours ops set", () => {
  const given = (now: Date) => ({ db: env.DB, now, log });
  const LOOKS = {
    "the night's look at everyone": (now: Date) => moveAll(given(now), { ...FIGURES, promotionTimes }),
    "a look at somebody something was told of": async (now: Date) => {
      await run(
        "INSERT INTO flow_events (id, person_id, event, at) VALUES ('night', ?1, 'visit', ?2)",
        ...[PERSON, now.toISOString()],
      );
      expect(await moveTold(given(now), () => Promise.resolve({ ...FIGURES, promotionTimes }))).toBe(1);
    },
  };
  describe.each(Object.entries(LOOKS))("%s", (_look, look) => {
    it.each([
      ["6.30 pm", 1110, "19:00", "any_time"],
      ["8 pm", 1200, "20:30", "any_time"],
      ["9 pm", 1260, "21:30", "any_time"],
      ["5 pm, before its reminder hour", 1020, "10:00", "from_reminder_hour"],
    ])("keeps it, the hours over at %s", async (_until, closes, due, goes) => {
      await opsSet({ opens: 540, closes });
      const until = { before: "visit", by: { days: 1 }, at: due } as const;
      const theirs = { ...say(await passed(added(promotional())), { late: "same_day" }), goes } as FlowStep;
      await flowOf({ id: "eve", kind: "wait", until, next: "theirs" }, theirs);
      await booked(on(21, "10:00"), on(24, "17:00"));
      await minutes(on(21, "10:01"), on(23, due), on(23, "22:00"));
      await look(on(24, "04:51"));
      await minutes(on(24, "08:59"), on(24, "09:00"));
      expect(await sent()).toEqual(["theirs 24 09:00"]);
      expect(await sentAt(on(24, "09:00"))).toEqual(SENT);
    });
  });
});

describe("a promotional message, by how late it may go and when it falls due, the hours over at 6.30 pm", () => {
  const DAY = { hours: 24 };
  const FEW = { hours: 3 };
  it.each([
    ["for that day only, due in the hours", "same_day", "17:00", "any_time", "theirs 23 17:00"],
    ["for that day only, due after them", "same_day", "19:00", "any_time", "theirs 24 09:00"],
    ["for that day only, from the reminder hour", "same_day", "10:00", "from_reminder_hour", "theirs 23 18:00"],
    ["at any time, due in the hours", "any", "17:00", "any_time", "theirs 23 17:00"],
    ["at any time, due after them", "any", "19:00", "any_time", "theirs 24 09:00"],
    ["at any time, from the reminder hour", "any", "10:00", "from_reminder_hour", "theirs 23 18:00"],
    ["for a day, due in the hours", DAY, "17:00", "any_time", "theirs 23 17:00"],
    ["for a day, due after them", DAY, "19:00", "any_time", "theirs 24 09:00"],
    ["for a day, from the reminder hour", DAY, "10:00", "from_reminder_hour", "theirs 23 18:00"],
    ["for three hours, due in the hours", FEW, "17:00", "any_time", "theirs 23 17:00"],
    ["for three hours, due after them", FEW, "19:00", "any_time", null],
  ] as const)("%s", async (_which, late, due, goes, goesAt) => {
    await opsSet({ opens: 540, closes: 1110 });
    const until = { before: "visit", by: { days: 1 }, at: due } as const;
    const theirs = { ...say(await passed(added(promotional())), { late }), goes } as FlowStep;
    await flowOf({ id: "eve", kind: "wait", until, next: "theirs" }, theirs);
    await booked(on(21, "10:00"), on(24, "17:00"));
    await minutes(on(21, "10:01"), on(23, due), on(23, "18:00"), on(23, "19:01"), on(24, "08:59"), on(24, "09:00"));
    expect(await sent()).toEqual(goesAt === null ? [] : [goesAt]);
    if (goesAt === null) return;
    const [, day, time] = goesAt.split(" ");
    expect(await sentAt(on(Number(day), String(time)))).toEqual(SENT);
  });
});

describe("our own reminder, behind a promotional message with a call between", () => {
  /**
   * The evening's message, the call and then the reminder, in the flow a release brought; or a check of the call after it,
   * which sends on to the reminder only somebody not called.
   */
  async function before(isAsked = false): Promise<void> {
    const live =
      "flow_id = 'day' AND version = (SELECT MAX(version) FROM flow_versions WHERE flow_id = 'day' AND live_at IS NOT NULL)";
    const row = await env.DB.prepare(`SELECT definition FROM flow_versions WHERE ${live}`).first<string>("definition");
    const flow = JSON.parse(row ?? "") as FlowDefinition;
    const end = flow.steps.find(({ kind }) => kind === "end")?.id;
    const theirs = say(await passed(added(promotional())), { goes: "from_reminder_hour", next: "ring" });
    const steps = flow.steps.flatMap((each): object[] => {
      if (each.id !== "evening_before" || each.kind !== "wait") return [each];
      const next = isAsked ? "asked" : each.next;
      const paths = [{ when: [{ step: "ring", result: "not_called" }], next: each.next }];
      const asked = isAsked ? [{ id: "asked", kind: "branch", paths, otherwise: end }] : [];
      return [{ ...each, next: "theirs" }, theirs, { ...CALL, next, if_none: next }, ...asked];
    });
    await run(
      `UPDATE flow_versions SET definition = ?1, engine = ?2 WHERE ${live}`,
      JSON.stringify({ ...flow, steps }),
      ENGINE,
    );
  }
  const evening = async (...all: Date[]) => {
    for (const now of all) {
      await timedPass([EVENING_BEFORE], now, { held: { awaiting: new Set(), reviewLink: null } });
      await servesCalls(now, await allSources(env.DB));
    }
  };

  it.each([
    ["", false],
    [", which a check after it asks", true],
  ])("goes that night, booked at ten past nine, as the call can ring nobody any more%s", async (_check, isAsked) => {
    await proved();
    await before(isAsked);
    await booked(on(21, "21:10"), on(22, "17:00"));
    await evening(on(21, "21:16"), on(21, "21:31"));
    expect(await sent()).toEqual([expect.stringMatching(/^(?!theirs).* 21 21:/)]);
  });
});

describe("a visit moved after its call ended with nobody reached", () => {
  const eveOf = (day: number) => [on(day, "19:00"), on(day, "19:01")];

  it("is called about the evening before its new day, its try left that evening gone by", async () => {
    await proved();
    await flowOf(EVE, CALL, say(await passed(added(aboutTheirVisit()))));
    await booked(on(21, "10:00"), on(22, "17:00"));
    await minutes(on(21, "10:01"), ...eveOf(21));
    answersNobody();
    await minutes(on(21, "19:03"), on(21, "19:04"));
    expect([line.asked.length, await step()]).toEqual([1, { state: "done", result: "no_answer" }]);
    await moved(on(29, "17:00"));
    await minutes(on(21, "19:40"), on(22, "19:00"));
    expect(line.asked).toHaveLength(1);
    await minutes(...eveOf(28));
    expect(line.asked).toHaveLength(2);
  });

  it.each([
    ["was never answered as it was placed", "placing"],
    ["is not known to have come to anything", "placed"],
  ] as const)("is not called about again where its try %s", async (_when, state) => {
    await proved();
    await flowOf(EVE, { ...CALL, longest: { hours: 2 } }, say(await passed(added(aboutTheirVisit()))));
    await booked(on(21, "10:00"), on(22, "17:00"));
    await minutes(on(21, "10:01"), ...eveOf(21));
    expect(line.asked).toHaveLength(1);
    await run("UPDATE calls SET state = ?1, ask_at = '2099-01-01T00:00:00.000Z'", state);
    await minutes(on(21, "20:59"), on(21, "21:00"), on(21, "21:01"));
    const over = await step();
    expect(over).toMatchObject({ state: "done" });
    await moved(on(29, "17:00"));
    await minutes(on(21, "21:10"), on(22, "19:00"), ...eveOf(28));
    expect([line.asked.length, await step()]).toEqual([1, over]);
  });

  it("is not called about again where every try was had", async () => {
    await proved();
    await flowOf(EVE, { ...CALL, tries: 1 }, say(await passed(added(aboutTheirVisit()))));
    await booked(on(21, "10:00"), on(22, "17:00"));
    await minutes(on(21, "10:01"), ...eveOf(21));
    answersNobody();
    await minutes(on(21, "19:03"), on(21, "19:04"));
    await moved(on(29, "17:00"));
    await minutes(on(21, "19:40"), ...eveOf(28));
    expect(line.asked).toHaveLength(1);
  });
});

describe("hours set that leave a call no time", () => {
  const LONG = { ...CALL, longest: { hours: 48 }, hours: { from: 18, to: 21 } } as const;
  const early: FlowStep = { ...EVE, until: { before: "visit", by: { days: 3 }, at: "10:00" } };

  it("end nothing that waits, so it rings once they are put right", async () => {
    await proved();
    await flowOf(early, LONG, say(await passed(added(aboutTheirVisit()))));
    await booked(on(21, "09:30"), on(24, "17:00"));
    await minutes(on(21, "10:00"), on(21, "10:01"));
    await setHours(540, 1020);
    await minutes(on(21, "10:06"), on(21, "18:30"));
    expect([line.asked.length, await step()]).toEqual([0, { state: "waiting", result: null }]);
    await setHours(540, 1260);
    await minutes(on(21, "18:31"));
    expect(line.asked).toHaveLength(1);
  });

  it("end it once its own hours are over for the last time, never in the night", async () => {
    await proved();
    await flowOf(early, LONG, say(await passed(added(aboutTheirVisit()))));
    await booked(on(21, "09:30"), on(24, "17:00"));
    await setHours(540, 1020);
    await minutes(on(21, "10:00"), on(21, "10:01"), on(22, "20:59"));
    expect(await step()).toEqual({ state: "waiting", result: null });
    await minutes(on(22, "21:00"));
    expect(await step()).toEqual({ state: "done", result: "not_called" });
  });

  it("leave somebody asked about asked about still", async () => {
    await flowOf(early, LONG, say(await passed(added(aboutTheirVisit()))));
    await booked(on(21, "09:30"), on(24, "17:00"));
    await minutes(on(21, "10:00"), on(21, "10:01"));
    await setHours(540, 1020);
    await minutes(on(21, "10:06"));
    await setHours(540, 1260);
    await minutes(on(21, "10:07"));
    const { results } = await env.DB.prepare("SELECT outcome FROM call_asks").all();
    expect(results).toEqual([{ outcome: null }]);
  });
});
