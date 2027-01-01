// The dispatch board's writes under real conditions: a technician-only change,
// a visit with no room, two moves at once, and a client who cannot be messaged.
// NOW is Monday 21 September 2026, 12 noon in India. Every name, number and
// address here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import {
  ROHIT,
  VIKRAM,
  IMRAN,
  SAMEER,
  FIT,
  REPLACEMENT,
  A,
  B,
  WEDNESDAY,
  TUESDAY,
  insertJob,
  shown,
} from "./dispatch-fixtures.ts";
import { racedBy } from "../booking/raced-db.ts";
import { pincode } from "../site/consultations-fixtures.ts";
import { indiaTime } from "../../../src/lib/india-time.ts";

let ops: App;

let messageQueue: ReturnType<typeof fakeQueue>;

beforeEach(async () => {
  await markDatabase();
  messageQueue = fakeQueue();
  ops = appFor("local", fakeDependencies(), {}, "ops");

  await env.DB.prepare(
    `INSERT INTO technicians (id, fsm_id, name, initials, active, zone, updated_at, fits_trained)
     VALUES (?1, ?1, 'Imran Qureshi', 'IQ', 1, 'Sec 40–65', ?3, 1),
            (?2, ?2, 'Sameer Bhatt', 'SB', 1, 'Sec 1–39', ?3, 1)`,
  )
    .bind(IMRAN, SAMEER, NOW.toISOString())
    .run();
  await env.DB.prepare(
    "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')",
  )
    .bind(ROHIT, NOW.toISOString())
    .run();
  await env.DB.prepare(
    "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810009902', 'Vikram Sethi')",
  )
    .bind(VIKRAM, NOW.toISOString())
    .run();
});

const bindings = () => ({ MESSAGE_QUEUE: messageQueue }) as unknown as Partial<Env>;

const opsPost = (path: string, body: unknown, app: App = ops) =>
  request(
    app,
    path,
    {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    bindings(),
  );

/** A move sent from a board that shows the job as it stands, unless the body says otherwise. */
async function move(body: { appointment_id: string } & Record<string, unknown>, app: App = ops): Promise<Response> {
  const job = await shown(body.appointment_id);
  return opsPost(
    "/api/dispatch/move",
    { expected_technician_id: job?.technician_id ?? null, expected_starts_at: job?.window_start, ...body },
    app,
  );
}

interface RoomBody {
  appointment_id: string;
  rooms: { technician_id: string; date: string; windows: string[]; starts: { window: string; starts_at: string }[] }[];
  blackouts: string[];
}

const roomFor = (id: string, from: string) =>
  request(ops, `/api/dispatch/room?appointment_id=${id}&from=${from}`, {}, bindings());

/** Monday 21 September, today, in India, as UTC: each half-slot's start. NOW is 12:00. */
const TODAY = {
  date: "2026-09-21",
  "09:00": "2026-09-21T03:30:00.000Z",
  "12:00": "2026-09-21T06:30:00.000Z",
  "12:30": "2026-09-21T07:00:00.000Z",
} as const;

const dispatchMoves = () =>
  env.DB.prepare("SELECT appointment_id, now_start, blackout_reason FROM dispatch_moves").all<{
    appointment_id: string;
    now_start: string;
    blackout_reason: string | null;
  }>();

// The brief: "Drop it on a cell with room", and "a cell that would
// clash is refused before the sheet opens". The board offered every window of
// every day and learnt of a clash only after a reason had been picked.
// A technician never takes two of a client's visits in a row (docs/decisions/0111).
describe("a client's visits in a row", () => {
  it("refuses to give a visit to the technician of the client's visit before it, and offers them no room", async () => {
    await insertJob(A, { type: "service", start: "2026-09-01T06:30:00.000Z", technician: SAMEER, status: "completed" });
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["12:00"], technician: IMRAN });

    const answer = await move({ appointment_id: FIT, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "back_to_back" } });
    expect(await shown(FIT)).toEqual({ technician_id: IMRAN, window_start: TUESDAY["12:00"] });

    const { rooms } = await (await roomFor(FIT, "2026-09-22")).json<RoomBody>();
    expect(rooms.filter((room) => room.technician_id === SAMEER)).toEqual([]);
  });

  // Unless nobody else in the city has room (ADR 0117): a visit is never left with no one to take it.
  it("gives a visit to the technician of the client's visit before it where nobody else could take it", async () => {
    await insertJob(A, { type: "service", start: "2026-09-01T06:30:00.000Z", technician: SAMEER, status: "completed" });
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["12:00"], technician: IMRAN });
    await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(IMRAN).run();

    const answer = await move({ appointment_id: FIT, technician_id: SAMEER, date: WEDNESDAY, reason: "client_asked" });
    expect(answer.status).toBe(200);
  });

  it("refuses the technician of the client's visit after it, and lets the visit keep its own", async () => {
    await insertJob(B, { type: "service", start: "2026-09-25T06:30:00.000Z", technician: SAMEER });
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["12:00"], technician: IMRAN });

    const toSameer = await move({ appointment_id: FIT, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(await toSameer.json()).toMatchObject({ error: { code: "back_to_back" } });
    // A move that keeps its technician and day puts nobody new beside the client.
    const morning = await move({ appointment_id: FIT, date: "2026-09-22", window: "morning", reason: "running_over" });
    expect(morning.status).toBe(200);
  });
});

describe("where a job in hand can go", () => {
  it("offers each start the job would land at, and none it would be refused", async () => {
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["12:00"], technician: IMRAN });
    await insertJob(REPLACEMENT, { type: "replacement", start: TUESDAY["10:30"], technician: SAMEER, person: VIKRAM });
    expect((await opsPost(`/api/technicians/${SAMEER}/leave`, { from: "2026-09-24", to: "2026-09-24" })).status).toBe(
      200,
    );

    const answer = await roomFor(FIT, "2026-09-22");
    expect(answer.status).toBe(200);
    const { rooms } = await answer.json<RoomBody>();
    const startsOf = (technician: string, date: string) =>
      (rooms.find((room) => room.technician_id === technician && room.date === date)?.starts ?? []).map((start) =>
        indiaTime(new Date(start.starts_at)),
      );

    // Imran's 12:00 is where it already is; a three-hour fit can start until 4:30, done with its wrap-up by 8.
    expect(startsOf(IMRAN, "2026-09-22")).toEqual([
      ...["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"],
      ...["12:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30"],
    ]);
    // Sameer's replacement runs to 12:45; the fit starts after its wrap-up, the drive and the break.
    expect(startsOf(SAMEER, "2026-09-22")).toEqual(["14:00", "14:30", "15:00", "15:30", "16:00", "16:30"]);
    expect(startsOf(SAMEER, "2026-09-23")[0]).toBe("09:00");
    // Away on Thursday.
    expect(startsOf(SAMEER, "2026-09-24")).toEqual([]);
    expect(rooms.find((room) => room.technician_id === SAMEER && room.date === "2026-09-22")?.windows).toEqual([
      "afternoon",
      "evening",
    ]);
  });

  // A real technician's record beside the test ones takes no test client's visit, nor a test one a client's.
  it("offers a test client's visit to test technicians only, as booking does", async () => {
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["12:00"], technician: IMRAN });
    await env.DB.batch([
      env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(ROHIT),
      env.DB.prepare("UPDATE technicians SET test_record = 1 WHERE id = ?1").bind(IMRAN),
    ]);

    const { rooms } = await (await roomFor(FIT, "2026-09-22")).json<RoomBody>();
    expect(new Set(rooms.map((room) => room.technician_id))).toEqual(new Set([IMRAN]));
  });

  it("answers not found for a job no longer live", async () => {
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["12:00"], technician: IMRAN, status: "completed" });
    expect((await roomFor(FIT, "2026-09-22")).status).toBe(404);
  });
});

// At 09:58 four visits moved to that morning all landed at 09:00, at 10:02 one landed at 09:00 to
// 10:00, and a move to yesterday answered 200. The technician and the client were told a time nobody could meet.
describe("a move lands only at a start still ahead", () => {
  beforeEach(async () => {
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
  });

  it("takes today's window at its first start still to come, not one already under way", async () => {
    const answer = await move({
      appointment_id: A,
      technician_id: SAMEER,
      date: TODAY.date,
      window: "afternoon",
      reason: "client_asked",
    });

    expect(answer.status).toBe(200);
    // 12:00 is now, so the afternoon's next start, 12:30, is where it lands.
    expect(await shown(A)).toEqual({ technician_id: SAMEER, window_start: TODAY["12:30"] });
  });

  it("refuses today's window once every start in it has passed, and a day gone, writing nothing", async () => {
    const morning = await move({ appointment_id: A, date: TODAY.date, window: "morning", reason: "client_asked" });
    const yesterday = await move({ appointment_id: A, date: "2026-09-20", window: "evening", reason: "client_asked" });

    expect(morning.status).toBe(409);
    expect(await morning.json()).toMatchObject({ error: { code: "window_passed" } });
    expect(yesterday.status).toBe(409);
    expect(await yesterday.json()).toMatchObject({ error: { code: "past_day" } });
    expect((await dispatchMoves()).results).toEqual([]);
    expect(await shown(A)).toEqual({ technician_id: IMRAN, window_start: TUESDAY["09:00"] });
  });

  it("moves a visit whose own start has come to the window's next start, and tells the client of it", async () => {
    await insertJob(B, { type: "service", start: TODAY["12:00"], technician: IMRAN });

    const answer = await move({ appointment_id: B, date: TODAY.date, window: "afternoon", reason: "running_over" });

    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ client_notice: "messaged" });
    expect(await shown(B)).toEqual({ technician_id: IMRAN, window_start: TODAY["12:30"] });
  });

  it("gives a visit whose window has passed to another technician only at a later start", async () => {
    await insertJob(B, { type: "service", start: TODAY["09:00"], technician: IMRAN });

    const sameTime = await move({
      appointment_id: B,
      technician_id: SAMEER,
      date: TODAY.date,
      window: "morning",
      reason: "technician_unavailable",
    });

    expect(sameTime.status).toBe(409);
    expect(await sameTime.json()).toMatchObject({ error: { code: "window_passed" } });
    expect(await shown(B)).toEqual({ technician_id: IMRAN, window_start: TODAY["09:00"] });
  });

  it("offers today only at starts still ahead, with the start each window would take, and no day gone", async () => {
    const answer = await roomFor(A, "2026-09-20");
    expect(answer.status).toBe(200);
    const { rooms } = await answer.json<RoomBody>();
    const roomOf = (technician: string, date: string) =>
      rooms.find((room) => room.technician_id === technician && room.date === date);

    expect(roomOf(SAMEER, "2026-09-20")).toBeUndefined();
    const today = roomOf(SAMEER, TODAY.date);
    expect(today?.windows).toEqual(["afternoon", "evening"]);
    // From the next start after now, to the last a 90-minute visit and its wrap-up end by 8.
    expect(today?.starts[0]).toEqual({ window: "afternoon", starts_at: TODAY["12:30"] });
    expect(today?.starts.at(-1)).toEqual({ window: "evening", starts_at: "2026-09-21T12:30:00.000Z" });
    expect(today?.starts).toHaveLength(12);
    // Imran's Tuesday 9:00 is where it already is.
    expect(roomOf(IMRAN, "2026-09-22")?.starts[0]).toEqual({
      window: "morning",
      starts_at: "2026-09-22T04:00:00.000Z",
    });
  });
});

// Owner decision 16: a move onto a blacked-out day is allowed, with a warning and a typed reason kept with the move.
describe("a move onto a blacked-out day", () => {
  const ontoWednesday = (id: string, extra: Record<string, unknown> = {}) =>
    move({ appointment_id: id, date: WEDNESDAY, window: "morning", reason: "client_asked", ...extra });

  beforeEach(async () => {
    await env.DB.prepare("INSERT INTO visit_blackouts (date, reason) VALUES (?1, 'Dussehra')").bind(WEDNESDAY).run();
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
  });

  it("is refused without a reason, and nothing is written", async () => {
    const answer = await ontoWednesday(A);

    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "blackout" } });
    expect((await dispatchMoves()).results).toEqual([]);
  });

  it("refuses a reason of nothing but spaces", async () => {
    const answer = await ontoWednesday(A, { blackout_reason: "   " });
    expect(answer.status).toBe(400);
  });

  it("goes ahead with a reason, kept with the move", async () => {
    const reason = "The client's only free day; Imran agreed to work it";

    const answer = await ontoWednesday(A, { blackout_reason: reason });

    expect(answer.status).toBe(200);
    expect((await dispatchMoves()).results).toEqual([
      expect.objectContaining({ appointment_id: A, blackout_reason: reason }),
    ]);
    expect(await shown(A)).toEqual({ technician_id: IMRAN, window_start: "2026-09-23T03:30:00.000Z" });
  });

  it("keeps no reason for a move onto any other day", async () => {
    const answer = await move({
      appointment_id: A,
      date: "2026-09-24",
      window: "morning",
      reason: "client_asked",
      blackout_reason: "Sent by habit",
    });

    expect(answer.status).toBe(200);
    expect((await dispatchMoves()).results[0]?.blackout_reason).toBeNull();
  });

  it("is offered on the board, which is told the day is blacked out", async () => {
    const { rooms, blackouts } = await (await roomFor(A, "2026-09-22")).json<RoomBody>();

    expect(blackouts).toEqual([WEDNESDAY]);
    expect(rooms.find((room) => room.technician_id === SAMEER && room.date === WEDNESDAY)?.windows).toEqual([
      "morning",
      "afternoon",
      "evening",
    ]);
  });
});

// Leave recorded over jobs already booked flagged nothing. Chetan's Wednesday job sat unmarked on their Away
// cell, stayed on their phone, and waited for nobody.
describe("leave recorded over jobs already booked", () => {
  /** Wednesday at 10:30 in India. */
  const WEDNESDAY_MORNING = "2026-09-23T05:00:00.000Z";

  interface LeaveAnswer {
    id: string;
    jobs: { appointment_id: string; starts_at: string; type: string; client: string | null }[];
  }

  const tasksOf = async (group: string) => {
    const body = await (
      await request(ops, "/api/tasks", {}, bindings())
    ).json<{
      groups: { group: string; tasks: { id: string; detail: string | null; since: string; due: string }[] }[];
    }>();
    return body.groups.find((each) => each.group === group)?.tasks ?? [];
  };

  it("names the jobs it falls on, and only those", async () => {
    await insertJob(A, { type: "service", start: WEDNESDAY_MORNING, technician: SAMEER });
    await insertJob(B, { type: "service", start: WEDNESDAY_MORNING, technician: IMRAN });
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["09:00"], technician: SAMEER });

    const answer = await opsPost(`/api/technicians/${SAMEER}/leave`, { from: WEDNESDAY, to: WEDNESDAY });

    expect(answer.status).toBe(200);
    expect((await answer.json<LeaveAnswer>()).jobs).toEqual([
      { appointment_id: A, starts_at: WEDNESDAY_MORNING, type: "service", client: "Rohit Malhotra" },
    ]);
  });

  it("puts each on the Tasks board, due by the job, until it is moved or the leave taken back", async () => {
    await insertJob(A, { type: "service", start: WEDNESDAY_MORNING, technician: SAMEER });
    const { id: leave } = await (
      await opsPost(`/api/technicians/${SAMEER}/leave`, { from: WEDNESDAY, to: WEDNESDAY })
    ).json<LeaveAnswer>();

    expect(await tasksOf("leave_conflict")).toEqual([
      expect.objectContaining({
        id: A,
        detail: `${WEDNESDAY_MORNING} Sameer Bhatt`,
        since: NOW.toISOString(),
        // Two days on would be after the job itself.
        due: WEDNESDAY_MORNING,
      }),
    ]);

    await opsPost(`/api/technicians/${SAMEER}/leave/${leave}/cancel`, {});
    expect(await tasksOf("leave_conflict")).toEqual([]);

    await opsPost(`/api/technicians/${SAMEER}/leave`, { from: WEDNESDAY, to: WEDNESDAY });
    await env.DB.prepare("UPDATE appointments SET technician_id = ?1 WHERE id = ?2").bind(IMRAN, A).run();
    expect(await tasksOf("leave_conflict")).toEqual([]);
  });

  const leaveRow = (id: string) =>
    env.DB.prepare(
      `SELECT from_date, to_date, note, leave_type, actor, cancelled_at, cancelled_by, hr_queued_at, hr_synced_at
       FROM technician_leave WHERE id = ?1`,
    )
      .bind(id)
      .first();

  it("puts leave taken back back as it was, once, naming the jobs booked on its days since", async () => {
    const path = `/api/technicians/${SAMEER}/leave`;
    const asked = { from: WEDNESDAY, to: WEDNESDAY, leave_type: "sick", note: "Fever" };
    const { id } = await (await opsPost(path, asked)).json<LeaveAnswer>();
    const before = await leaveRow(id);
    expect((await opsPost(`${path}/${id}/restore`, {})).status).toBe(404);
    await opsPost(`${path}/${id}/cancel`, {});
    await insertJob(A, { type: "service", start: WEDNESDAY_MORNING, technician: SAMEER });

    const back = await opsPost(`${path}/${id}/restore`, {});
    expect(back.status).toBe(200);
    expect((await back.json<Pick<LeaveAnswer, "jobs">>()).jobs.map((each) => each.appointment_id)).toEqual([A]);
    expect(await leaveRow(id)).toEqual(before);
    expect(await tasksOf("leave_conflict")).toHaveLength(1);
    expect((await opsPost(`${path}/${id}/restore`, {})).status).toBe(404);
    const { results } = await env.DB.prepare(
      "SELECT subject_id, detail FROM audit_log WHERE action = 'technician.leave_restored'",
    ).all();
    expect(results).toEqual([{ subject_id: SAMEER, detail: JSON.stringify({ leave_id: id }) }]);
  });

  it("puts back no leave of a technician switched off since, nor under another's name", async () => {
    const path = `/api/technicians/${SAMEER}/leave`;
    const { id } = await (await opsPost(path, { from: WEDNESDAY, to: WEDNESDAY })).json<LeaveAnswer>();
    await opsPost(`${path}/${id}/cancel`, {});
    expect((await opsPost(`/api/technicians/${IMRAN}/leave/${id}/restore`, {})).status).toBe(404);
    await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(SAMEER).run();
    const refused = await opsPost(`${path}/${id}/restore`, {});
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "not_changeable" } });
    expect(await leaveRow(id)).toMatchObject({ cancelled_by: "ops@localhost" });
  });
});

describe("a technician switched off", () => {
  const switchOff = (id: string) => env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(id).run();
  const START = TUESDAY["09:00"];

  beforeEach(async () => {
    await insertJob(A, { type: "service", start: START, technician: IMRAN });
  });

  it("is handed no visit, and keeps none of their own at another start", async () => {
    await switchOff(SAMEER);
    const toSameer = await move({ appointment_id: A, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(toSameer.status).toBe(409);
    expect(await toSameer.json()).toMatchObject({ error: { code: "switched_off" } });

    await switchOff(IMRAN);
    const own = await move({ appointment_id: A, window: "afternoon", reason: "running_over" });
    expect(await own.json()).toMatchObject({ error: { code: "switched_off" } });
    expect(await shown(A)).toEqual({ technician_id: IMRAN, window_start: START });
  });

  it("is given no visit from the tray", async () => {
    await insertJob(B, { type: "service", start: TUESDAY["12:00"], technician: null });
    await switchOff(SAMEER);
    const answer = await opsPost("/api/dispatch/assign", {
      appointment_id: B,
      technician_id: SAMEER,
      reason: "zone_rebalance",
      expected_technician_id: null,
      expected_starts_at: TUESDAY["12:00"],
    });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "switched_off" } });
  });

  it("is refused in the write too, where they are switched off after the checks", async () => {
    const DB = racedBy(() => switchOff(SAMEER));
    const answer = await request(
      ops,
      "/api/dispatch/move",
      {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify({
          appointment_id: A,
          technician_id: SAMEER,
          reason: "zone_rebalance",
          expected_technician_id: IMRAN,
          expected_starts_at: START,
        }),
      },
      { ...bindings(), DB },
    );
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "switched_off" } });
    expect(await shown(A)).toEqual({ technician_id: IMRAN, window_start: START });
    expect((await dispatchMoves()).results).toEqual([]);
  });
});

// A visit goes only to a technician in its own city; one with no city takes none (ADR 0117).
describe("a technician in another city, or in none", () => {
  beforeEach(async () => {
    await pincode("122018", "Sector 65", "Gurgaon", true);
    await env.DB.prepare("UPDATE technicians SET city = 'Gurgaon' WHERE id = ?1").bind(IMRAN).run();
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
  });

  it("is refused a Gurgaon visit, and offered no room for it", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Delhi' WHERE id = ?1").bind(SAMEER).run();

    const answer = await move({ appointment_id: A, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "other_city" } });
    expect(await shown(A)).toEqual({ technician_id: IMRAN, window_start: TUESDAY["09:00"] });

    const { rooms } = await (await roomFor(A, "2026-09-22")).json<RoomBody>();
    expect(rooms.some((room) => room.technician_id === IMRAN)).toBe(true);
    expect(rooms.filter((room) => room.technician_id === SAMEER)).toEqual([]);
  });

  it("is refused a first fit when not trained to fit (ADR 0119)", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Gurgaon', fits_trained = 0 WHERE id = ?1").bind(SAMEER).run();
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["12:00"], technician: IMRAN });

    const answer = await move({ appointment_id: FIT, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(await answer.json()).toMatchObject({ error: { code: "not_trained" } });
    const { rooms } = await (await roomFor(FIT, "2026-09-22")).json<RoomBody>();
    expect(rooms.filter((room) => room.technician_id === SAMEER)).toEqual([]);
  });

  it("is refused any visit while in training, and offered no room for it", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Gurgaon', training_end_date = '2026-10-20' WHERE id = ?1")
      .bind(SAMEER)
      .run();

    const answer = await move({ appointment_id: A, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(await answer.json()).toMatchObject({ error: { code: "in_training" } });
    expect(await shown(A)).toEqual({ technician_id: IMRAN, window_start: TUESDAY["09:00"] });
    const { rooms } = await (await roomFor(A, "2026-09-22")).json<RoomBody>();
    expect(rooms.filter((room) => room.technician_id === SAMEER)).toEqual([]);
  });

  // Training is judged on the visit's day: over by Tuesday, they may take Tuesday's visit.
  it("takes a visit on a day after their training ended", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Gurgaon', training_end_date = '2026-09-21' WHERE id = ?1")
      .bind(SAMEER)
      .run();

    const answer = await move({ appointment_id: A, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(await answer.json()).not.toMatchObject({ error: { code: "in_training" } });
    const { rooms } = await (await roomFor(A, "2026-09-22")).json<RoomBody>();
    expect(rooms.some((room) => room.technician_id === SAMEER)).toBe(true);
  });

  // The week is judged a day at a time: a trainee whose training ends Tuesday is offered the days after it.
  it("offers a trainee's room from the day after their training ends, in a week that begins in it", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Gurgaon', training_end_date = '2026-09-22' WHERE id = ?1")
      .bind(SAMEER)
      .run();
    const { rooms } = await (await roomFor(A, "2026-09-21")).json<RoomBody>();
    const days = rooms.filter((room) => room.technician_id === SAMEER).map((room) => room.date);
    expect(days.filter((day) => day <= "2026-09-22")).toEqual([]);
    expect(days.some((day) => day > "2026-09-22")).toBe(true);
  });

  it("is refused one with no city, while the visit's own technician still moves it within its day", async () => {
    const answer = await move({ appointment_id: A, technician_id: SAMEER, reason: "zone_rebalance" });
    expect(await answer.json()).toMatchObject({ error: { code: "other_city" } });

    expect((await move({ appointment_id: A, window: "afternoon", reason: "zone_rebalance" })).status).toBe(200);
  });
});
