// A message that goes at once after a wait with a time of day (src/policy/flow-night.ts), in a flow ops made, minute by
// minute. NOW is Monday 21 September 2026, 6 pm in India. The person is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE, FlowDefinition } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { FIGURES } from "./timed-pass.ts";

/** A time on the clock in India, `day` of September. */
const on = (day: number, time: string) => new Date(`2026-09-${String(day)}T${time}:00+05:30`);
const CLIENT = "asha";

/** A flow on since 5:50 pm that says a thing at once after a wait for a time before the visit. */
async function aFlow(by: { days: number } | { hours: number }, at?: string): Promise<void> {
  const since = on(21, "17:50").toISOString();
  const until = { before: "visit", by, ...(at === undefined ? {} : { at }) };
  const definition = {
    ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [], falls: [] },
    steps: [
      { id: "eve", kind: "wait", until, next: "say" },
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

const booked = (at: Date, visit: Date) =>
  aVisit({
    ...{ id: "v", person_id: CLIENT, technician_id: "t1", type: "service" },
    ...{ window_start: visit.toISOString(), first_seen_at: at.toISOString() },
  });

/** How many messages have been written by each of these minutes. */
async function byMinutes(...minutes: Date[]): Promise<number[]> {
  const counts: number[] = [];
  for (const now of minutes) {
    const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
    await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
    counts.push((await env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages").first<number>("n")) ?? -1);
  }
  return counts;
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: CLIENT, mobile_e164: "+919810000001" });
  await aConsent(CLIENT);
});

const NIGHT = [on(21, "23:30"), on(21, "23:31"), on(22, "00:10"), on(22, "08:59"), on(22, "09:00"), on(22, "09:01")];

it("goes as the hours open where a visit booked at 11:29 pm was past the wait's time already", async () => {
  await aFlow({ days: 1 }, "10:00");
  await booked(on(21, "23:29"), on(22, "17:00"));
  expect(await byMinutes(...NIGHT)).toEqual([0, 0, 0, 0, 1, 1]);
});

it("goes as the hours open where a visit was brought forward past the wait's time at 11:29 pm", async () => {
  await aFlow({ days: 1 }, "10:00");
  await booked(on(21, "17:59"), on(25, "17:00"));
  expect(await byMinutes(on(21, "18:00"), on(21, "23:28"))).toEqual([0, 0]);
  await env.DB.prepare("UPDATE appointments SET window_start = ?1").bind(on(22, "17:00").toISOString()).run();
  expect(await byMinutes(...NIGHT)).toEqual([0, 0, 0, 0, 1, 1]);
});

it("is kept from a visit booked just after a wait's time of 9 pm", async () => {
  await aFlow({ days: 1 }, "21:00");
  await booked(on(21, "21:04"), on(22, "17:00"));
  expect(await byMinutes(on(21, "21:05"), on(22, "08:59"), on(22, "09:00"))).toEqual([0, 0, 1]);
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
