// Steps ops added after a message about a visit that goes at once, a cancel's, a technician's word or a move we ask for
// (src/domain/flows/after-messages.ts): who is taken on, what they are asked about, and when nobody is. Everyone is made
// up. NOW is six in the evening in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { beginAfter } from "../../../src/domain/flows/after-messages.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { moveAll, moveTold } from "../../../src/domain/flows/moving.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import type { MessageKind } from "../../../src/config/message-kinds.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE, FlowDefinition } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, markDatabase } from "../basics.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { aboutTheirVisit, added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { FLOW, limits } from "../calls/someone-to-call.ts";
import { LINES } from "../calls/two-providers.ts";
import { opsPublish } from "./edits.ts";
import { FIGURES, passOf as timedPass, remindOfDemosSoon } from "./timed-pass.ts";

const NOW = new Date("2026-09-21T12:30:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const HOUR = 60;
const CLIENT = "asha";

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const runs = async () =>
  (
    await env.DB.prepare(
      `SELECT flow_id, event, subject_kind, subject_id, COALESCE(on_step, step) AS step, outcome FROM flow_runs
       ORDER BY started_at, rowid`,
    ).all()
  ).results;
const minuteAt = async (minutes: number) => {
  const pass = passOf({ db: env.DB, now: later(minutes), log: createLogger(), hours: 18, figures: FIGURES });
  return (await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB))).messages;
};

type Step = Readonly<Record<string, unknown>> & { readonly id: string };
const withSteps = (was: FlowDefinition, after: string, steps: readonly [Step, ...Step[]]): FlowDefinition => {
  const begun = was.steps.map((step) => (step.id === after ? { ...step, next: steps[0].id } : step));
  return FlowDefinition.parse({ ...was, steps: [...begun, ...steps] });
};
/** The flow as it is live, in force since an hour ago with these steps after its message `after`. */
async function adds(flow: "moves" | "day", after: string, steps: readonly [Step, ...Step[]]): Promise<void> {
  const live = await env.DB.prepare(
    "SELECT version, definition FROM flow_versions WHERE flow_id = ?1 AND live_at IS NOT NULL ORDER BY version DESC",
  )
    .bind(flow)
    .first<{ version: number; definition: string }>();
  if (live === null) throw new Error(`${flow} is not live`);
  const now = withSteps(FlowDefinition.parse(JSON.parse(live.definition)), after, steps);
  await run(
    `INSERT INTO flow_versions (flow_id, version, definition, live_at, published_at, engine)
     VALUES (?1, ?2, ?3, ?4, ?4, ?5)`,
    ...[flow, live.version + 1, JSON.stringify(now), later(-HOUR).toISOString(), ENGINE],
  );
}
const says = (template: string, id = "more"): Step => ({
  ...{ id, kind: "message", template, goes: "any_time", late: "any", next: "end" },
});
const NEXT_DAY: Step = {
  ...{ id: "next_day", kind: "wait", next: "more" },
  until: { after: "trigger", by: { days: 1 }, at: "10:00" },
};
const passed = async (words = promotional()): Promise<string> => {
  const id = await added(words);
  await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", id);
  await passAll(id);
  return id;
};

/** A message queued by the write it tells of. */
const queued = (id: string, kind: MessageKind, subject: readonly [string, string]) =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'queued', ?2)`,
    ...[id, NOW.toISOString(), CLIENT, kind, ...subject],
  );
/** What becomes of a queued message as it is sent. */
async function sent(id: string, minutes = 0, { db = env.DB, ok = true } = {}) {
  const deps = fakeDependencies({
    now: () => later(minutes),
    messaging: {
      send: () =>
        Promise.resolve(
          ok ? { ok: true, providerMessageId: `wa-${id}` } : { ok: false, detail: "refused", transient: false },
        ),
      connection: () => Promise.resolve({ open: true }),
    },
  });
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
  await sendMessage({ db, config: config({ msg91 }), deps, log, messageId: id });
  return env.DB.prepare("SELECT state, last_error AS why FROM outbound_messages WHERE id = ?1").bind(id).first();
}

const visit = (row: object = {}) =>
  aVisit({
    ...{ id: "v", person_id: CLIENT, technician_id: "t1", type: "service" },
    ...{ window_start: later(HOUR).toISOString(), first_seen_at: later(-48 * HOUR).toISOString(), ...row },
  });
const cancelled = async () => {
  await visit({ status: "cancelled" });
  const change = { appointment_id: "v", person_id: CLIENT, kind: "cancelled", notice: "free" } as const;
  await writeRow(
    "visit_changes",
    { id: "c", ...change, was_start: later(HOUR).toISOString(), created_at: NOW.toISOString() },
    {},
  );
  await queued("m1", "visit_cancelled", ["appointment", "v"]);
};
/** The technician says they are on the way. */
const technicianSays = async (word: "on_the_way" | "at_gate" | "running_late" | "arrived") => {
  if (word === "arrived") return queued("m1", "arrival_notice", ["appointment", "v"]);
  await run(
    `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
     VALUES ('word', 'v', 't1', ?2, 20, ?1, ?1)`,
    ...[NOW.toISOString(), word],
  );
  return queued("m1", "technician_update", ["technician_update", "word"]);
};
const onTheWay = () => technicianSays("on_the_way");

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: CLIENT, mobile_e164: "+919810000001" });
  await aConsent(CLIENT);
  await aConsent(CLIENT, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
});

describe("after a visit is called off", () => {
  beforeEach(cancelled);

  it("waits till the next day at ten, and says what ops wrote, once", async () => {
    await adds("moves", "cancelled", [NEXT_DAY, says(await passed())]);
    expect(await sent("m1")).toMatchObject({ state: "sent" });
    const about = { flow_id: "moves", event: "visit_cancelled", subject_kind: "appointment", subject_id: "v" };
    expect(await runs()).toEqual([{ ...about, step: "next_day", outcome: null }]);
    expect(await minuteAt(15 * HOUR)).toEqual([]);
    const [message, ...others] = await minuteAt(16 * HOUR + 1);
    expect(others).toEqual([]);
    // The run has ended by then, and the message still goes.
    expect(await runs()).toMatchObject([{ outcome: "done" }]);
    expect(await sent(message ?? "", 16 * HOUR + 2)).toEqual({ state: "sent", why: null });
    expect(await minuteAt(16 * HOUR + 3)).toEqual([]);
  });

  it("goes on by the steps as ops publish them from the console", async () => {
    const asks = { id: "asks", kind: "branch", paths: [{ when: [{ fact: "booked_since" }], next: "end" }] };
    const steps = [
      { ...NEXT_DAY, next: "asks" },
      { ...asks, otherwise: "end_nothing" },
      { id: "end_nothing", kind: "end", outcome: "nothing_sent" },
    ] as const;
    await opsPublish("moves", (was) => withSteps(was, "cancelled", steps), later(-HOUR));
    await sent("m1");
    expect(await runs()).toMatchObject([{ step: "next_day" }]);
    await minuteAt(16 * HOUR + 1);
    expect(await runs()).toMatchObject([{ outcome: "nothing_sent" }]);
  });

  it("ends by a fall-off of the whole flow, once they book again", async () => {
    const wait = { ...NEXT_DAY, next: "end" };
    const falls = [{ id: "fall-1", happens: "next_visit_booked", next: "end_nothing" }] as const;
    await opsPublish(
      "moves",
      (was) => {
        const now = withSteps(was, "cancelled", [wait, { id: "end_nothing", kind: "end", outcome: "nothing_sent" }]);
        return FlowDefinition.parse({ ...now, falls });
      },
      later(-HOUR),
    );
    await sent("m1");
    await minuteAt(1);
    expect(await runs()).toMatchObject([{ step: "next_day", outcome: null }]);
    await visit({ id: "v2", window_start: later(72 * HOUR).toISOString(), first_seen_at: later(5).toISOString() });
    await moveTold({ db: env.DB, now: later(6), log: createLogger() }, () => Promise.resolve(FIGURES));
    expect(await runs()).toMatchObject([{ outcome: "left" }]);
  });

  it("goes by whether they have booked since", async () => {
    const asks = { id: "asks", kind: "branch", paths: [{ when: [{ fact: "booked_since" }], next: "end" }] };
    await adds("moves", "cancelled", [
      { ...NEXT_DAY, next: "asks" },
      { ...asks, otherwise: "more" },
      says(await passed()),
    ]);
    await sent("m1");
    await visit({ id: "v2", window_start: later(72 * HOUR).toISOString(), first_seen_at: later(5).toISOString() });
    expect(await minuteAt(16 * HOUR + 1)).toEqual([]);
    expect(await runs()).toMatchObject([{ outcome: "done" }]);
  });

  it("rings them where a call comes next", async () => {
    const [call] = FLOW.steps;
    await aLead(CLIENT, { number_proved_at: NOW.toISOString() });
    await adds("moves", "cancelled", [{ ...call, id: "ring", if_none: "end", next: "end" }]);
    await sent("m1");
    await minuteAt(1);
    const line = LINES[0][1]();
    const pass = passOf({ db: env.DB, now: later(1), log: createLogger(), hours: 18, figures: FIGURES });
    const calling = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits };
    const made = await madeSources(env.DB);
    await serveCalls(env.DB, () => Promise.resolve(pass), made, { ...calling, budget: createCallBudget(40) });
    expect(line.asked).toHaveLength(1);
  });

  it("says what comes next at once where nothing is waited for", async () => {
    await adds("moves", "cancelled", [says(await passed())]);
    await sent("m1");
    const [message] = await minuteAt(1);
    expect(await sent(message ?? "", 1)).toEqual({ state: "sent", why: null });
    expect(await minuteAt(2)).toEqual([]);
  });

  it("says nothing the next day of what goes at once after it on that day only", async () => {
    await adds("moves", "cancelled", [{ ...says(await passed()), late: "same_day" }]);
    await sent("m1", 4 * HOUR);
    // Ten at night, when promotional messages wait, then nine in the morning.
    expect(await minuteAt(4 * HOUR + 1)).toEqual([]);
    expect(await minuteAt(15 * HOUR + 1)).toEqual([]);
    expect(await runs()).toMatchObject([{ outcome: "done" }]);
  });

  it("begins once, though its send is told of twice", async () => {
    await adds("moves", "cancelled", [NEXT_DAY, says(await passed())]);
    expect(await sent("m1")).toMatchObject({ state: "sent" });
    await beginAfter({ db: env.DB, log }, { messageId: "m1", template: "visit_cancelled_v2" }, later(1));
    expect(await runs()).toHaveLength(1);
  });

  it("takes on nobody whose message did not go", async () => {
    await adds("moves", "cancelled", [NEXT_DAY, says(await passed())]);
    expect(await sent("m1", 0, { ok: false })).toMatchObject({ state: "failed" });
    expect(await runs()).toEqual([]);
  });

  it("takes on nobody whose message ops switched off", async () => {
    await adds("moves", "cancelled", [NEXT_DAY, says(await passed())]);
    await run(
      `UPDATE flow_versions SET definition = replace(definition, '"id":"cancelled",', '"id":"cancelled","off":true,')
       WHERE flow_id = 'moves' AND version = (SELECT MAX(version) FROM flow_versions WHERE flow_id = 'moves')`,
    );
    expect(await sent("m1")).toEqual({ state: "skipped", why: "switched off in its flow" });
    expect(await runs()).toEqual([]);
  });

  it("leaves the message sent where the steps after it cannot begin", async () => {
    await adds("moves", "cancelled", [NEXT_DAY, says(await passed())]);
    const failing = new Proxy(env.DB, {
      get: (db, name) => {
        if (name === "prepare")
          return (sql: string) => {
            if (sql.includes("INSERT INTO flow_runs")) throw new Error("no room");
            return db.prepare(sql);
          };
        const value: unknown = Reflect.get(db, name);
        return typeof value === "function" ? (value.bind(db) as unknown) : value;
      },
    });
    const logs = captureLogs();
    expect(await sent("m1", 0, { db: failing })).toMatchObject({ state: "sent" });
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "steps_after_message_not_begun" }));
    expect(await runs()).toEqual([]);
  });

  it("says nothing to one erased since", async () => {
    await adds("moves", "cancelled", [NEXT_DAY, says(await passed())]);
    expect(await sent("m1")).toMatchObject({ state: "sent" });
    await run("UPDATE people SET erased_at = ?1 WHERE id = ?2", later(1).toISOString(), CLIENT);
    expect(await minuteAt(16 * HOUR + 1)).toEqual([]);
  });
});

describe("after the technician says they are on the way", () => {
  const WORD = "technician_on_the_way";
  const SOON: Step = {
    ...{ id: "half_hour", kind: "wait", until: { after: "trigger", by: { minutes: 30 } }, next: "more" },
  };

  it("is about the visit, whose day it may name", async () => {
    await visit();
    await adds("day", "on_the_way", [SOON, says(await passed(aboutTheirVisit()))]);
    await onTheWay();
    expect(await sent("m1")).toMatchObject({ state: "sent" });
    const about = { flow_id: "day", event: "technician_on_the_way", subject_kind: "appointment", subject_id: "v" };
    expect(await runs()).toEqual([{ ...about, step: "half_hour", outcome: null }]);
    const [message] = await minuteAt(31);
    expect(await sent(message ?? "", 31)).toEqual({ state: "sent", why: null });
  });

  it("says no more of a visit called off since", async () => {
    await visit();
    await adds("day", "on_the_way", [SOON, says(await passed(aboutTheirVisit()))]);
    await onTheWay();
    await sent("m1");
    const [message] = await minuteAt(31);
    await run("UPDATE appointments SET status = 'cancelled' WHERE id = 'v'");
    expect(await sent(message ?? "", 32)).toEqual({ state: "skipped", why: "its step would not go now" });
  });

  it("ends within the hour once another visit takes this one's place", async () => {
    await visit();
    await adds("day", "on_the_way", [{ ...NEXT_DAY, next: "more" }, says(await passed(aboutTheirVisit()))]);
    await onTheWay();
    await sent("m1");
    const change = { appointment_id: "v", person_id: CLIENT, kind: "replaced", notice: "late" } as const;
    const times = { was_start: later(HOUR).toISOString(), created_at: later(5).toISOString() };
    await writeRow("visit_changes", { id: "c", ...change, ...times }, {});
    await minuteAt(46);
    expect(await runs()).toMatchObject([{ outcome: null }]);
    // Seventeen minutes past the hour.
    await minuteAt(47);
    expect(await runs()).toMatchObject([{ outcome: "left" }]);
  });

  it("leaves the visit's own reminders as they were", async () => {
    await visit({ type: "consultation", window_start: later(3 * HOUR).toISOString() });
    await adds("day", "on_the_way", [SOON, says(await passed(aboutTheirVisit()))]);
    await timedPass([EVENING_BEFORE], later(-21 * HOUR));
    const [reminders] = await runs();
    await onTheWay();
    await sent("m1");
    expect(await runs()).toMatchObject([{ ...reminders, outcome: null }, { event: "technician_on_the_way" }]);
    await minuteAt(31);
    expect(await remindOfDemosSoon(later(HOUR + 1))).toHaveLength(1);
  });

  it.each([
    ["the two hours' reminder", () => timedPass([TWO_HOURS_BEFORE], later(20))],
    ["the evening's reminder", () => timedPass([EVENING_BEFORE], later(20))],
    ["the day's look at everyone", () => moveAll({ db: env.DB, now: later(20), log: createLogger() }, FIGURES)],
  ])("is still said where %s goes round while they wait for it", async (_, goesRound) => {
    await visit();
    await adds("day", "on_the_way", [SOON, says(await passed(aboutTheirVisit()))]);
    await onTheWay();
    await sent("m1");
    await goesRound();
    const begun = (await runs()).filter(({ event }) => event === "technician_on_the_way");
    expect(begun).toMatchObject([{ outcome: null }]);
    expect(await minuteAt(31)).toHaveLength(1);
  });

  it.each(
    (["on_the_way", "at_gate", "running_late", "arrived"] as const).flatMap((word) =>
      [10, 30, 2 * HOUR].map((minutes) => [word, minutes] as const),
    ),
  )("%s is followed %i minutes later by what ops wrote, the visit day's own jobs in between", async (word, minutes) => {
    await visit();
    const wait = { ...SOON, until: { after: "trigger", by: { minutes } } };
    await adds("day", word, [wait, says(await passed(aboutTheirVisit()))]);
    await technicianSays(word);
    expect(await sent("m1")).toMatchObject({ state: "sent" });
    const between = later(minutes - 2);
    await timedPass([TWO_HOURS_BEFORE, EVENING_BEFORE], between);
    await moveAll({ db: env.DB, now: between, log: createLogger() }, FIGURES);
    expect(await minuteAt(minutes - 1)).toEqual([]);
    expect(await minuteAt(minutes + 1)).toHaveLength(1);
  });

  it("makes no visit a moved one, nor lets one into the reminders while the flow is off", async () => {
    await visit();
    await adds("day", "on_the_way", [NEXT_DAY, says(await passed(aboutTheirVisit()))]);
    await onTheWay();
    await sent("m1");
    const ofTheVisit = async () => (await runs()).flatMap(({ event }) => (event === WORD ? [] : [event]));
    await run("UPDATE flows SET is_on = 0, takes_until = ?1 WHERE id = 'day'", later(-HOUR).toISOString());
    await run("UPDATE appointments SET first_seen_at = ?1 WHERE id = 'v'", later(1).toISOString());
    await timedPass([TWO_HOURS_BEFORE, EVENING_BEFORE], later(2));
    expect(await ofTheVisit()).toEqual([]);
    await run("UPDATE flows SET is_on = 1 WHERE id = 'day'");
    await timedPass([TWO_HOURS_BEFORE, EVENING_BEFORE], later(3));
    expect(await ofTheVisit()).toEqual(["visit_booked"]);
  });

  it("is still followed by them where the visit is moved meanwhile, and once", async () => {
    await visit();
    await adds("day", "on_the_way", [SOON, says(await passed(aboutTheirVisit()))]);
    await onTheWay();
    await sent("m1");
    const change = { appointment_id: "v", person_id: CLIENT, kind: "moved", notice: "free" } as const;
    const times = { was_start: later(HOUR).toISOString(), created_at: later(5).toISOString() };
    await writeRow("visit_changes", { id: "c", ...change, ...times }, {});
    await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", later(50 * HOUR).toISOString());
    await timedPass([TWO_HOURS_BEFORE, EVENING_BEFORE], later(20));
    await moveAll({ db: env.DB, now: later(20), log: createLogger() }, FIGURES);
    expect(await minuteAt(31)).toHaveLength(1);
    expect(await minuteAt(32)).toEqual([]);
  });
});

describe.each([
  ["a visit called off", "moves", "cancelled", cancelled],
  [
    "a technician's word",
    "day",
    "on_the_way",
    async () => {
      await visit();
      await onTheWay();
    },
  ],
] as const)("whoever got %s", (_, flow, message, happens) => {
  beforeEach(happens);

  it("goes on past a wait that counts from a message their way led round", async () => {
    const own = await passed();
    await adds(flow, message, [
      {
        ...{ id: "asks", kind: "branch", paths: [{ when: [{ fact: "own_patch" }], next: "first" }] },
        otherwise: "wait",
      },
      { ...says(own, "first"), next: "wait" },
      { ...{ id: "wait", kind: "wait", until: { after: { step: "first" }, by: { hours: 2 } } }, next: "more" },
      says(own),
    ]);
    await sent("m1");
    expect(await minuteAt(1)).toEqual([]);
    expect(await runs()).toMatchObject([{ step: "wait", outcome: null }]);
    expect(await minuteAt(2 * HOUR - 1)).toEqual([]);
    const [last] = await minuteAt(2 * HOUR + 2);
    expect(await runs()).toMatchObject([{ outcome: "done" }]);
    expect(await sent(last ?? "", 2 * HOUR + 2)).toEqual({ state: "sent", why: null });
  });

  it("is sent the message a way out leads to, as they come to it", async () => {
    await adds(flow, message, [{ ...NEXT_DAY, next: "end" }, says(await passed())]);
    await run(
      `UPDATE flow_versions SET definition = json_insert(definition, '$.falls[#]',
         json('{"id":"booked","happens":"next_visit_booked","next":"more"}'))
       WHERE flow_id = ?1 AND version = (SELECT MAX(version) FROM flow_versions WHERE flow_id = ?1)`,
      flow,
    );
    await sent("m1");
    expect(await minuteAt(1)).toEqual([]);
    await visit({ id: "v2", window_start: later(72 * HOUR).toISOString(), first_seen_at: later(5).toISOString() });
    await moveTold({ db: env.DB, now: later(6), log: createLogger() }, () => Promise.resolve(FIGURES));
    const [out] = await minuteAt(7);
    expect(await sent(out ?? "", 7)).toEqual({ state: "sent", why: null });
    expect(await minuteAt(8)).toEqual([]);
  });
});

it("is about the visit after a move we ask for", async () => {
  await visit({ window_start: later(48 * HOUR).toISOString() });
  await adds("moves", "proposed", [
    { ...NEXT_DAY, next: "more" },
    { ...says(await passed()), next: "answer" },
  ]);
  await writeRow(
    "move_proposals",
    {
      ...{ id: "ask", appointment_id: "v", technician_id: "t1", date: "2026-09-24", window_label: "morning" },
      ...{ reason: "leave", proposed_by: "ops@team.test", expected_technician_id: "t1" },
      ...{ expected_start: later(48 * HOUR).toISOString(), created_at: NOW.toISOString() },
      expires_at: later(47 * HOUR).toISOString(),
    },
    {},
  );
  await queued("m1", "move_proposed", ["move_proposal", "ask"]);
  await beginAfter({ db: env.DB, log }, { messageId: "m1", template: "move_proposed_v1" }, NOW);
  expect(await runs()).toMatchObject([{ event: "move_proposed", subject_kind: "appointment", subject_id: "v" }]);
});
