// Our own reminder still goes, once, behind a message of ops that goes at night, or a promotional one that may not go
// then: in the day flow after a visit booked late. What follows a call goes once it can ring nobody more, not at night. NOW
// is Monday 21 September 2026, 6 pm in India. The person is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { AFTER_DEMO, FIT_NUDGES } from "../../../src/domain/flows/after-visit.ts";
import { allSources } from "../../../src/domain/flows/made-flows.ts";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { FlowDefinition, FlowStep } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aCallTo, limits, run } from "../calls/someone-to-call.ts";
import { LINES } from "../calls/two-providers.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { aboutTheirVisit, added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { opsPublish } from "./edits.ts";
import { FIGURES, minute, passOf as timedPass } from "./timed-pass.ts";

/** A time on the clock in India, `day` of September. */
const on = (day: number, time: string) => new Date(`2026-09-${String(day).padStart(2, "0")}T${time}:00+05:30`);
const CLIENT = "asha";
let line = LINES[0][1]();
/** Whether anybody places calls. */
let isCalling = true;
/** The message ops wrote, its words passed by WhatsApp. */
let theirs: string;

const visitOf = (at: Date, visit: Date, more: Parameters<typeof aVisit>[0]) =>
  aVisit({
    ...{ id: "v", person_id: CLIENT, technician_id: "t1", type: "service" },
    ...{ window_start: visit.toISOString(), first_seen_at: at.toISOString(), ...more },
  });

/** The steps that sent by the end of these minutes, in order, each minute as the cron has it. */
async function sentBy(sources: readonly Source[], ...minutes: Date[]): Promise<string[]> {
  const calling = {
    provider: isCalling ? line.provider : null,
    settings: { allowlist: [] },
    requestId: "calls",
    limits,
  };
  for (const now of minutes) {
    await minute(now);
    for (const source of sources) {
      await timedPass([source], now, { held: { awaiting: new Set(), reviewLink: null } });
    }
    const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
    const given = { ...calling, budget: createCallBudget(40) };
    await serveCalls(env.DB, () => Promise.resolve(pass), await allSources(env.DB), given);
  }
  const { results } = await env.DB.prepare(
    "SELECT flow_step AS step FROM outbound_messages ORDER BY created_at, flow_step",
  ).all<{ step: string }>();
  return results.map(({ step }) => step);
}

const say = (next: string): FlowStep => ({
  ...{ id: "theirs", kind: "message", template: theirs, goes: "any_time", late: "any", next },
});

const CALL: FlowStep = {
  ...{ id: "ring", kind: "call", script: { en: "Hello from Mane Man", hi: "" }, asks: [], tries: 2, hours_apart: 2 },
  ...{ hours: { from: 9, to: 21 }, longest: { hours: 4 }, if_none: "theirs", next: "theirs" },
};

/** Puts a call right before the message ops wrote. It is put in as its words are approved, which publishing asks for. */
async function ringsBefore(id: string): Promise<void> {
  const live = "flow_id = ?1 AND version = (SELECT MAX(version) FROM flow_versions WHERE flow_id = ?1)";
  const read = env.DB.prepare(`SELECT definition FROM flow_versions WHERE ${live}`).bind(id);
  const led = ((await read.first<string>("definition")) ?? "").replaceAll('"next":"theirs"', '"next":"ring"');
  const flow = JSON.parse(led) as FlowDefinition;
  const text = JSON.stringify({ ...flow, steps: [...flow.steps, CALL] });
  await run(`UPDATE flow_versions SET definition = ?2 WHERE ${live}`, id, text);
}

/** Their number, proved long before. */
const proved = () => {
  const signedIn = on(1, "12:00").toISOString();
  return aLead(CLIENT, { created_at: signedIn, number_proved_at: signedIn });
};

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  line = LINES[0][1]();
  isCalling = true;
  await aTechnician({ id: "t1" });
  await aPerson({ id: CLIENT, mobile_e164: "+919810000001" });
  await aConsent(CLIENT);
  theirs = await added(aboutTheirVisit());
  await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", theirs);
  await passAll(theirs);
});

describe("the day flow, with a message of ops at once after 1 day before the visit, 8 pm", () => {
  const DAY = [EVENING_BEFORE, TWO_HOURS_BEFORE];

  beforeEach(async () => {
    const until = { before: "visit", by: { days: 1 }, at: "20:00" } as const;
    await opsPublish("day", (flow) => ({
      ...flow,
      steps: flow.steps.flatMap((step): FlowDefinition["steps"] => {
        if (step.id !== "evening_before" || step.kind !== "wait") return [step];
        return [{ ...step, next: "eight" }, { id: "eight", kind: "wait", until, next: "theirs" }, say(step.next)];
      }),
    }));
  });

  it.each([
    ["7 pm", "19:00", ["19:01", "20:00", "20:01", "20:02"]],
    ["9:10 pm", "21:10", ["21:11", "21:12", "21:13"]],
    ["11:30 pm", "23:30", ["23:31", "23:32", "23:33"]],
  ])("still reminds that night of a visit next day booked at %s", async (_, at, minutes) => {
    await visitOf(on(21, at), on(22, "17:00"), {});
    expect(await sentBy(DAY, ...minutes.map((time) => on(21, time)))).toEqual(["theirs", "reminder_questions"]);
  });

  it("still reminds that night, and two hours before, of a demo at 9 am booked at 11:30 pm", async () => {
    await visitOf(on(21, "23:30"), on(22, "09:00"), { type: "consultation" });
    const night = [on(21, "23:31"), on(21, "23:32"), on(21, "23:33")];
    expect(await sentBy(DAY, ...night)).toEqual(["theirs", "reminder_questions"]);
    expect(await sentBy(DAY, on(22, "07:00"), on(22, "07:01"))).toEqual(["theirs", "reminder_questions", "soon"]);
  });

  describe("behind a call, which ends once it can ring nobody", () => {
    /** Both in one minute, so by their names. */
    const REMINDED = ["reminder_questions", "theirs"];
    beforeEach(() => ringsBefore("day"));

    it("goes that evening with the reminder where nobody took it and the next try would be past nine", async () => {
      await proved();
      await visitOf(on(21, "19:00"), on(22, "17:00"), {});
      expect(await sentBy(DAY, on(21, "19:01"), on(21, "20:00"), on(21, "20:01"))).toEqual([]);
      line.ends(line.asked.at(-1)?.reference ?? "", { result: "no_answer" });
      expect(await sentBy(DAY, on(21, "20:04"), on(21, "20:05"), on(21, "20:06"))).toEqual(REMINDED);
      expect(await sentBy(DAY, on(21, "23:00"), on(22, "04:00"), on(22, "09:01"))).toEqual(REMINDED);
      expect(line.asked).toHaveLength(1);
    });

    it.each([
      ["nobody calls", proved, false],
      ["nobody says whether they may be called", () => Promise.resolve(), true],
    ])("goes at nine with the reminder where %s", async (_why, isTheirs, calls) => {
      isCalling = calls;
      await isTheirs();
      await visitOf(on(21, "19:00"), on(22, "17:00"), {});
      expect(await sentBy(DAY, on(21, "19:01"), on(21, "20:00"), on(21, "20:01"), on(21, "20:59"))).toEqual([]);
      expect(await sentBy(DAY, on(21, "21:00"), on(21, "21:01"), on(21, "21:02"))).toEqual(REMINDED);
      expect(line.asked).toEqual([]);
    });

    it("goes that night with the reminder of a visit booked once no hour is left for it, and rings nobody", async () => {
      await proved();
      await visitOf(on(21, "23:30"), on(22, "17:00"), {});
      const night = [on(21, "23:31"), on(21, "23:32"), on(21, "23:33"), on(21, "23:34")];
      expect(await sentBy(DAY, ...night)).toEqual(REMINDED);
      expect(line.asked).toEqual([]);
    });
  });
});

describe("the day flow, with a promotional message of ops, which goes from 9 am to 9 pm alone", () => {
  const DAY = [EVENING_BEFORE, TWO_HOURS_BEFORE];
  /** The day flow with it on the way to one of its own steps, for whoever agreed to it. */
  const before = (step: string) =>
    opsPublish("day", (flow) => {
      const led = JSON.stringify(flow).replaceAll(`"next":"${step}"`, '"next":"agreed"');
      const now = JSON.parse(led.replaceAll(`"otherwise":"${step}"`, '"otherwise":"agreed"')) as FlowDefinition;
      const agreed: FlowStep = {
        ...{ id: "agreed", kind: "branch", otherwise: "theirs" },
        paths: [{ when: [{ not: "agreed_to_launches" }], next: step }],
      };
      return { ...now, steps: [...now.steps, agreed, { ...say(step), goes: "from_reminder_hour" } as FlowStep] };
    });

  beforeEach(async () => {
    await aConsent(CLIENT, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    theirs = await added(promotional());
    await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", theirs);
    await passAll(theirs);
  });

  it("goes in its hours, and the reminder right behind it", async () => {
    await before("which_reminder");
    await visitOf(on(21, "17:00"), on(22, "17:00"), {});
    const evening = [on(21, "18:00"), on(21, "18:01"), on(21, "18:02")];
    expect(await sentBy(DAY, ...evening)).toEqual(["theirs", "reminder_questions"]);
  });

  it("is let go where a call may hold their wish that we stop, and the reminder behind it still goes, once", async () => {
    await before("which_reminder");
    await visitOf(on(21, "17:00"), on(22, "17:00"), {});
    await aCallTo(CLIENT, { state: "placing" }, on(19, "12:00"));
    const evening = [on(21, "18:00"), on(21, "18:01"), on(21, "18:02"), on(21, "20:00")];
    expect(await sentBy(DAY, ...evening)).toEqual(["reminder_questions"]);
  });

  it("is let go where the reminder behind it is due that night, which still goes, once", async () => {
    await before("which_reminder");
    await visitOf(on(21, "21:10"), on(22, "17:00"), {});
    const night = [on(21, "21:11"), on(21, "21:12"), on(21, "21:13")];
    expect(await sentBy(DAY, ...night)).toEqual(["reminder_questions"]);
    expect(await sentBy(DAY, on(22, "09:00"), on(22, "09:01"), on(22, "18:00"))).toEqual(["reminder_questions"]);
  });

  it("waits for the morning until what is behind it is due, two hours before a demo at 9 am", async () => {
    await before("two_hours_before");
    await visitOf(on(21, "23:30"), on(22, "09:00"), { type: "consultation" });
    const night = [on(21, "23:31"), on(21, "23:32"), on(22, "06:59")];
    expect(await sentBy(DAY, ...night)).toEqual(["reminder_questions"]);
    const morning = [on(22, "07:00"), on(22, "07:01"), on(22, "09:00"), on(22, "09:01")];
    expect(await sentBy(DAY, ...morning)).toEqual(["reminder_questions", "soon"]);
  });
});

it("sends what ops put behind a call nobody took that evening, in the after flow, and our nudge to a fit", async () => {
  const until = { after: "visit", by: { days: 2 }, at: "19:00" } as const;
  const changed = (flow: FlowDefinition): FlowDefinition => ({
    ...flow,
    steps: flow.steps.flatMap((step): FlowDefinition["steps"] => {
      if (step.id !== "going_ahead" || step.kind !== "branch") return [step];
      return [{ ...step, otherwise: "seven" }, { id: "seven", kind: "wait", until, next: "theirs" }, say("nudge")];
    }),
  });
  // Before the demo, so that whoever had it is in this version.
  await opsPublish("after", changed, on(18, "12:00"));
  await ringsBefore("after");
  // The nudge is for those who agreed to launches.
  const agreed = { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" } as const;
  await aConsent(CLIENT, { ...agreed, created_at: on(1, "12:00").toISOString() });
  await proved();
  await visitOf(on(15, "12:00"), on(19, "12:00"), { type: "consultation", status: "completed" });
  const AFTER = [AFTER_DEMO, FIT_NUDGES];
  const before = await sentBy(AFTER, on(21, "19:00"), on(21, "19:01"), on(21, "19:02"));
  line.ends(line.asked.at(-1)?.reference ?? "", { result: "no_answer" });
  // Its next try would be at ten past nine.
  const that = await sentBy(AFTER, on(21, "19:10"), on(21, "19:11"), on(21, "19:12"));
  expect(that.slice(before.length)).toEqual(["theirs", "nudge"]);
  expect(line.asked).toHaveLength(1);
  expect(await sentBy(AFTER, on(21, "23:00"), on(22, "09:00"), on(22, "18:01"), on(23, "18:01"))).toEqual(that);
});
