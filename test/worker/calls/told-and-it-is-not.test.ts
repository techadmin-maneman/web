// Whoever was told on a call that WhatsApp will confirm, and has nothing booked or moved, on Care's board
// (src/domain/calls/late-yes-tasks.ts). Everyone in it is made up. The yes is said at NOW, Monday 5 October 2026.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { snoozedNow } from "../../../src/domain/ops/task-snoozes.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { IMRAN, SANDEEP, technician, visit } from "../booking/client-booking-fixtures.ts";
import { aHold } from "../fixtures/index.ts";
import { savedAddress } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { SERVED } from "./asked-on-a-call.ts";
import { heardToUs, keptToUs } from "./kept-to-us.ts";
import { after, logged, MOBILE, PERSON, run } from "./someone-to-call.ts";

const [CALL, AGAIN] = ["55555555-5555-4555-8555-5555555555d1", "55555555-5555-4555-8555-5555555555d2"];
const [FRIDAY, SATURDAY, SUNDAY] = ["2026-10-09", "2026-10-10", "2026-10-11"].map((day) => `${day}T06:00:00.000Z`) as [
  string,
  string,
  string,
];
type What = "demo" | "move";
const iso = (minutes: number) => after(minutes).toISOString();

/** What they said yes to on the call `call`, so many minutes on. */
const says = (what: What, startsAt: string, { call = CALL, at = 0, of = null as string | null, why = "" } = {}) =>
  run(
    `INSERT INTO late_yeses (call_id, what, starts_at, asked_at, why, visit_id, was_start)
     VALUES (?1, ?2, ?3, ?4, NULLIF(?5, ''), NULLIF(?6, ''), IIF(?6 = '', NULL, ?7))`,
    ...[call, what, startsAt, iso(at), why, of ?? "", FRIDAY],
  );
const board = async (at = 10, scope = {}) =>
  (await outstandingTasks(env.DB, after(at), TASK_SLA_HOURS, scope)).tasks.filter(({ group }) =>
    ["told_booked", "told_moved"].includes(group),
  );
const isTask = async (at = 10) => (await board(at)).length === 1;
/** A hold of theirs, confirmed so many minutes on, for `startsAt`. */
const hold = (at: number, startsAt: string, more: object = {}) =>
  aHold({ person_id: PERSON, technician_id: IMRAN, starts_at: startsAt, confirmed_at: iso(at), ...more });
const booked = async (at: number, startsAt: string, more: object = {}) => {
  const id = await visit(PERSON, "consultation", "scheduled", startsAt, IMRAN);
  await hold(at, startsAt, { state: "booked", appointment_id: id, ...more });
  return id;
};
const cancelled = async (id: string, at: number) => {
  await run("UPDATE appointments SET status = 'cancelled' WHERE id = ?1", id);
  await run(
    `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, created_at)
     VALUES ('c-' || ?1, ?1, ?2, 'cancelled', 'free', ?3, ?4)`,
    ...[id, PERSON, FRIDAY, iso(at)],
  );
};
/** Ops' own move, or with no change of start the evening's re-plan. */
const dispatched = async (id: string, at: number, start: string) => {
  await run(
    `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start, reason,
       actor, created_at, updated_at, write_state)
     SELECT 'd-' || id, id, technician_id, technician_id, window_start, ?2, 'client_asked', 'ops', ?3, ?3, 'written'
       FROM appointments WHERE id = ?1`,
    ...[id, start, iso(at)],
  );
  await run("UPDATE appointments SET window_start = ?2 WHERE id = ?1", id, start);
};

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await savedAddress(PERSON, SERVED);
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANDEEP, "Sandeep Rawat", "SR");
  await keptToUs(CALL);
});

describe("told a demo is booked", () => {
  it("is Care's five minutes on, with what they were told and whether the time went, due in four hours", async () => {
    await says("demo", SATURDAY, { why: "taken" });
    expect(await board(4)).toEqual([]);
    expect(await board(5)).toMatchObject([
      {
        ...{ id: CALL, group: "told_booked", since: iso(0), due: iso(240), visit: null },
        person: { id: PERSON, name: "Karan Bhatia", mobile: MOBILE },
        facts: { group: "told_booked", to: SATURDAY, taken: true, no_calls: false },
      },
    ]);
  });

  const cases: [string, boolean, () => Promise<unknown>][] = [
    ["nothing of theirs", true, () => Promise.resolve()],
    ["the demo, whoever booked it", false, () => visit(PERSON, "consultation", "scheduled", SATURDAY, IMRAN)],
    ["a no-show at that time", false, () => visit(PERSON, "consultation", "terminated", SATURDAY, IMRAN)],
    ["a visit at another time, there before", true, () => booked(-60, FRIDAY)],
    ["a demo booked since", false, () => booked(3, FRIDAY)],
    ["one said before it that landed after", true, () => booked(-1, FRIDAY, { call_id: CALL })],
    ["its own hold on its way", false, () => hold(0, SATURDAY, { state: "held", call_id: CALL })],
    ["a later hold of the call's on its way", false, () => hold(2, SUNDAY, { state: "held", call_id: CALL })],
    ["its own hold let go", true, () => hold(0, SATURDAY, { state: "released", call_id: CALL })],
    ["the demo booked, then called off since", false, async () => cancelled(await booked(0, SATURDAY), 4)],
    ["one at that time called off before", true, async () => cancelled(await booked(-90, SATURDAY), -60)],
    ["a call that reached them", false, () => logged("l", "spoke", 5)],
    ["a call nobody took", true, () => logged("l", "no_answer", 5)],
    ["a call that reached them before", true, () => logged("l", "spoke", -5)],
    ["another's demo at that time", true, () => visit(null, "consultation", "scheduled", SATURDAY, IMRAN)],
  ];
  it.each(cases)("with %s: a task %s", async (_, is, since) => {
    await says("demo", SATURDAY);
    await since();
    expect(await isTask()).toBe(is);
  });

  it("stays once they ask not to be called, and says so", async () => {
    await says("demo", SATURDAY);
    await run("INSERT INTO call_stops (id, person_id, source, at) VALUES ('s', ?1, 'on_call', ?2)", PERSON, iso(3));
    expect(await board()).toMatchObject([{ facts: { no_calls: true } }]);
  });

  it("goes with whoever is erased", async () => {
    await says("demo", SATURDAY);
    await run("UPDATE people SET erased_at = ?2 WHERE id = ?1", PERSON, iso(1));
    expect(await board()).toEqual([]);
  });

  it("is one for each person, of the last they said yes to", async () => {
    await keptToUs(AGAIN, { at: 20 });
    await says("demo", SATURDAY);
    await says("move", SUNDAY, { call: AGAIN, at: 20 });
    expect((await board(22)).map(({ id }) => id)).toEqual([CALL]);
    expect((await board(30)).map(({ id }) => id)).toEqual([AGAIN]);
  });
});

describe("told a visit is moved", () => {
  const service = (status = "scheduled", at = FRIDAY) => visit(PERSON, "service", status, at, IMRAN);

  it("is Care's, with the visit it still is, and due no later than that", async () => {
    const id = await service("scheduled", iso(90));
    await says("move", SUNDAY, { of: id });
    const facts = { to: SUNDAY, visit_id: id, still: iso(90), kind: "service", has_visits: true };
    expect(await board()).toMatchObject([
      { group: "told_moved", due: iso(90), visit: { id, starts_at: iso(90) }, facts },
    ]);
  });

  it.each([
    ["one", 1, true],
    ["two", 2, true],
    ["none", 0, false],
  ] as const)("whose visit was never read is of the one they have, where they have %s", async (_, count, has) => {
    const ids = [];
    for (const at of [FRIDAY, SATURDAY].slice(0, count)) ids.push(await service("scheduled", at));
    await says("move", SUNDAY);
    const id = count === 1 ? ids[0] : null;
    expect(await board()).toMatchObject([
      { visit: count === 1 ? { id } : null, facts: { visit_id: id, has_visits: has } },
    ]);
  });

  it("never names somebody else's visit, nor its kind", async () => {
    const other = "55555555-5555-4555-8555-5555555555d8";
    await insertPerson(other, "+919810000077", "Farhan Ali");
    await says("move", SUNDAY, { of: await visit(other, "service", "scheduled", FRIDAY, SANDEEP) });
    expect(await board()).toMatchObject([{ visit: null, facts: { visit_id: null, kind: null, has_visits: false } }]);
  });

  it("whose visit was gone before keeps its kind, and says they have none", async () => {
    await says("move", SUNDAY, { of: await service("completed") });
    expect(await board()).toMatchObject([
      { visit: null, facts: { visit_id: null, still: null, kind: "service", has_visits: false } },
    ]);
  });

  const cases: [string, boolean, (id: string) => Promise<unknown>][] = [
    ["the evening's re-plan", true, (id) => dispatched(id, 4, FRIDAY)],
    ["ops' move since", false, (id) => dispatched(id, 4, SATURDAY)],
    ["ops' move there before they asked", false, (id) => dispatched(id, -4, SUNDAY)],
    ["ops' move elsewhere before they asked", true, (id) => dispatched(id, -4, SATURDAY)],
    ["it called off since", false, (id) => cancelled(id, 4)],
    [
      "there and back on the call, the first of them booked",
      true,
      (id) => hold(-5, SUNDAY, { state: "booked", call_id: CALL, appointment_id: id, moves_appointment_id: id }),
    ],
    [
      "a move said later",
      false,
      (id) => hold(2, SATURDAY, { state: "booked", appointment_id: id, moves_appointment_id: id }),
    ],
  ];
  it.each(cases)("with %s: a task %s", async (_, is, since) => {
    const id = await service();
    await says("move", SUNDAY, { of: id });
    await since(id);
    expect(await isTask()).toBe(is);
  });
});

describe("on a call to us that is not settled", () => {
  beforeEach(async () => {
    await run("DELETE FROM calls");
    await heardToUs(CALL, MOBILE);
    await says("demo", SATURDAY);
  });

  it("is a task an hour on, and the same one once it is settled", async () => {
    expect(await board(59)).toEqual([]);
    expect(await board(60)).toMatchObject([{ id: CALL, person: { id: PERSON } }]);
    await run("UPDATE calls_to_us SET settled_at = ?1, mobile_e164 = NULL, ask_at = NULL", iso(61));
    await keptToUs(CALL);
    expect(await board(62)).toMatchObject([{ id: CALL, person: { id: PERSON } }]);
  });

  it("stays theirs once the number is another's, and is read by staff of their city alone", async () => {
    await run("UPDATE calls_to_us SET let_go_by = ?1", PERSON);
    await run("UPDATE people SET mobile_e164 = '+919810000418' WHERE id = ?1", PERSON);
    await insertPerson("55555555-5555-4555-8555-5555555555d9", MOBILE, "Farhan Ali");
    const within = (city: string) => board(60, { reach: () => ({ kind: "cities", cities: new Set([city]) }) });
    const [city = ""] = (
      await env.DB.prepare("SELECT city FROM serviceable_pincodes WHERE pincode = ?1").bind(SERVED).raw<[string]>()
    ).map(([name]) => name);
    expect(await within(city)).toMatchObject([{ person: { id: PERSON } }]);
    expect(await within("Nowhere")).toEqual([]);
  });

  it("stays closed or snoozed once it is settled, until something is said yes to again", async () => {
    const close = (at: number) =>
      run(
        `INSERT OR REPLACE INTO task_closures (id, task_group, subject_id, closed_by, closed_at)
         VALUES ('t', 'told_booked', ?1, 'neha@example.com', ?2)`,
        ...[CALL, iso(at)],
      );
    await run(
      `INSERT INTO task_snoozes (task_group, subject_id, episode, task_since, until, snoozed_by, snoozed_at)
       VALUES ('told_booked', ?1, '', ?2, ?3, 'neha@example.com', ?4)`,
      ...[CALL, iso(0), iso(900), iso(61)],
    );
    await run("UPDATE calls_to_us SET settled_at = ?1, mobile_e164 = NULL, ask_at = NULL", iso(62));
    await keptToUs(CALL);
    expect((await snoozedNow(env.DB, after(63))).size).toBe(1);
    expect(await board(63, { awake: true })).toEqual([]);
    await close(64);
    expect(await board(65)).toEqual([]);
    await run("UPDATE late_yeses SET asked_at = ?1", iso(70));
    expect(await board(80, { awake: true })).toHaveLength(1);
  });
});
