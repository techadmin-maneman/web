// What a person's Timeline says of the visits asked for on a call to us (src/domain/calls/came-of-calls.ts): the visit it
// booked or moved, whose doing each was, and what they were told is so and is not. Everyone in it is made up.

import { beforeEach, describe, expect, it } from "vitest";
import { TASK_LAPSE_DAYS } from "../../../src/policy/tasks.ts";
import { fakeDependencies, markDatabase } from "../basics.ts";
import { IMRAN, technician, visit } from "../booking/client-booking-fixtures.ts";
import { aHold, aPerson } from "../fixtures/index.ts";
import { appFor, request, savedAddress } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { SERVED } from "./asked-on-a-call.ts";
import { keptToUs } from "./kept-to-us.ts";
import { after, MOBILE, PERSON, run } from "./someone-to-call.ts";

const CALL = "55555555-5555-4555-8555-5555555555e1";
const [FRIDAY, SATURDAY] = ["2026-10-09T06:00:00.000Z", "2026-10-10T06:00:00.000Z"];
/** In minutes on: a task just lapsed off the board, and one its queue reads no more. */
const [LAPSED, GONE] = [2, 10].map((days) => (TASK_LAPSE_DAYS + days) * 24 * 60);
const iso = (minutes: number) => after(minutes).toISOString();

beforeEach(async () => {
  await markDatabase();
  await insertPerson(PERSON, MOBILE);
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await savedAddress(PERSON, SERVED);
});

interface Line {
  readonly kind: string;
  readonly event?: string;
  readonly by: { readonly side: string };
  readonly led_to?: unknown;
  readonly visit?: unknown;
}
const lines = async (minutes = 10): Promise<Line[]> => {
  const app = appFor("local", fakeDependencies({ now: () => after(minutes) }), {}, "ops");
  return (await (await request(app, `/api/clients/${PERSON}/timeline`)).json<{ lines: Line[] }>()).lines;
};
const call = async (minutes = 10) => {
  const { led_to: ledTo, visit: its } = (await lines(minutes)).find(({ kind }) => kind === "call_to_us") ?? {};
  return { ledTo, visit: its };
};
const sides = async () =>
  (await lines()).filter(({ kind }) => kind === "visit").map(({ event, by }) => `${event ?? ""} ${by.side}`);

const hold = (startsAt: string, more: object) =>
  aHold({
    ...{ person_id: PERSON, technician_id: IMRAN, starts_at: startsAt, call_id: CALL, state: "booked" },
    ...{ created_at: iso(0), confirmed_at: iso(0), ...more },
  });
const demo = async (startsAt = FRIDAY, more: object = {}) => {
  const id = await visit(PERSON, "consultation", "scheduled", startsAt, IMRAN);
  await hold(startsAt, { type: "consultation", appointment_id: id, ...more });
  return id;
};
const says = (what: "demo" | "move", startsAt: string, at = 0) =>
  run(
    "INSERT INTO late_yeses (call_id, what, starts_at, asked_at) VALUES (?1, ?2, ?3, ?4)",
    ...[CALL, what, startsAt, iso(at)],
  );
const left = (group: string) =>
  run(
    `INSERT INTO task_exits (id, task_group, subject_id, episode, person_id, how, closed_at)
     VALUES ('exit', ?1, ?2, '', ?3, 'other', ?4)`,
    ...[group, CALL, PERSON, iso(8)],
  );
const DEMO = { did: "booked", type: "consultation", starts_at: FRIDAY, cancelled: false };

describe("what a call to us booked or moved", () => {
  it("is the demo as it stands, by our assistant, and called off once it is", async () => {
    await keptToUs(CALL);
    expect(await call()).toEqual({ ledTo: [], visit: null });
    await demo();
    expect(await call()).toEqual({ ledTo: [], visit: DEMO });
    expect(await sides()).toEqual(["booked assistant"]);
    await run("UPDATE appointments SET window_start = ?1", SATURDAY);
    expect((await call()).visit).toEqual({ ...DEMO, starts_at: SATURDAY });
    await run("UPDATE appointments SET status = 'cancelled'");
    expect((await call()).visit).toEqual({ ...DEMO, starts_at: SATURDAY, cancelled: true });
  });

  it("is the visit it moved, by our assistant, whoever booked it", async () => {
    await keptToUs(CALL);
    const id = await visit(PERSON, "service", "scheduled", SATURDAY, IMRAN);
    const move = { appointment_id: id, moves_appointment_id: id, move_kind: "move" };
    const { id: held } = await hold(SATURDAY, move);
    await run(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, hold_id, created_at)
       VALUES ('m', ?1, ?2, 'moved', 'free', ?3, ?4, ?5, ?6)`,
      ...[id, PERSON, FRIDAY, SATURDAY, String(held), iso(0)],
    );
    expect((await call()).visit).toEqual({ did: "moved", type: "service", starts_at: SATURDAY, cancelled: false });
    expect((await sides()).sort()).toEqual(["booked client", "moved assistant"]);
  });

  it("is one still on its way to be booked, never one let go, nor another person's", async () => {
    await keptToUs(CALL);
    await hold(FRIDAY, { type: "consultation", state: "released" });
    const another = String((await aPerson({ name: "Kabir Sood" })).id);
    await hold(SATURDAY, { type: "consultation", person_id: another });
    expect((await call()).visit).toBeNull();
    await hold(FRIDAY, { type: "consultation", state: "held" });
    expect((await call()).visit).toEqual(DEMO);
  });
});

describe("what they were told is so and is not", () => {
  beforeEach(() => keptToUs(CALL));

  it("is Care's to put right while the task is open, and closed once it lapsed or left", async () => {
    await says("demo", FRIDAY);
    expect(await call()).toEqual({ ledTo: [{ group: "told_booked", open: true }], visit: null });
    expect((await call(LAPSED)).ledTo).toEqual([{ group: "told_booked", open: false }]);
    await left("told_booked");
    await run(
      `INSERT INTO task_closures (task_group, subject_id, closed_by, closed_at) VALUES ('told_booked', ?1, 'priya@maneman.in', ?2)`,
      ...[CALL, iso(8)],
    );
    expect((await call()).ledTo).toEqual([{ group: "told_booked", open: false }]);
  });

  it.each([
    ["the demo booked by Care for that time", "demo", "told_booked", FRIDAY],
    ["the demo booked by Care for another", "demo", "told_booked", SATURDAY],
    ["the visit moved by Care to that time", "move", "told_moved", FRIDAY],
  ] as const)("is said no more once put right, whoever did it: %s", async (_, what, group, startsAt) => {
    await says(what, FRIDAY);
    await left(group);
    expect((await call()).ledTo).toEqual([{ group, open: true }]);
    const id = await visit(PERSON, "consultation", "scheduled", startsAt, IMRAN);
    if (what === "demo") await hold(startsAt, { call_id: null, appointment_id: id, confirmed_at: iso(7) });
    expect(await call()).toEqual({ ledTo: [], visit: null });
  });

  it("is open though a hold let go had the very time", async () => {
    const id = await visit(PERSON, "service", "scheduled", FRIDAY, IMRAN);
    await hold(SATURDAY, { state: "released", moves_appointment_id: id, move_kind: "move" });
    await says("move", SATURDAY);
    expect(await call()).toEqual({ ledTo: [{ group: "told_moved", open: true }], visit: null });
    await left("told_moved");
    expect((await call(GONE)).ledTo).toEqual([{ group: "told_moved", open: false }]);
  });

  it("is still so where an earlier move on the call had the time they asked to go back to", async () => {
    const id = await visit(PERSON, "service", "scheduled", FRIDAY, IMRAN);
    await hold(SATURDAY, { appointment_id: id, moves_appointment_id: id, move_kind: "move" });
    await says("move", SATURDAY, 2);
    expect(await call()).toMatchObject({ ledTo: [{ group: "told_moved", open: true }], visit: { did: "moved" } });
    await left("told_moved");
    expect((await call(GONE)).ledTo).toEqual([{ group: "told_moved", open: false }]);
  });

  it("is nothing where the time was booked after all, though a task came and went", async () => {
    await says("demo", FRIDAY);
    await left("told_booked");
    await demo();
    expect(await call()).toEqual({ ledTo: [], visit: DEMO });
  });
});
