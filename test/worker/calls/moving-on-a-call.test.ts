// A visit moved during a call (src/domain/calls/moving-on-a-call.ts): only the one of whoever the call is with, only where it is
// free, and said to be moved only where it is. NOW is Monday 5 October 2026. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { IMRAN, SANDEEP, technician, visit } from "../booking/client-booking-fixtures.ts";
import { aHold, aPerson } from "../fixtures/index.ts";
import { savedAddress } from "../helpers.ts";
import {
  type Answer,
  asksWith,
  type By,
  CARE,
  calls,
  FRIDAY,
  rings,
  SERVED,
  setUp,
  TUESDAY,
} from "./asked-on-a-call.ts";
import { approve } from "./made-up-agents.ts";
import { heldAt, heldFor } from "./slow-database.ts";
import { NOW, PERSON, run } from "./someone-to-call.ts";

const FRIDAY_AT = "2026-10-09T06:00:00.000Z";
const SATURDAY = "2026-10-10";
const said = (day: string, time: string, words: string) => ({ day, time, said: words });
const ON_FRIDAY = said(FRIDAY, "11:30", "Fri 9 Oct, 11:30 am");
const ON_SATURDAY = said(SATURDAY, "15:00", "Sat 10 Oct, 3 pm");
const SATURDAY_AT = "2026-10-10T09:30:00.000Z";

let logs: Awaited<ReturnType<typeof setUp>>;
beforeEach(async () => {
  logs = await setUp();
  await approve("calls_to_us", { books: "move" });
  await run(
    "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us')",
  );
  await savedAddress(PERSON, SERVED);
});

const moves = async (reference: string, more: object = {}, by: By = {}): Promise<Answer> =>
  (await asksWith("move", JSON.stringify({ reference, day: SATURDAY, time: "15:00", ...more }), by)).body;
const times = async (reference: string, more: object = {}): Promise<Answer> =>
  (await asksWith("times", JSON.stringify({ reference, ...more }))).body;
const service = (startsAt = FRIDAY_AT, status = "scheduled") => visit(PERSON, "service", status, startsAt, IMRAN);
const all = async <Row>(sql: string): Promise<Row[]> => (await env.DB.prepare(sql).all<Row>()).results;
const count = async (from: string) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${from}`).first<number>("n")) ?? 0;
const starts = async () =>
  (await all<{ at: string }>("SELECT window_start AS at FROM appointments ORDER BY window_start")).map(({ at }) => at);
const nothingMoved = async () => [await count("slot_holds"), await count("visit_changes")];

describe("a visit moved", () => {
  it("is at the new time, by that call, with one line, one message and one entry", async () => {
    const id = await service();
    const reference = await rings();
    expect(await moves(reference, { messages: true })).toEqual({
      answer: "moved",
      visit: ON_SATURDAY,
      messages: "yes",
    });
    const [call = ""] = reference.split(".");
    expect(await starts()).toEqual([SATURDAY_AT]);
    expect(await all("SELECT state, call_id, moves_appointment_id AS moves, technician_id FROM slot_holds")).toEqual([
      { state: "booked", call_id: call, moves: id, technician_id: IMRAN },
    ]);
    expect(await all("SELECT was_start, now_start, notice FROM visit_changes")).toEqual([
      { was_start: FRIDAY_AT, now_start: SATURDAY_AT, notice: "free" },
    ]);
    expect(await all("SELECT kind FROM outbound_messages")).toEqual([{ kind: "reschedule_confirmation" }]);
    const [entry] = await all<{ actor: string; detail: string }>(
      "SELECT actor, detail FROM audit_log WHERE action = 'visit.move'",
    );
    expect(JSON.parse(entry?.detail ?? "{}")).toMatchObject({ call, visit: id });
    expect(entry?.actor).toContain("calls");
  });

  it("is moved once however often it is asked, to tomorrow too, where moving it again would have a charge", async () => {
    await technician(SANDEEP, "Sandeep Rawat", "SR");
    await service();
    const reference = await rings();
    const tomorrow = { day: TUESDAY, time: "11:30" };
    const both = await Promise.all([moves(reference, tomorrow), moves(reference, tomorrow)]);
    for (const each of [...both, await moves(reference, tomorrow)]) expect(each.answer).toBe("moved");
    expect(await starts()).toEqual(["2026-10-06T06:00:00.000Z"]);
    expect([await count("visit_changes"), await count("outbound_messages")]).toEqual([1, 1]);
    expect(await count("audit_log WHERE action = 'visit.move'")).toBe(1);
    expect((await moves(reference)).answer).toBe("late");
  });

  it("is a demo moved free, however late", async () => {
    await visit(PERSON, "consultation", "scheduled", "2026-10-06T06:00:00.000Z", IMRAN);
    expect((await moves(await rings())).answer).toBe("moved");
  });

  it("keeps their no, and says no message will go", async () => {
    await service();
    expect(await moves(await rings(), { messages: false })).toMatchObject({ answer: "moved", messages: "no" });
    expect(await all("SELECT granted FROM consents WHERE purpose = 'whatsapp_visits'")).toEqual([{ granted: 0 }]);
  });

  it("is never another's, whatever is sent with it, and nothing logged says whose it is", async () => {
    const another = String((await aPerson({ name: "Kabir Sood" })).id);
    const id = await visit(another, "service", "scheduled", FRIDAY_AT, IMRAN);
    const reference = await rings();
    const sent = { person_id: another, visit: id, appointment_id: id, pincode: SERVED, name: "Kabir Sood" };
    expect(await moves(reference, sent)).toEqual({ answer: "no_visit" });
    expect(await starts()).toEqual([FRIDAY_AT]);
    for (const each of [reference, another, "Kabir", SERVED]) expect(JSON.stringify(logs)).not.toContain(each);
  });
});

describe("what they have", () => {
  it.each<[string, () => Promise<unknown>, Answer]>([
    ["nothing to come", () => Promise.resolve(), { answer: "no_visit" }],
    ["one done", () => service("2026-10-05T03:30:00.000Z", "completed"), { answer: "no_visit" }],
    ["one left open from a day gone by", () => service("2026-10-02T06:00:00.000Z"), { answer: "no_visit" }],
    ["two to come", async () => [await service(), await service("2026-10-14T06:00:00.000Z")], CARE],
    ["one whose time has passed today", () => service("2026-10-05T03:30:00.000Z"), CARE],
    ["one under way", () => service(FRIDAY_AT, "in_progress"), CARE],
    [
      "one with no technician",
      async () => [await service(), await run("UPDATE appointments SET technician_id = NULL")],
      CARE,
    ],
    ["one at that time already", () => service(SATURDAY_AT), { answer: "has_visit", visit: ON_SATURDAY }],
    [
      "one where we no longer come",
      async () => [await service(), await run("UPDATE serviceable_pincodes SET served = 0")],
      CARE,
    ],
    [
      "one it costs to move now",
      () => service("2026-10-06T03:30:00.000Z"),
      {
        answer: "late",
        visit: said(TUESDAY, "09:00", "tomorrow, Tue 6 Oct, 9 am"),
      },
    ],
  ])("is answered where it is %s, and nothing is moved", async (_what, make, answer) => {
    await make();
    const before = await starts();
    expect(await moves(await rings())).toMatchObject({ answer: answer.answer });
    expect([await nothingMoved(), await starts()]).toEqual([[0, 0], before]);
  });

  it("is a move of it to that time that waits to be booked, and Care's to any other", async () => {
    const id = await service();
    await aHold({
      ...{ person_id: PERSON, technician_id: IMRAN, confirmed_at: NOW.toISOString(), date: SATURDAY },
      ...{ starts_at: SATURDAY_AT, moves_appointment_id: id, move_kind: "move" },
    });
    const reference = await rings();
    expect((await moves(reference)).answer).toBe("moved");
    expect(await moves(reference, { time: "11:30" })).toEqual(CARE);
    expect(await times(reference)).toEqual(CARE);
  });

  it("is Care's on a call whose kind moves nothing, or for a new visit still being booked", async () => {
    await service();
    expect(await moves(await calls())).toEqual(CARE);
    await run("DELETE FROM appointments");
    await aHold({ person_id: PERSON, technician_id: IMRAN, confirmed_at: NOW.toISOString(), starts_at: FRIDAY_AT });
    expect(await moves(await rings())).toEqual(CARE);
  });
});

describe("a time it cannot be moved to", () => {
  it.each([
    ["not a start", { time: "11:07" }],
    ["today", { day: "2026-10-05" }],
    ["too far off", { day: "2027-10-09" }],
    ["not given", { time: null }],
    ["not to be read", { day: "Friday" }],
  ])("is refused with the next two where it is %s, its own left out", async (_what, more) => {
    await service("2026-10-08T06:00:00.000Z");
    const answer = await moves(await rings(), { day: "2026-10-08", ...more });
    expect(answer.answer).toBe("not_free");
    expect(answer.times).toHaveLength(2);
    expect(answer.times).not.toContainEqual(expect.objectContaining({ day: "2026-10-08", time: "11:30" }));
    expect(await nothingMoved()).toEqual([0, 0]);
  });

  it("is refused where somebody else has it", async () => {
    await service();
    await visit(null, "service", "scheduled", SATURDAY_AT, IMRAN);
    const answer = await moves(await rings());
    expect(answer).toMatchObject({ answer: "not_free", visit: ON_FRIDAY });
    expect(answer.times).not.toContainEqual(ON_SATURDAY);
  });

  it("has their visit named with it, though there is no other time at all", async () => {
    await service();
    const reference = await rings();
    await run("UPDATE technicians SET active = 0");
    for (const answer of [await times(reference), await moves(reference)])
      expect(answer).toEqual({ answer: "no_times", visit: ON_FRIDAY });
    expect(await nothingMoved()).toEqual([0, 0]);
  });
});

describe("the free times to move to", () => {
  it("are of the day asked for, with the visit to be moved, its own time left out", async () => {
    await service();
    const reference = await rings();
    const answer = await times(reference, { day: FRIDAY });
    expect(answer).toMatchObject({ answer: "times", visit: ON_FRIDAY });
    expect(answer.times?.every(({ day, time }) => day === FRIDAY && time !== "11:30")).toBe(true);
  });

  it("are none where there is a charge, or no visit", async () => {
    const reference = await rings();
    expect(await times(reference)).toEqual({ answer: "no_visit" });
    await service("2026-10-06T03:30:00.000Z");
    expect((await times(reference)).answer).toBe("late");
  });
});

describe("two moves of one visit, on a call and elsewhere", () => {
  const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

  it("stands where it was asked to last, though the first lands after it", async () => {
    await service();
    const reference = await rings();
    const slow = heldAt("FROM serviceable_pincodes p");
    const first = moves(reference, {}, { now: at(1), db: slow.db });
    expect((await moves(reference, { day: FRIDAY, time: "15:00" }, { now: at(2) })).answer).toBe("moved");
    slow.letGo(undefined);
    expect(await first).toMatchObject({ answer: "has_visit", visit: { day: FRIDAY, time: "15:00" } });
    expect(await starts()).toEqual(["2026-10-09T09:30:00.000Z"]);
  });

  it("is left where ops put it since it was asked for", async () => {
    const id = await service();
    const reference = await rings();
    const opsAt = "2026-10-13T06:00:00.000Z";
    await run(
      `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start, reason, actor,
         fsm_write_state, write_state, created_at, updated_at)
       VALUES ('ops', ?1, ?2, ?2, ?3, ?4, 'client_asked', 'ops@maneman.test', 'written', 'written', ?5, ?5)`,
      ...[id, IMRAN, FRIDAY_AT, opsAt, at(2).toISOString()],
    );
    await run("UPDATE appointments SET window_start = ?1", opsAt);
    expect(await moves(reference, {}, { now: at(1) })).toMatchObject({
      answer: "has_visit",
      visit: { day: "2026-10-13" },
    });
    expect(await starts()).toEqual([opsAt]);
    expect((await moves(reference, {}, { now: at(3) })).answer).toBe("moved");
  });
});

it("says not yet, and moves it all the same", async () => {
  await service();
  const reference = await rings();
  const slow = heldAt("FROM serviceable_pincodes p");
  const asked = () => moves(reference, {}, { db: slow.db });
  expect(await heldFor(slow, asked)).toEqual({ answer: "not_yet", messages: "yes" });
  expect(await starts()).toEqual([SATURDAY_AT]);
});
