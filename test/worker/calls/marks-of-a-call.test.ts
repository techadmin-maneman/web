// What the console says of a visit booked or moved on a call (src/domain/visits/call-marks.ts), as the board and the
// client's record answer it. NOW is Monday 5 October 2026. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { listVisits } from "../../../src/domain/visits/client-visits.ts";
import { IMRAN, SANDEEP, technician, visit } from "../booking/client-booking-fixtures.ts";
import { fakeDependencies } from "../basics.ts";
import { aHold, aPerson } from "../fixtures/index.ts";
import { appFor, request, savedAddress } from "../helpers.ts";
import { asksWith, calls, erase, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { keptToUs } from "./kept-to-us.ts";
import { approve } from "./made-up-agents.ts";
import { after, NOW, PERSON, run } from "./someone-to-call.ts";

const [FIRST, SECOND, THIRD] = ["2026-10-08T06:00:00.000Z", "2026-10-09T06:00:00.000Z", "2026-10-10T09:30:00.000Z"];
const at = (minutes: number) => after(minutes).toISOString();
const NONE = { booked: null, moved: null };

beforeEach(async () => {
  await setUp();
  await savedAddress(PERSON, SERVED);
});

const reads = async <Body>(path: string): Promise<Body> =>
  (await request(appFor("local", fakeDependencies({ now: () => NOW }), {}, "ops"), path)).json<Body>();
interface Marked {
  readonly on_a_call: unknown;
}
/** What the client's record says of each visit, and what the board does where it has it: the same, always. */
async function marks(): Promise<Record<string, unknown>> {
  const record = await reads<{ visits: Record<"upcoming" | "past", (Marked & { id: string })[]> }>(
    `/api/clients/${PERSON}`,
  );
  const board = await reads<{ technicians: { days: { blocks: (Marked & { appointment_id: string })[] }[] }[] }>(
    "/api/dispatch?from=2026-10-05",
  );
  const onRecord = Object.fromEntries(
    [...record.visits.upcoming, ...record.visits.past].map(({ id, on_a_call: said }) => [id, said]),
  );
  const blocks = board.technicians.flatMap(({ days }) => days.flatMap((day) => day.blocks));
  expect(Object.fromEntries(blocks.map((block) => [block.appointment_id, block.on_a_call]))).toEqual(onRecord);
  return onRecord;
}
const marked = async (id: string) => (await marks())[id];

const demo = (startsAt = THIRD, status = "scheduled") => visit(PERSON, "consultation", status, startsAt, IMRAN);
const hold = (visitId: string, call: string | null, minutes: number, more: object = {}) =>
  aHold({
    ...{ person_id: PERSON, technician_id: IMRAN, appointment_id: visitId, call_id: call, state: "booked" },
    ...{ created_at: at(minutes), confirmed_at: at(minutes), ...more },
  });
/** A move of the client's own, on the call or, with none, in the app. */
async function moved(visitId: string, call: string | null, [was, now]: readonly [string, string], minutes: number) {
  const { id } = await hold(visitId, call, minutes, { moves_appointment_id: visitId, move_kind: "move" });
  await run(
    `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, hold_id, created_at)
     VALUES (?1, ?2, ?3, 'moved', 'free', ?4, ?5, ?6, ?7)`,
    ...[crypto.randomUUID(), visitId, PERSON, was, now, String(id), at(minutes)],
  );
}
const opsMove = (visitId: string, [was, now]: readonly [string, string], minutes: number, to = IMRAN) =>
  run(
    `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start, reason, actor,
       fsm_write_state, write_state, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'client_asked', 'priya@maneman.in', 'written', 'written', ?7, ?7)`,
    ...[crypto.randomUUID(), visitId, IMRAN, to, was, now, at(minutes)],
  );

describe("a visit booked on a call", () => {
  it("says so with the call's own time, and leads to it once their Timeline has it", async () => {
    const id = await demo();
    await hold(id, "call-1", 3);
    expect(await marked(id)).toEqual({ booked: { at: at(3), call: null }, moved: null });
    await run(
      "INSERT INTO calls_to_us (id, provider, provider_call_id, heard_at, began_at) VALUES ('call-1', 'bolna', 'x', ?1, ?1)",
      at(1),
    );
    expect(await marked(id)).toEqual({ booked: { at: at(1), call: null }, moved: null });
    await keptToUs("call-1", { at: 1 });
    expect(await marked(id)).toEqual({ booked: { at: at(1), call: "call-1" }, moved: null });
  });

  it("leads to one of ours only once it has a result", async () => {
    await calls();
    const id = await demo();
    await hold(id, "c-1", 3);
    expect(await marked(id)).toMatchObject({ booked: { call: null } });
    await run("UPDATE calls SET state = 'ended', result = 'done', ended_at = ?1 WHERE id = 'c-1'", at(4));
    expect(await marked(id)).toMatchObject({ booked: { call: "c-1" } });
  });

  it("never names the call of another person", async () => {
    const another = String((await aPerson({ name: "Kabir Sood" })).id);
    const id = await demo();
    await hold(id, "call-1", 3);
    await keptToUs("call-1", { at: 1 });
    await run("UPDATE calls SET person_id = ?1", another);
    expect(await marked(id)).toMatchObject({ booked: { call: null } });
  });

  it("keeps it whatever is changed after, and when it is done", async () => {
    const id = await demo(FIRST);
    await hold(id, "call-1", 3);
    await opsMove(id, [SECOND, FIRST], 5);
    expect(await marked(id)).toEqual({ booked: { at: at(3), call: null }, moved: null });
    await run("UPDATE appointments SET status = 'completed'");
    expect(await marked(id)).toMatchObject({ booked: { at: at(3) } });
  });

  it("says nothing where it was booked any other way, or the hold was let go", async () => {
    const [ours, gone] = [await demo(), await demo(SECOND)];
    await hold(ours, null, 3);
    await hold(gone, "call-1", 3, { state: "released" });
    expect(await marks()).toEqual({ [ours]: NONE, [gone]: NONE });
  });

  it("is told to nobody who reads their own visits", async () => {
    const id = await demo();
    await hold(id, "call-1", 3);
    const own = await listVisits(env.DB, PERSON, NOW, { clientsOwn: true });
    expect(own.upcoming.map((each) => each.id)).toEqual([id]);
    expect(JSON.stringify(own)).not.toMatch(/call/i);
  });

  it("names nobody once they are erased, with the hold's time", async () => {
    const id = await demo(FIRST, "completed");
    await hold(id, "call-1", 3);
    await keptToUs("call-1", { at: 1, kind_version: 1 });
    await erase();
    expect(await marked(id)).toEqual({ booked: { at: at(3), call: null }, moved: null });
  });
});

describe("a visit moved on a call", () => {
  it("says so, and when it was to start, as the call itself moves it", async () => {
    await approve("calls_to_us", { books: "move" });
    await run(
      "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us')",
    );
    const id = await visit(PERSON, "service", "scheduled", SECOND, IMRAN);
    const body = JSON.stringify({ reference: await rings(), day: "2026-10-10", time: "15:00" });
    expect((await asksWith("move", body)).body.answer).toBe("moved");
    expect(await marked(id)).toMatchObject({ booked: null, moved: { was_start: SECOND, call: null } });
  });

  it("has both calls where one booked it and another moved it, and the last of two moves", async () => {
    const id = await demo(THIRD);
    await hold(id, "call-1", 1);
    await moved(id, "call-2", [FIRST, SECOND], 2);
    await moved(id, "call-3", [SECOND, THIRD], 3);
    expect(await marked(id)).toEqual({
      booked: { at: at(1), call: null },
      moved: { at: at(3), call: null, was_start: SECOND },
    });
  });

  it.each([
    ["ops moved it since", (id: string) => opsMove(id, [SECOND, THIRD], 5)],
    ["the client moved it in the app since", (id: string) => moved(id, null, [SECOND, THIRD], 5)],
    [
      "ops moved it away and back",
      async (id: string) => {
        await opsMove(id, [THIRD, FIRST], 5);
        await opsMove(id, [FIRST, THIRD], 6);
      },
    ],
  ])("says it no more once %s", async (_, change) => {
    const id = await demo(THIRD);
    await moved(id, "call-1", [FIRST, THIRD], 2);
    expect(await marked(id)).toMatchObject({ moved: { was_start: FIRST } });
    await change(id);
    expect(await marked(id)).toEqual(NONE);
  });

  it("still says it where only its technician changed since", async () => {
    await technician(SANDEEP, "Sandeep Rawat", "SR");
    const id = await demo(THIRD);
    await moved(id, "call-1", [FIRST, THIRD], 2);
    await opsMove(id, [THIRD, THIRD], 5, SANDEEP);
    expect(await marked(id)).toMatchObject({ moved: { was_start: FIRST } });
  });
});
