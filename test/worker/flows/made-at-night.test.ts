// A message that goes at once in the night: after a wait whose time had passed, and after a call that rang nobody
// (src/policy/flow-night.ts), minute by minute, in a flow ops made and in the day flow with a message of theirs. NOW is Monday 21 September 2026, 6 pm in India. The person is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE, FlowDefinition } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { limits, run } from "../calls/someone-to-call.ts";
import { LINES } from "../calls/two-providers.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { aboutTheirVisit, added, passAll } from "../messages/own-message-fixtures.ts";
import { opsPublish } from "./edits.ts";
import { FIGURES, minute, passOf as timedPass } from "./timed-pass.ts";

/** A time on the clock in India, `day` of September. */
const on = (day: number, time: string) => new Date(`2026-09-${String(day)}T${time}:00+05:30`);
const CLIENT = "asha";
let line = LINES[0][1]();

const CALL = {
  ...{ id: "ring", kind: "call", script: { en: "Hello from Mane Man", hi: "" }, asks: [], tries: 1, hours_apart: 2 },
  ...{ hours: { from: 9, to: 21 }, longest: { hours: 4 }, if_none: "say", next: "say" },
};

/** A flow on since 5:50 pm that says a thing at once after a wait for a time before the visit, or after a call that follows it. */
async function aFlow(by: { days: number } | { hours: number }, at?: string, ...calls: object[]): Promise<void> {
  const since = on(21, "17:50").toISOString();
  const until = { before: "visit", by, ...(at === undefined ? {} : { at }) };
  const definition = {
    ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [], falls: [] },
    steps: [
      { id: "eve", kind: "wait", until, next: calls.length > 0 ? "ring" : "say" },
      ...calls,
      { id: "say", kind: "message", template: "visit_reminder_v1", goes: "any_time", late: "any", next: "end" },
      { id: "end", kind: "end", outcome: "done" },
    ],
  };
  FlowDefinition.parse(definition);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
       VALUES ('ready', 'Ready', 90, 1, 0, '{}', ?1, ?1)`,
    ).bind(since),
    env.DB.prepare(
      `INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition)
       VALUES ('ready', 1, ?1, ?1, ?2, ?3)`,
    ).bind(since, ENGINE, JSON.stringify(definition)),
  ]);
}

const booked = (at: Date, visit: Date, type: "service" | "consultation" = "service") =>
  aVisit({
    ...{ id: "v", person_id: CLIENT, technician_id: "t1", type },
    ...{ window_start: visit.toISOString(), first_seen_at: at.toISOString() },
  });

/** How many messages have been written by each of these minutes, each as the cron has it: the flow's steps, then its calls. */
async function byMinutes(...minutes: Date[]): Promise<number[]> {
  const calling = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits };
  const counts: number[] = [];
  for (const now of minutes) {
    const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
    await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
    const given = { ...calling, budget: createCallBudget(40) };
    await serveCalls(env.DB, () => Promise.resolve(pass), await madeSources(env.DB), given);
    counts.push((await env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages").first<number>("n")) ?? -1);
  }
  return counts;
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  line = LINES[0][1]();
  await aTechnician({ id: "t1" });
  await aPerson({ id: CLIENT, mobile_e164: "+919810000001" });
  await aConsent(CLIENT);
});

const NIGHT = [on(21, "23:30"), on(21, "23:31"), on(22, "00:10"), on(22, "08:59"), on(22, "09:00"), on(22, "09:01")];

/** At once, though in the night: whoever has just booked or moved a visit is told then. */
const AT_ONCE = [1, 1, 1, 1, 1, 1];

it("goes at once where a visit booked at 11:29 pm was past the wait's time already", async () => {
  await aFlow({ days: 1 }, "10:00");
  await booked(on(21, "23:29"), on(22, "17:00"));
  expect(await byMinutes(...NIGHT)).toEqual(AT_ONCE);
});

it("goes at once where a visit was brought forward past the wait's time at 11:29 pm", async () => {
  await aFlow({ days: 1 }, "10:00");
  await booked(on(21, "17:59"), on(25, "17:00"));
  expect(await byMinutes(on(21, "18:00"), on(21, "23:28"))).toEqual([0, 0]);
  await env.DB.prepare("UPDATE appointments SET window_start = ?1").bind(on(22, "17:00").toISOString()).run();
  expect(await byMinutes(...NIGHT)).toEqual(AT_ONCE);
});

it("goes at once where a visit was booked just after a wait's time of 9 pm", async () => {
  await aFlow({ days: 1 }, "21:00");
  await booked(on(21, "21:04"), on(22, "17:00"));
  expect(await byMinutes(on(21, "21:05"), on(22, "09:00"))).toEqual([1, 1]);
});

it("goes at once by day, past the wait's time", async () => {
  await aFlow({ days: 1 }, "10:00");
  await booked(on(21, "18:09"), on(22, "17:00"));
  expect(await byMinutes(on(21, "18:10"))).toEqual([1]);
});

it("goes as the wait's time comes, 9 pm too, and in a look some minutes late", async () => {
  await aFlow({ days: 1 }, "21:00");
  await booked(on(21, "18:09"), on(23, "17:00"));
  expect(await byMinutes(on(21, "18:10"), on(22, "20:59"), on(22, "21:07"))).toEqual([0, 0, 1]);
});

it("goes at night after a wait in hours, as it did", async () => {
  await aFlow({ hours: 30 });
  await booked(on(21, "23:29"), on(22, "17:00"));
  expect(await byMinutes(on(21, "23:30"))).toEqual([1]);
});

const askedNotToBeCalled = () =>
  run(
    "INSERT INTO call_stops (id, person_id, source, at) VALUES ('s', ?1, 'whatsapp_stop', ?2)",
    CLIENT,
    on(21, "12:00").toISOString(),
  );

const resultOfCall = () =>
  env.DB.prepare("SELECT result FROM flow_steps_done WHERE step = 'ring'").first<string>("result");

describe("after a call that rang nobody at night", () => {
  it("goes as the hours open where the call was let go at 3:30 am, the visit days away", async () => {
    await aFlow({ days: 3 }, "10:00", CALL);
    await booked(on(21, "23:29"), on(24, "17:00"));
    expect(await byMinutes(...NIGHT.slice(0, 3), on(22, "03:30"), on(22, "03:31"), ...NIGHT.slice(3))).toEqual([
      0, 0, 0, 0, 0, 0, 1, 1,
    ]);
    expect(line.asked).toEqual([]);
  });

  it("goes as the hours open to who may not be called, their visit days away", async () => {
    await askedNotToBeCalled();
    await aFlow({ days: 3 }, "10:00", CALL);
    await booked(on(21, "23:29"), on(24, "17:00"));
    expect(await byMinutes(...NIGHT)).toEqual([0, 0, 0, 0, 1, 1]);
  });

  it("goes as the hours open where the call's time ran out at 1 am with no try left for the day", async () => {
    await aFlow({ days: 3 }, "10:00", { ...CALL, longest: { hours: 4 } });
    await booked(on(21, "20:59"), on(24, "17:00"));
    await run(
      `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at,
         created_at, result, missed, missed_on)
       VALUES ('another', ?1, NULL, 'ready', 'another', 1, 'ended', 3, 3, ?2, ?2, 'no_answer', 3, '2026-09-21')`,
      CLIENT,
      on(21, "17:55").toISOString(),
    );
    expect(await byMinutes(on(21, "21:00"), on(22, "01:00"), on(22, "01:01"), on(22, "08:59"))).toEqual([0, 0, 0, 0]);
    expect(await resultOfCall()).toBe("no_answer");
    expect(await byMinutes(on(22, "09:00"), on(22, "09:01"))).toEqual([1, 1]);
    expect(line.asked).toEqual([]);
  });

  it("goes at once where the call rang just before 9 pm and nobody took it", async () => {
    await aFlow({ days: 3 }, "10:00", CALL);
    await booked(on(21, "20:57"), on(24, "17:00"));
    expect(await byMinutes(on(21, "20:58"), on(21, "20:59"))).toEqual([0, 0]);
    line.ends(line.asked.at(-1)?.reference ?? "", { result: "no_answer" });
    expect(await byMinutes(on(21, "21:02"), on(21, "21:03"), on(21, "21:04"))).toEqual([1, 1, 1]);
    expect(line.asked).toHaveLength(1);
    expect(await resultOfCall()).toBe("no_answer");
  });

  it("goes at once the night before the visit, the call left no time", async () => {
    await aFlow({ days: 1 }, "10:00", CALL);
    await booked(on(21, "23:29"), on(22, "17:00"));
    expect((await byMinutes(...NIGHT)).slice(1)).toEqual([1, 1, 1, 1, 1]);
    expect(line.asked).toEqual([]);
  });

  it("goes at once the night before the visit to who may not be called", async () => {
    await askedNotToBeCalled();
    await aFlow({ days: 1 }, "10:00", CALL);
    await booked(on(21, "23:29"), on(22, "17:00"));
    expect((await byMinutes(...NIGHT)).slice(1)).toEqual([1, 1, 1, 1, 1]);
  });

  const DAY_BEGINS = [on(23, "00:00"), on(23, "00:01"), on(23, "04:00"), on(23, "04:01"), on(23, "08:59")];

  it("goes as the hours open to who may not be called, after a wait in days with no time", async () => {
    await askedNotToBeCalled();
    await aFlow({ days: 2 }, undefined, CALL);
    await booked(on(21, "17:59"), on(25, "17:00"));
    expect(await byMinutes(on(21, "18:00"), ...DAY_BEGINS, on(23, "09:00"))).toEqual([0, 0, 0, 0, 0, 0, 1]);
  });

  it("goes as the hours open where the call was let go at 4 am", async () => {
    await aFlow({ days: 2 }, undefined, CALL);
    await booked(on(21, "17:59"), on(25, "17:00"));
    expect(await byMinutes(on(21, "18:00"), ...DAY_BEGINS, on(23, "09:00"))).toEqual([0, 0, 0, 0, 0, 0, 1]);
    expect(line.asked).toEqual([]);
  });

  it("goes at once by day to who may not be called", async () => {
    await askedNotToBeCalled();
    await aFlow({ days: 1 }, "10:00", CALL);
    await booked(on(21, "18:09"), on(22, "17:00"));
    expect(await byMinutes(on(21, "18:10"))).toEqual([1]);
  });
});

describe("the day flow, with a message of ops at once after 1 day before the visit, 8 pm", () => {
  /** The steps that sent by the end of these minutes, in order. */
  async function sentBy(...minutes: Date[]): Promise<string[]> {
    for (const now of minutes) {
      await minute(now);
      await timedPass([EVENING_BEFORE], now);
      await timedPass([TWO_HOURS_BEFORE], now);
    }
    const { results } = await env.DB.prepare(
      "SELECT flow_step AS step FROM outbound_messages ORDER BY created_at, flow_step",
    ).all<{ step: string }>();
    return results.map(({ step }) => step);
  }

  beforeEach(async () => {
    const theirs = await added(aboutTheirVisit());
    await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", theirs);
    await passAll(theirs);
    const until = { before: "visit", by: { days: 1 }, at: "20:00" } as const;
    await opsPublish("day", (flow) => ({
      ...flow,
      steps: flow.steps.flatMap((step): FlowDefinition["steps"] => {
        if (step.id !== "evening_before" || step.kind !== "wait") return [step];
        return [
          { ...step, next: "eight" },
          { id: "eight", kind: "wait", until, next: "theirs" },
          { id: "theirs", kind: "message", template: theirs, goes: "any_time", late: "any", next: step.next },
        ];
      }),
    }));
  });

  it.each([
    ["7 pm", "19:00", ["19:01", "20:00", "20:01", "20:02"]],
    ["9:10 pm", "21:10", ["21:11", "21:12", "21:13"]],
    ["11:30 pm", "23:30", ["23:31", "23:32", "23:33"]],
  ])("still reminds that night of a visit next day booked at %s", async (_, at, minutes) => {
    await booked(on(21, at), on(22, "17:00"));
    expect(await sentBy(...minutes.map((time) => on(21, time)))).toEqual(["theirs", "reminder_questions"]);
  });

  it("still reminds that night, and two hours before, of a demo at 9 am booked at 11:30 pm", async () => {
    await booked(on(21, "23:30"), on(22, "09:00"), "consultation");
    const night = [on(21, "23:31"), on(21, "23:32"), on(21, "23:33")];
    expect(await sentBy(...night)).toEqual(["theirs", "reminder_questions"]);
    expect(await sentBy(on(22, "07:00"), on(22, "07:01"))).toEqual(["theirs", "reminder_questions", "soon"]);
  });
});
