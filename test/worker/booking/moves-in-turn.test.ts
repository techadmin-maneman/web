// Two moves of one visit (src/domain/booking/move-in-place.ts, docs/decisions/0476-a-visit-moved-on-a-call.md): the one asked
// for last stands, however they land, and a visit changed as it is moved is never written over. NOW is Monday 21 September
// 2026; the visit is on Thursday the 24th. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { confirmBooking } from "../../../src/domain/booking/bookings.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { captureLogs, fakeDependencies, fakeQueue, markDatabase } from "../basics.ts";
import { heldAt } from "../calls/slow-database.ts";
import { technician } from "../clients.ts";
import { aHold, aPayment } from "../fixtures/index.ts";
import {
  at,
  booked,
  call,
  changes,
  cookies,
  fittedClient,
  holdRow,
  messagesOf,
  PERSON,
  THURSDAY_NOON,
  useMessageQueue,
  VISIT,
  visitOf,
} from "./booking-in-request-fixtures.ts";
import { racedBy } from "./raced-db.ts";

const [FRIDAY, SATURDAY] = ["2026-09-25T06:30:00.000Z", "2026-09-26T06:30:00.000Z"];

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  cookies.clear();
  useMessageQueue(fakeQueue());
  await technician();
  await env.DB.prepare(
    "INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at) VALUES ('122018', 'South City II', 'Gurgaon', 1, '2026-09-01T18:30:00.000Z')",
  ).run();
  await fittedClient();
  await booked(THURSDAY_NOON);
});

/** A move of the visit to a start, asked for so many seconds from NOW, waiting to be booked. */
async function moveTo(id: string, startsAt: string, saidAt: number, more: object = {}) {
  await aHold({
    ...{ id, person_id: PERSON, technician_id: "t1", tier: "standard", minutes: 90, starts_at: startsAt },
    ...{ date: startsAt.slice(0, 10), confirmed_at: at(saidAt).toISOString(), created_at: at(saidAt).toISOString() },
    ...{ moves_appointment_id: VISIT, move_kind: "move", ...more },
  });
  return id;
}
const lands = (holdId: string, db = env.DB) =>
  confirmBooking({ db, payments: createStubPayments(), now: at(60), log: createLogger() }, holdId);
const start = async () => (await visitOf(VISIT))?.window_start;

describe("two moves of one visit", () => {
  it.each([
    ["in turn", ["first", "last"], ["booked", "booked"], 2],
    ["the last asked for first", ["last", "first"], ["booked", "lapsed"], 1],
  ])("leave it where the last asked for put it, landing %s", async (_what, order, came, made) => {
    await moveTo("first", FRIDAY, 1);
    await moveTo("last", SATURDAY, 2);
    const landed = [];
    for (const each of order) landed.push(await lands(each));
    expect(landed).toEqual(came);
    expect(await start()).toBe(SATURDAY);
    expect((await changes()).results).toHaveLength(made);
    expect((await messagesOf(PERSON)).results).toHaveLength(made);
  });

  it("gives back what was paid for one that a later one overtook, and tells them", async () => {
    await moveTo("paid", FRIDAY, 1, {
      amount: 50000,
      amount_ex_gst: 42373,
      gst_percent: 18,
      razorpay_order_id: "order_1",
    });
    await aPayment({ person_id: PERSON, razorpay_order_id: "order_1", amount: 50000, created_at: at(1).toISOString() });
    await moveTo("last", SATURDAY, 2);
    await lands("last");
    expect(await lands("paid")).toBe("refunded");
    expect(await start()).toBe(SATURDAY);
    expect((await messagesOf(PERSON)).results.map(({ kind }) => kind)).toEqual([
      "reschedule_confirmation",
      "booking_refunded",
    ]);
  });

  it("are both as said where the last lands between the look and the write of the first", async () => {
    await moveTo("first", FRIDAY, 1);
    await moveTo("last", SATURDAY, 2);
    const db = racedBy(() => lands("last"), "INSERT INTO visit_changes");
    expect(await lands("first", db)).toBe("lapsed");
    expect(await start()).toBe(SATURDAY);
    expect((await changes()).results).toHaveLength(1);
  });
});

describe("a visit changed between the look and the write", () => {
  it.each([
    ["cancelled", "status = 'cancelled'"],
    ["begun", "status = 'in_progress'"],
  ])("is not moved once it is %s", async (_what, change) => {
    await moveTo("first", FRIDAY, 1);
    const db = racedBy(() => env.DB.prepare(`UPDATE appointments SET ${change}`).run(), "INSERT INTO visit_changes");
    expect(await lands("first", db)).toBe("lapsed");
    expect(await start()).toBe(THURSDAY_NOON);
    expect((await changes()).results).toEqual([]);
  });

  it("is left for the half-hour pass where it changes each time it is looked at", async () => {
    await moveTo("first", FRIDAY, 1);
    let minutes = 0;
    const db = new Proxy(env.DB, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key);
        if (typeof value !== "function") return value;
        if (key !== "batch") return (value as (...args: unknown[]) => unknown).bind(target);
        return async (statements: D1PreparedStatement[]) => {
          const moved = new Date(Date.parse(THURSDAY_NOON) + (minutes += 1) * 60_000).toISOString();
          await env.DB.prepare("UPDATE appointments SET window_start = ?1").bind(moved).run();
          return target.batch(statements);
        };
      },
    });
    await expect(lands("first", db)).rejects.toThrow("kept changing");
    expect(await holdRow("first")).toMatchObject({ state: "held" });
    expect(await lands("first")).toBe("booked");
    expect(await start()).toBe(FRIDAY);
  });
});

it("counts a move in the app from when it was pressed, not from when the board had been read", async () => {
  const body = { type: "service", date: "2026-09-25", window: "evening", moving: VISIT };
  const { id } = await (await call(PERSON, "/api/holds", { method: "POST", body })).json<{ id: string }>();
  let seconds = 5;
  const slow = heldAt("FROM sessions");
  const press = call(
    PERSON,
    `/api/appointments/${VISIT}/reschedule`,
    { method: "POST", body: { hold_id: id } },
    fakeDependencies({ now: () => at(seconds) }),
    slow.db,
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  seconds = 30;
  slow.letGo(undefined);
  expect((await press).status).toBeLessThan(300);
  expect(await env.DB.prepare("SELECT confirmed_at AS at FROM slot_holds").first("at")).toBe(at(5).toISOString());
});
