// Add-ons booked with a visit from the console (docs/decisions/0428-add-ons.md): offered once each has a price and
// minutes, they hold the visit for their minutes too and put their prices on the link; a credit or a free remake pays for
// them, and a code takes its share off them. Dye and a second add-on throughout. NOW is Monday 21 September 2026, 12 noon
// in India. Every name, number and price is made up.

import { aGenericFirstFit, aPackage } from "../fixtures/index.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import {
  IMRAN,
  NATURAL,
  ROHIT,
  SERVICE_PRICE,
  WEDNESDAY,
  bindings,
  holdOf,
  makeCode,
  rohit,
  technician,
  visit,
} from "./ops-visits-fixtures.ts";
import { addOnsSet, DYE, SCALP } from "../booking/add-on-fixtures.ts";

let payments: StubPayments;

const opsApp = () => appFor("local", fakeDependencies({ payments }), {}, "ops");

const book = (body: object) =>
  request(
    opsApp(),
    "/api/visits",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    bindings(),
  );

const availability = async (query: string) =>
  (await request(opsApp(), `/api/visits/availability?client=${ROHIT}&${query}`)).json<{
    pays: string;
    service: { minutes: number };
    add_ons: { code: string; minutes: number; price: { amount: number } }[];
    days: { date: string; starts: { time: string }[] }[];
  }>();

const addOnsSetNow = () => addOnsSet(NOW);
const BOTH = ["dye", "scalp_care"];

const partsOfHold = async (holdId: string) =>
  (
    await env.DB.prepare(
      "SELECT add_on, minutes, amount, gst_percent FROM slot_hold_add_ons WHERE hold_id = ?1 ORDER BY add_on",
    )
      .bind(holdId)
      .all()
  ).results;

const addOnsOfVisit = async (holdId: string) =>
  (
    await env.DB.prepare(
      `SELECT d.add_on, d.added_from, d.minutes, d.amount FROM appointment_add_ons d
       JOIN slot_holds h ON h.appointment_id = d.appointment_id WHERE h.id = ?1 ORDER BY d.add_on`,
    )
      .bind(holdId)
      .all()
  ).results;

const HELD_BOTH = [
  { add_on: "dye", minutes: 30, amount: 80_000, gst_percent: 5 },
  { add_on: "scalp_care", minutes: 20, amount: 50_000, gst_percent: 5 },
];
const visitBoth = (dye: number, scalp: number) => [
  { add_on: "dye", added_from: "booking", minutes: 30, amount: dye },
  { add_on: "scalp_care", added_from: "booking", minutes: 20, amount: scalp },
];

const SERVICE = { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" } as const;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  payments = createStubPayments();
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
});

describe("add-ons booked from the console", () => {
  it("are offered nowhere, and refused, until they have a price and minutes", async () => {
    await rohit("fitted");
    expect((await availability("kind=service")).add_ons).toEqual([]);
    const refused = await book({ ...SERVICE, add_ons: ["dye"] });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("are offered with a fit, never with a demo alone", async () => {
    await rohit("consulted");
    await addOnsSetNow();
    expect((await availability("kind=first_fit")).add_ons).toEqual([DYE, SCALP]);
    expect((await availability("kind=consultation")).add_ons).toEqual([]);
    const demo = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning", add_ons: BOTH });
    expect(demo.status).toBe(422);
  });

  it("book with a demo and fit together, their minutes held and nothing paid, their prices kept for the fit", async () => {
    await rohit("consulted");
    await addOnsSetNow();
    const offered = await availability(`kind=first_fit&tier=${NATURAL.tier}&one_visit=true`);
    expect(offered.add_ons).toEqual([DYE, SCALP]);
    const answer = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      one_visit: true,
      date: WEDNESDAY,
      window: "morning",
      add_ons: BOTH,
    });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; pays: string; service: { minutes: number } }>();
    expect(body.pays).toBe("nothing");
    expect(body.service.minutes).toBe(offered.service.minutes + 50);
    expect(payments.made.links).toHaveLength(0);
    expect((await holdOf(body.hold_id))?.amount).toBe(0);
    expect(await partsOfHold(body.hold_id)).toEqual(HELD_BOTH);
    expect(await addOnsOfVisit(body.hold_id)).toEqual(visitBoth(80_000, 50_000));
  });

  it("offer fewer starts once ticked, as each is held for their minutes too", async () => {
    await rohit("fitted");
    await addOnsSetNow();
    // Imran's afternoon ends at a visit at 4 pm on Wednesday.
    await visit(null, "service", "scheduled", "2026-09-23T10:30:00.000Z", IMRAN);
    const startsOn = (answer: Awaited<ReturnType<typeof availability>>) =>
      answer.days.find((day) => day.date === WEDNESDAY)?.starts.map((start) => start.time) ?? [];
    const plain = startsOn(await availability("kind=service"));
    const one = startsOn(await availability("kind=service&add_ons=dye"));
    const both = startsOn(await availability("kind=service&add_ons=dye,scalp_care"));
    expect(one.length).toBeLessThan(plain.length);
    expect(both.length).toBeLessThan(one.length);
    expect(both.every((time) => one.includes(time)) && one.every((time) => plain.includes(time))).toBe(true);
  });

  it("hold the visit for their minutes and put their prices on the link, each part kept beside, and are audited", async () => {
    await rohit("fitted");
    await addOnsSetNow();
    const answer = await book({ ...SERVICE, add_ons: BOTH });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; pays: string; service: { minutes: number } }>();
    expect(body.pays).toBe("link");
    const hold = await holdOf(body.hold_id);
    const offered = await availability("kind=service");
    expect(body.service.minutes).toBe(offered.service.minutes + 50);
    expect(hold?.minutes).toBe(body.service.minutes);
    expect(hold?.amount).toBe(SERVICE_PRICE + 130_000);
    expect(payments.made.links[0]?.amount).toBe(SERVICE_PRICE + 130_000);
    expect(await partsOfHold(body.hold_id)).toEqual(HELD_BOTH);
    const audit = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'visit.book'").first<{
      detail: string;
    }>();
    expect(JSON.parse(audit?.detail ?? "{}")).toMatchObject({ add_ons: "dye,scalp_care" });
  });

  it("are paid for by the credit that pays for the visit, booked at once", async () => {
    await rohit("fitted");
    await addOnsSetNow();
    await grantCredits(env.DB, { personId: ROHIT, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    const answer = await book({ ...SERVICE, add_ons: BOTH });
    const body = await answer.json<{ hold_id: string; outcome: string; pays: string }>();
    expect(body).toMatchObject({ outcome: "booked", pays: "credit" });
    expect(await addOnsOfVisit(body.hold_id)).toEqual(visitBoth(0, 0));
  });

  it("have a share-off code's share taken off them too", async () => {
    await rohit("fitted");
    await addOnsSetNow();
    await makeCode();
    const answer = await book({ ...SERVICE, add_ons: BOTH, code: "TENPC" });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string }>();
    const use = await env.DB.prepare("SELECT amount_off FROM discount_code_uses WHERE hold_id = ?1")
      .bind(body.hold_id)
      .first();
    // Ten per cent of the visit and both add-ons before GST, Rs. 3,238.09, to the whole rupee.
    expect(use).toEqual({ amount_off: 32_400 });
    expect(payments.made.links[0]?.amount).toBe((await holdOf(body.hold_id))?.amount);
  });

  it("are free with a remake, which keeps nothing of their prices", async () => {
    await rohit("consulted");
    await addOnsSetNow();
    const fit = await visit(ROHIT, "first_fit", "terminated", "2026-09-19T04:30:00.000Z", IMRAN);
    await env.DB.prepare(
      `INSERT INTO visit_outcomes (id, appointment_id, ended_at, outcome, partial_reason, updated_at)
       VALUES ('visit-row-1', ?1, '2026-09-19T06:00:00.000Z', 'partial', 'piece_not_ready', ?2)`,
    )
      .bind(fit, NOW.toISOString())
      .run();
    const asked = { client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: WEDNESDAY, window: "morning" };
    const answer = await book({ ...asked, covers: fit, add_ons: BOTH });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; price: { amount: number } }>();
    expect(body.price.amount).toBe(0);
    expect(await partsOfHold(body.hold_id)).toEqual(HELD_BOTH.map((part) => ({ ...part, amount: 0 })));
    expect(await addOnsOfVisit(body.hold_id)).toEqual(visitBoth(0, 0));
  });
});
