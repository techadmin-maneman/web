// Whom a timed flow leaves out (src/domain/flows/): a visit that no longer counts starts no run, and one that stops
// counting after its run began has nothing sent. Each change is made on both sides of the run's start, as the query
// that enters a run and the one that reads it each ask it. NOW is Monday 21 September 2026, 12 noon in India. Everyone
// is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { markDatabase } from "../helpers.ts";
import { followUp, remindOfNextService, remindOfTomorrow } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
/** 6 pm in India, when every run is entered, and 8 pm, when Pune's messages go. */
const SIX = new Date("2026-09-21T12:30:00Z");
const EIGHT = new Date("2026-09-21T14:30:00Z");
const PUNE_AT_8 = { national: 18, cities: new Map([["Pune", 20]]) };

const run = (sql: string) => env.DB.prepare(sql).run();
const runs = () => env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs").first("n");

const FLOWS = {
  "a demo done": {
    visit: { type: "consultation", status: "completed", window_start: "2026-09-21T04:30:00.000Z" },
    pass: (now: Date) => followUp(now, { first: 2, second: 21 }, PUNE_AT_8),
  },
  "a service falling due": {
    visit: { type: "service", status: "completed", window_start: "2026-08-29T04:30:00.000Z" },
    pass: (now: Date) => remindOfNextService(now, NEXT_VISIT_DAYS, PUNE_AT_8),
  },
  "tomorrow's visit": {
    visit: { type: "service", status: "scheduled", window_start: "2026-09-22T06:30:00.000Z" },
    pass: (now: Date) => remindOfTomorrow(now, PUNE_AT_8),
  },
} as const;
type Flow = keyof typeof FLOWS;

const CALLED_OFF = "UPDATE appointments SET status = 'cancelled'";
const DELETED = "UPDATE appointments SET deleted_at = '2026-09-21T06:30:00.000Z'";
const ERASED = "UPDATE people SET erased_at = '2026-09-21T06:30:00.000Z'";
const DONE_IN_PART = `INSERT INTO visit_outcomes (id, appointment_id, started_at, ended_at, outcome, partial_reason, updated_at)
  SELECT 'part', id, window_start, window_start, 'partial', 'cannot_service', window_start FROM appointments`;
const CHANGES: readonly (readonly [Flow, string, string])[] = [
  ["a demo done", "done in part", DONE_IN_PART],
  ["a demo done", "called off", CALLED_OFF],
  ["a demo done", "deleted", DELETED],
  ["a demo done", "put on another day", "UPDATE appointments SET window_start = '2026-08-01T04:30:00.000Z'"],
  ["a demo done", "of a client erased", ERASED],
  ["a service falling due", "called off", CALLED_OFF],
  ["a service falling due", "deleted", DELETED],
  ["a service falling due", "put on another day", "UPDATE appointments SET window_start = '2026-06-01T04:30:00.000Z'"],
  ["a service falling due", "of a client erased", ERASED],
  ["tomorrow's visit", "done", "UPDATE appointments SET status = 'completed'"],
  ["tomorrow's visit", "deleted", DELETED],
  ["tomorrow's visit", "put on another day", "UPDATE appointments SET window_start = '2026-09-28T06:30:00.000Z'"],
  ["tomorrow's visit", "of a client erased", ERASED],
];

const begin = async (flow: Flow) => {
  await aVisit({ person_id: PERSON, technician_id: "t1", ...FLOWS[flow].visit });
  await run("UPDATE appointments SET service_city = 'Pune'");
};

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON });
  await aConsent(PERSON);
});

describe("a timed flow", () => {
  it.each(Object.keys(FLOWS) as Flow[])("goes after %s, once its hour comes", async (flow) => {
    await begin(flow);
    expect(await FLOWS[flow].pass(SIX)).toEqual([]);
    expect(await runs()).toBe(1);
    expect(await FLOWS[flow].pass(EIGHT)).toHaveLength(1);
  });

  it.each(CHANGES)("is not started by %s that is %s", async (flow, _change, sql) => {
    await begin(flow);
    await run(sql);
    expect(await FLOWS[flow].pass(EIGHT)).toEqual([]);
    expect(await runs()).toBe(0);
  });

  it.each(CHANGES)("sends nothing about %s that is %s since", async (flow, _change, sql) => {
    await begin(flow);
    await FLOWS[flow].pass(SIX);
    await run(sql);
    expect(await FLOWS[flow].pass(EIGHT)).toEqual([]);
  });
});
