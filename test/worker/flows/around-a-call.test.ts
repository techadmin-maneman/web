// What stands around a flow's call that rings nobody (src/domain/calls/ending-calls.ts, src/domain/flows/promotion-hours.ts):
// a promotional message behind one that ended with the day's hours goes at the next opening, one ahead of a call past its
// time holds up no reminder, a visit moved since is called about anew, and hours set wrong for a minute end nothing.
// The visit is made up; the days are of September 2026, on the clock in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { allSources, madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE, type FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { LIMITS, run } from "../calls/someone-to-call.ts";
import { LINES, type Line } from "../calls/two-providers.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { aboutTheirVisit, added, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { FIGURES, minute as told, passOf as timedPass } from "./timed-pass.ts";

const on = (day: number, time: string) => new Date(`2026-09-${String(day).padStart(2, "0")}T${time}:00+05:30`);
const PERSON = "asha";
let line: Line;
/** The hours ops set for the calls, in minutes past midnight. */
let set = LIMITS;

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

const passAt = (now: Date) => passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
const servesCalls = (now: Date, sources: readonly Source[]) =>
  serveCalls(env.DB, () => Promise.resolve(passAt(now)), sources, {
    ...{ provider: line.provider, settings: { allowlist: [] }, requestId: "calls" },
    ...{ limits: () => Promise.resolve(set), budget: createCallBudget(40) },
  });

/** A minute as the cron has it, each time given. */
async function minutes(...all: Date[]): Promise<void> {
  for (const now of all) {
    await told(now);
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
async function flowOf(...steps: FlowStep[]): Promise<void> {
  const at = on(1, "08:00").toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES ('ready', 'Ready', 90, 1, 0, '{}', ?1, ?1)`,
    at,
  );
  const definition = {
    ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [], falls: [] },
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
const step = () => env.DB.prepare("SELECT state, result FROM flow_steps_done WHERE step = 'ring'").first();

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  line = LINES[0][1]();
  set = LIMITS;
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
