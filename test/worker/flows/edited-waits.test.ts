// What a client is sent by a flow whose waits ops added to or changed (src/domain/flows/served.ts): each message goes on
// the day the page says, once, whichever wait it follows. NOW is Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO, FIT_NUDGES } from "../../../src/domain/flows/after-visit.ts";
import { moveAll } from "../../../src/domain/flows/moving.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE, FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { opsPublish } from "./edits.ts";
import { FIGURES, minute, passOf } from "./timed-pass.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const evening = (days: number) => new Date(Date.parse("2026-09-21T12:30:00Z") + days * 24 * 3_600_000);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: CLIENT });
  await aConsent(CLIENT);
  await aConsent(CLIENT, {
    purpose: "whatsapp_launches",
    notice_version: "whatsapp-launches-v1",
    granted: 1,
    created_at: "2026-09-01T06:30:00.000Z",
  });
});

const aDemo = () =>
  aVisit({
    person_id: CLIENT,
    type: "consultation",
    status: "completed",
    window_start: "2026-09-21T06:30:00.000Z",
    technician_id: "t1",
  });

/** What the client was sent, and how many days on, over a pass and a minute each evening `from` one on. */
async function sentBy(days: number, from = 0): Promise<string[]> {
  const sent: string[] = [];
  for (let day = from; day <= days; day += 1) {
    await passOf([AFTER_DEMO, FIT_NUDGES], evening(day), { held: { awaiting: new Set(), reviewLink: null } });
    await minute(evening(day));
    const { results } = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE created_at = ?1")
      .bind(evening(day).toISOString())
      .all<{ kind: string }>();
    sent.push(...results.map(({ kind }) => `${String(day)} ${kind}`));
  }
  return sent;
}

const steps =
  (change: (step: FlowStep) => FlowStep, more: readonly FlowStep[] = []) =>
  (flow: FlowDefinition) => ({
    ...flow,
    steps: [...flow.steps.map(change), ...more],
  });

it("sends what follows a wait they added", async () => {
  const added = { id: "added", kind: "wait", until: { after: "visit", by: { days: 5 } }, next: "nudge" } as const;
  await opsPublish(
    "after",
    steps((step) => (step.id === "going_ahead" ? { ...step, otherwise: "added" } : step) as FlowStep, [added]),
  );
  await aDemo();
  expect(await sentBy(9)).toEqual(["0 consultation_follow_up", "5 fit_nudge", "7 fit_last_nudge"]);
});

type Until = Extract<FlowStep, { kind: "wait" }>["until"];
/** Gives the waits whose ID begins so another time. */
const retimed = (times: Readonly<Record<string, Until>>) =>
  opsPublish(
    "after",
    steps((step) => {
      const until = Object.entries(times).find(([id]) => step.id.startsWith(id))?.[1];
      return step.kind === "wait" && until !== undefined ? { ...step, until } : step;
    }),
  );

it("sends what follows a wait made longer than the flow kept its runs", async () => {
  await retimed({ week: { after: "visit", by: { days: 12 } }, day_: { after: "visit", by: { days: 13 } } });
  await aDemo();
  expect(await sentBy(14)).toEqual(["0 consultation_follow_up", "2 fit_nudge", "12 fit_last_nudge"]);
});

it("keeps a run for a wait that counts from a message", async () => {
  const until = { after: { step: "nudge" }, by: { days: 9 } } as const;
  await opsPublish(
    "after",
    steps((step) => (step.id === "week" && step.kind === "wait" ? { ...step, until } : step)),
  );
  await aDemo();
  expect(await sentBy(13)).toEqual(["0 consultation_follow_up", "2 fit_nudge", "11 fit_last_nudge"]);
});

it.each([
  ["off", { off: true }, 0],
  ["too late to go", {}, 1],
] as const)("counts from when a message was gone past that was %s", async (_, change, from) => {
  const until = { after: { step: "nudge" }, by: { days: 4 } } as const;
  await opsPublish(
    "after",
    steps((step) => {
      if (step.id === "nudge" && step.kind === "message") return { ...step, ...change };
      return step.id === "week" && step.kind === "wait" ? { ...step, until } : step;
    }),
  );
  await aDemo();
  // Entered in time, and then nothing until the day's look: on the nudge's own day, or the day after it.
  await sentBy(0);
  await moveAll({ db: env.DB, now: evening(2 + from), log: createLogger() }, FIGURES);
  expect(await sentBy(9, 2 + from)).toEqual([`${String(6 + from)} fit_last_nudge`]);
});

it("writes to who had started before a longer first wait was published as was said then, and to one after by the new", async () => {
  await aDemo();
  await retimed({ few_hours: { after: "visit", by: { days: 1 } } });
  const later = "2026-09-21T09:30:00.000Z";
  await aVisit({
    person_id: CLIENT,
    type: "consultation",
    status: "completed",
    window_start: later,
    synced_at: later,
    technician_id: "t1",
  });
  const sent: number[] = [];
  for (const day of [0, 1, 2]) sent.push((await passOf([AFTER_DEMO], evening(day))).length);
  expect(sent).toEqual([1, 1, 0]);
});

it("sends what follows a wait that counts from a message, by when that went", async () => {
  const until = { after: { step: "nudge" }, by: { days: 4 } } as const;
  const added = { id: "added", kind: "wait", until, next: "still_going_ahead" } as const;
  await opsPublish("after", (flow) => ({
    ...flow,
    steps: flow.steps.flatMap((step): FlowStep[] => {
      if (step.id === "week") return [added];
      return [step.id === "nudge" && step.kind === "message" ? { ...step, next: "added" } : step];
    }),
  }));
  await aDemo();
  expect(await sentBy(9)).toEqual(["0 consultation_follow_up", "2 fit_nudge", "6 fit_last_nudge"]);
});

/** Ten and a half hours before the reminder hour's pass: 8 in the morning. */
const morning = (days: number) => new Date(evening(days).getTime() - 10 * 3_600_000);
const goes = (id: string, when: "any_time" | "from_reminder_hour") =>
  steps((step) => (step.id === id && step.kind === "message" ? { ...step, goes: when } : step));

it("sends a message set to go at once before the reminder hour, and the one after it from that hour", async () => {
  // Two days on in hours, as a message at once after a wait in days would go at midnight.
  const inHours = steps((step) =>
    step.id === "two_days" && step.kind === "wait" ? { ...step, until: { after: "visit", by: { hours: 40 } } } : step,
  );
  await opsPublish("after", (flow) => goes("nudge", "any_time")(inHours(flow)));
  await aDemo();
  const sent = async (now: Date) =>
    (await passOf([AFTER_DEMO, FIT_NUDGES], now, { held: { awaiting: new Set(), reviewLink: null } })).length;
  expect(await sent(evening(0))).toBe(1);
  expect([await sent(morning(2)), await sent(morning(7)), await sent(evening(7))]).toEqual([1, 0, 1]);
});

/** Puts in force what the page cannot make yet: a call, or another hour for a message whose words name a time. */
async function brought(flow: string, change: (flow: FlowDefinition) => FlowDefinition): Promise<void> {
  const newest = "SELECT definition FROM flow_versions WHERE flow_id = ?1 ORDER BY version DESC LIMIT 1";
  const text = await env.DB.prepare(newest).bind(flow).first<string>("definition");
  await env.DB.prepare(
    "INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES (?1, 99, ?2, ?3, ?4)",
  )
    .bind(flow, NOW.toISOString(), ENGINE, JSON.stringify(change(FlowDefinition.parse(JSON.parse(text ?? "")))))
    .run();
}

it("begins a call before the reminder hour, to be placed in hours of its own", async () => {
  const call: FlowStep = {
    id: "ring",
    kind: "call",
    script: { en: "Hello from Mane Man", hi: "" },
    asks: [],
    tries: 1,
    hours_apart: 1,
    hours: { from: 10, to: 12 },
    longest: { days: 1 },
    if_none: "going_ahead",
    next: "going_ahead",
  };
  await brought(
    "after",
    steps((step) => (step.id === "two_days" && step.kind === "wait" ? { ...step, next: "ring" } : step), [call]),
  );
  await aDemo();
  await passOf([AFTER_DEMO, FIT_NUDGES], evening(0));
  await passOf([AFTER_DEMO, FIT_NUDGES], morning(2));
  expect(await env.DB.prepare("SELECT state FROM flow_steps_done WHERE step = 'ring'").first("state")).toBe("waiting");
});

it("holds the reminder two hours before a demo for the reminder hour of its city, where it is set to wait", async () => {
  await brought("day", goes("soon", "from_reminder_hour"));
  // At 7 in the evening.
  await aVisit({ person_id: CLIENT, type: "consultation", window_start: "2026-09-21T13:30:00.000Z" });
  const hours = { national: 20, cities: new Map([["Gurgaon", 18]]) };
  const soon = (minutes: number) =>
    passOf([TWO_HOURS_BEFORE], new Date(evening(0).getTime() + minutes * 60_000), { hours });
  expect([await soon(-15), await soon(0)].map((sent) => sent.length)).toEqual([0, 1]);
});

it("sends the evening reminder once a day, though ops moved one of its texts to follow another", async () => {
  // Someone with questions left gets the one that asks them, and comes to the plain one the same evening.
  await opsPublish("day", (flow) => ({
    ...flow,
    steps: flow.steps.map((step): FlowStep => {
      if (step.kind === "branch" && step.id === "which_reminder") return { ...step, otherwise: "demo_soon" };
      if (step.kind === "branch" && step.id === "demo_soon") return { ...step, otherwise: "reminder" };
      return step.id === "reminder" && step.kind === "message" ? { ...step, next: "end" } : step;
    }),
  }));
  await aVisit({ person_id: CLIENT, type: "service", window_start: "2026-09-22T06:30:00.000Z", technician_id: "t1" });
  const sent: number[] = [];
  for (const quarter of [0, 1, 2])
    sent.push((await passOf([EVENING_BEFORE], new Date(evening(0).getTime() + quarter * 900_000))).length);
  expect(sent).toEqual([1, 0, 0]);
  expect(await env.DB.prepare("SELECT outcome FROM flow_runs").first("outcome")).toBe("done");
});

describe("a visit moved once it was reminded of, where ops took what asks that off the flow", () => {
  const next = "2026-09-22T06:30:00.000Z";
  const at = (hours: number) => new Date(evening(0).getTime() + hours * 3_600_000);
  const moveTo = (start: string) => env.DB.prepare("UPDATE appointments SET window_start = ?1").bind(start).run();
  beforeEach(async () => {
    await opsPublish(
      "day",
      steps((step) =>
        step.id === "which_reminder" && step.kind === "branch" ? { ...step, paths: step.paths.slice(1) } : step,
      ),
    );
  });

  it("to another hour of that day has no second reminder that evening", async () => {
    await aVisit({ person_id: CLIENT, type: "service", window_start: next, technician_id: "t1" });
    expect(await passOf([EVENING_BEFORE], at(0))).toHaveLength(1);
    await moveTo("2026-09-22T09:30:00.000Z");
    expect(await passOf([EVENING_BEFORE], at(1))).toEqual([]);
    expect(await passOf([EVENING_BEFORE], at(1.25))).toEqual([]);
  });

  it("to another day is reminded of the evening before that one", async () => {
    await aVisit({ person_id: CLIENT, type: "service", window_start: next, technician_id: "t1" });
    expect(await passOf([EVENING_BEFORE], at(0))).toHaveLength(1);
    await moveTo("2026-09-24T06:30:00.000Z");
    expect(await passOf([EVENING_BEFORE], at(1))).toEqual([]);
    expect(await passOf([EVENING_BEFORE], evening(2))).toHaveLength(1);
  });

  it("to later the same day is reminded of again two hours before, for a demo", async () => {
    await aVisit({ person_id: CLIENT, type: "consultation", window_start: at(-2.5).toISOString() });
    const soon = (hours: number) => passOf([TWO_HOURS_BEFORE], at(hours), { held: { awaiting: new Set() } });
    expect(await soon(-4.5)).toHaveLength(1);
    await moveTo(at(2).toISOString());
    expect(await soon(0)).toHaveLength(1);
  });
});
