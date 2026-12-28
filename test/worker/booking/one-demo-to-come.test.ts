// One demo to come, whoever books it (src/domain/booking/availability.ts, secondDemoSql): another booked between a booking's
// look and its write is refused in the write itself. NOW is Monday 21 September 2026, 12 noon in India. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { confirmUnpaid, startBooking } from "../../../src/domain/booking/bookings.ts";
import { holdSlot } from "../../../src/domain/booking/hold-slot.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { aGenericFirstFit, aHold, anOutcome, aPackage } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request, withProof } from "../helpers.ts";
import {
  bindings,
  IMRAN,
  NATURAL,
  rohit,
  ROHIT,
  SANDEEP,
  technician,
  visit,
  WEDNESDAY,
} from "../ops/ops-visits-fixtures.ts";
import { ADDRESS, pincode, post, site, VISITOR } from "../site/consultations-fixtures.ts";

const THURSDAY_AT_NINE = "2026-09-24T03:30:00.000Z";
const FREE = { amount_ex_gst: 0, amount: 0, gst_percent: 0 };
const CONFIRMED = { person_id: ROHIT, technician_id: SANDEEP, confirmed_at: NOW.toISOString() };

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
  await pincode("122018", "Sector 65", "Gurgaon", true);
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANDEEP, "Sandeep Rawat", "SR");
  await rohit();
});

/** The database, with `lands` done once just before the first batch that has a statement with `named` in it. */
function landingBefore(named: string, lands: () => Promise<unknown>): D1Database {
  const marked = new WeakSet<D1PreparedStatement>();
  let isDone = false;
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const bind = statement.bind.bind(statement);
    statement.bind = (...values: unknown[]) => {
      const bound = bind(...values);
      marked.add(bound);
      return bound;
    };
    return statement;
  };
  return {
    prepare: (sql: string) => (sql.includes(named) ? wrap(env.DB.prepare(sql)) : env.DB.prepare(sql)),
    batch: async (statements: D1PreparedStatement[]) => {
      if (!isDone && statements.some((each) => marked.has(each))) {
        isDone = true;
        await lands();
      }
      return env.DB.batch(statements);
    },
  } as D1Database;
}

const anotherLands = () => visit(ROHIT, "consultation", "scheduled", THURSDAY_AT_NINE, SANDEEP);
/** Only the batch that makes a hold has it. */
const HOLDING = "UPDATE slot_holds SET person_id = NULL";
const CONFIRMING = "UPDATE slot_holds SET confirmed_at";

/** As the site and WhatsApp hold a demo, confirmed as it is made. */
const heldAtOnce = (more: object = {}) =>
  holdSlot({
    db: env.DB,
    input: {
      ...{ personId: ROHIT, service: { type: "consultation", tier: "standard", minutes: 60 } },
      ...{ date: WEDNESDAY, window: "morning", price: FREE, from: "site", pincode: "122018" },
      ...more,
    },
    now: NOW,
    holdSeconds: 600,
  });
const live = async () => {
  const { results } = await env.DB.prepare(
    `SELECT 'visit' AS is_a FROM appointments WHERE person_id = ?1 AND status = 'scheduled'
     UNION ALL SELECT 'hold' FROM slot_holds WHERE person_id = ?1 AND state = 'held'`,
  )
    .bind(ROHIT)
    .all<{ is_a: string }>();
  return results.map((each) => each.is_a);
};

describe("a demo held and confirmed at once", () => {
  it.each([
    ["one booked", anotherLands],
    [
      "one begun and never closed",
      async () => {
        const id = await visit(ROHIT, "consultation", "in_progress", "2026-09-10T03:30:00.000Z", IMRAN);
        await anOutcome({ id, technicianId: IMRAN }, "2026-09-10T04:30:00.000Z");
      },
    ],
    [
      "one earlier today, not begun",
      () => visit(ROHIT, "consultation", "scheduled", "2026-09-21T03:30:00.000Z", IMRAN),
    ],
    ["one held, whose day has gone by", () => aHold({ ...CONFIRMED, type: "consultation", date: "2026-09-10" })],
    [
      "a one visit booked",
      async () => {
        const id = await visit(ROHIT, "first_fit", "scheduled", THURSDAY_AT_NINE, SANDEEP);
        await env.DB.prepare("UPDATE appointments SET one_visit = 'booked' WHERE id = ?1").bind(id).run();
      },
    ],
    ["a one visit held", () => aHold({ ...CONFIRMED, type: "first_fit", one_visit: 1 })],
    [
      "one whose move waits to be booked",
      async () => {
        const moved = await anotherLands();
        await aHold({ ...CONFIRMED, type: "consultation", moves_appointment_id: moved, move_kind: "move" });
      },
    ],
  ])("is refused beside %s, and leaves nothing", async (_what, lands) => {
    await lands();
    const before = await env.DB.prepare("SELECT COUNT(*) AS n FROM slot_holds").first("n");
    expect(await heldAtOnce()).toBeNull();
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM slot_holds").first("n")).toBe(before);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM slot_claims").first("n")).toBe(0);
  });

  it.each([
    ["none", () => Promise.resolve()],
    ["one done", () => visit(ROHIT, "consultation", "completed", "2026-09-10T03:30:00.000Z", IMRAN)],
    ["one called off", () => visit(ROHIT, "consultation", "cancelled", THURSDAY_AT_NINE, SANDEEP)],
    ["one nobody came to", () => visit(ROHIT, "consultation", "scheduled", "2026-09-10T03:30:00.000Z", IMRAN)],
    ["a service visit", () => visit(ROHIT, "service", "scheduled", "2026-10-24T03:30:00.000Z", SANDEEP)],
    ["a service visit held", () => aHold({ ...CONFIRMED, type: "service" })],
    ["one held and not confirmed", () => aHold({ ...CONFIRMED, confirmed_at: null, type: "consultation" })],
  ])("is made beside %s", async (_what, lands) => {
    await lands();
    expect(await heldAtOnce()).toMatchObject({ date: WEDNESDAY });
  });

  it("is one of two asked for together", async () => {
    const both = await Promise.all([heldAtOnce(), heldAtOnce({ window: "afternoon" })]);
    expect(both.filter((each) => each !== null)).toHaveLength(1);
    expect(await live()).toEqual(["hold"]);
  });
});

describe("another landing between the look and the write", () => {
  it.each([
    ["a demo", { kind: "consultation" }],
    ["a one visit", { kind: "first_fit", tier: NATURAL.tier, one_visit: true }],
  ])("the console is told of it, of %s", async (_what, asked) => {
    const console = appFor("local", fakeDependencies({ payments: createStubPayments() }), {}, "ops");
    const answer = await request(
      console,
      "/api/visits",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
        body: JSON.stringify({ client: ROHIT, date: WEDNESDAY, window: "morning", ...asked }),
      },
      { ...bindings(), DB: landingBefore(CONFIRMING, anotherLands) },
    );
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "already_booked" } });
    expect(await live()).toEqual(["visit"]);
  });

  it("the site tells them of the one they have", async () => {
    await env.DB.prepare("UPDATE people SET mobile_e164 = ?1").bind(`+91${VISITOR.mobile}`).run();
    const form = { ...VISITOR, pincode: "122018", date: WEDNESDAY, window: "morning", consent: true, terms: true };
    const answer = await request(site(), "/api/consultation", post(await withProof({ ...form, address: ADDRESS })), {
      ...{ CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
      DB: landingBefore(HOLDING, anotherLands),
    });
    expect(await answer.json()).toMatchObject({ state: "not_booked" });
    expect(await live()).toEqual(["visit"]);
  });

  it("the app books none", async () => {
    const id = crypto.randomUUID();
    await aHold({ ...CONFIRMED, id, confirmed_at: null, type: "consultation", date: WEDNESDAY });
    const db = landingBefore(CONFIRMING, anotherLands);
    expect(await startBooking({ db, payments: createStubPayments(), now: NOW }, id, ROHIT)).toBeNull();
    expect(await env.DB.prepare("SELECT confirmed_at FROM slot_holds").first("confirmed_at")).toBeNull();
  });
});

it.each([
  ["a service visit", (_demo: string) => ({ type: "service" })],
  ["a move of that demo", (demo: string) => ({ type: "consultation", moves_appointment_id: demo, move_kind: "move" })],
])("%s is confirmed beside a demo to come", async (_what, held) => {
  const id = crypto.randomUUID();
  await aHold({ ...CONFIRMED, id, confirmed_at: null, ...held(await anotherLands()) });
  expect(await confirmUnpaid(env.DB, id, NOW)).toBe(true);
});

it("one confirmed already is confirmed again, whatever has come beside it", async () => {
  const id = crypto.randomUUID();
  await aHold({ ...CONFIRMED, id, type: "consultation" });
  await anotherLands();
  expect(await confirmUnpaid(env.DB, id, NOW)).toBe(true);
});
