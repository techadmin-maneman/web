// Dye booked with a visit from the console (docs/decisions/0428-dye.md): offered once it has a price and minutes, it
// holds the visit for its minutes too and puts its price on the link; a credit or a free remake pays for it, and a code
// takes its share off it. NOW is Monday 21 September 2026, 12 noon in India. Every name, number and price is made up.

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
    dye: { minutes: number; price: { amount: number } } | null;
    days: { date: string; starts: { time: string }[] }[];
  }>();

/** Dye at Rs. 800 with 5% GST in it, and 30 minutes, from before today. */
async function dyeSet(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
       VALUES ('dye', 'standard', 76190, 5, '2026-01-01')`,
    ),
    env.DB.prepare(
      "INSERT INTO dye_minutes (id, minutes, updated_by, updated_at) VALUES (1, 30, 'ops@localhost', ?1)",
    ).bind(NOW.toISOString()),
  ]);
}

const dyeOfHold = (holdId: string) =>
  env.DB.prepare("SELECT dye_minutes, dye_amount, dye_gst_percent FROM slot_holds WHERE id = ?1")
    .bind(holdId)
    .first<{ dye_minutes: number | null; dye_amount: number | null; dye_gst_percent: number | null }>();

const dyeOfVisit = (holdId: string) =>
  env.DB.prepare(
    `SELECT d.added_from, d.minutes, d.amount FROM appointment_dyes d
     JOIN slot_holds h ON h.appointment_id = d.appointment_id WHERE h.id = ?1`,
  )
    .bind(holdId)
    .first<{ added_from: string; minutes: number; amount: number }>();

const SERVICE = { client: ROHIT, kind: "service", date: WEDNESDAY, window: "evening" } as const;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  payments = createStubPayments();
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
});

describe("dye booked from the console", () => {
  it("is offered nowhere, and refused, until it has a price and minutes", async () => {
    await rohit("fitted");
    expect((await availability("kind=service")).dye).toBeNull();
    const refused = await book({ ...SERVICE, dye: true });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("is offered with a fit, never with a demo alone", async () => {
    await rohit("consulted");
    await dyeSet();
    expect((await availability("kind=first_fit")).dye).toMatchObject({ minutes: 30, price: { amount: 80_000 } });
    expect((await availability("kind=consultation")).dye).toBeNull();
    const demo = await book({ client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning", dye: true });
    expect(demo.status).toBe(422);
  });

  it("books with a demo and fit together, its minutes held and nothing paid, its price kept for the fit", async () => {
    await rohit("consulted");
    await dyeSet();
    const offered = await availability(`kind=first_fit&tier=${NATURAL.tier}&one_visit=true`);
    expect(offered.dye).toMatchObject({ minutes: 30, price: { amount: 80_000 } });
    const answer = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      one_visit: true,
      date: WEDNESDAY,
      window: "morning",
      dye: true,
    });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; pays: string; service: { minutes: number } }>();
    expect(body.pays).toBe("nothing");
    expect(body.service.minutes).toBe(offered.service.minutes + 30);
    expect(payments.made.links).toHaveLength(0);
    expect((await holdOf(body.hold_id))?.amount).toBe(0);
    expect(await dyeOfHold(body.hold_id)).toEqual({ dye_minutes: 30, dye_amount: 80_000, dye_gst_percent: 5 });
    expect(await dyeOfVisit(body.hold_id)).toEqual({ added_from: "booking", minutes: 30, amount: 80_000 });
  });

  it("offers fewer starts once ticked, as each is held for the dye's minutes too", async () => {
    await rohit("fitted");
    await dyeSet();
    // Imran's afternoon ends at a visit at 4 pm on Wednesday.
    await visit(null, "service", "scheduled", "2026-09-23T10:30:00.000Z", IMRAN);
    const startsOn = (answer: Awaited<ReturnType<typeof availability>>) =>
      answer.days.find((day) => day.date === WEDNESDAY)?.starts.map((start) => start.time) ?? [];
    const plain = startsOn(await availability("kind=service"));
    const dyed = startsOn(await availability("kind=service&dye=true"));
    expect(dyed.length).toBeLessThan(plain.length);
    expect(dyed.every((time) => plain.includes(time))).toBe(true);
  });

  it("holds the visit for its minutes and puts its price on the link, its part kept beside, and audits it", async () => {
    await rohit("fitted");
    await dyeSet();
    const answer = await book({ ...SERVICE, dye: true });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; pays: string; service: { minutes: number } }>();
    expect(body.pays).toBe("link");
    const hold = await holdOf(body.hold_id);
    const offered = await availability("kind=service");
    expect(body.service.minutes).toBe(offered.service.minutes + 30);
    expect(hold?.minutes).toBe(body.service.minutes);
    expect(hold?.amount).toBe(SERVICE_PRICE + 80_000);
    expect(payments.made.links[0]?.amount).toBe(SERVICE_PRICE + 80_000);
    expect(await dyeOfHold(body.hold_id)).toEqual({ dye_minutes: 30, dye_amount: 80_000, dye_gst_percent: 5 });
    const audit = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'visit.book'").first<{
      detail: string;
    }>();
    expect(JSON.parse(audit?.detail ?? "{}")).toMatchObject({ dye: "30" });
  });

  it("is paid for by the credit that pays for the visit, booked at once", async () => {
    await rohit("fitted");
    await dyeSet();
    await grantCredits(env.DB, { personId: ROHIT, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    const answer = await book({ ...SERVICE, dye: true });
    const body = await answer.json<{ hold_id: string; outcome: string; pays: string }>();
    expect(body).toMatchObject({ outcome: "booked", pays: "credit" });
    expect(await dyeOfVisit(body.hold_id)).toEqual({ added_from: "booking", minutes: 30, amount: 0 });
  });

  it("takes a share-off code's share off the dye too", async () => {
    await rohit("fitted");
    await dyeSet();
    await makeCode();
    const answer = await book({ ...SERVICE, dye: true, code: "TENPC" });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string }>();
    const use = await env.DB.prepare("SELECT amount_off FROM discount_code_uses WHERE hold_id = ?1")
      .bind(body.hold_id)
      .first();
    // Ten per cent of the visit and the dye before GST, Rs. 2,761.90, to the whole rupee.
    expect(use).toEqual({ amount_off: 27_600 });
    expect(payments.made.links[0]?.amount).toBe((await holdOf(body.hold_id))?.amount);
  });

  it("is free with a remake, which keeps nothing of its price", async () => {
    await rohit("consulted");
    await dyeSet();
    const fit = await visit(ROHIT, "first_fit", "terminated", "2026-09-19T04:30:00.000Z", IMRAN);
    await env.DB.prepare(
      `INSERT INTO visit_outcomes (id, appointment_id, ended_at, outcome, partial_reason, updated_at)
       VALUES ('visit-row-1', ?1, '2026-09-19T06:00:00.000Z', 'partial', 'piece_not_ready', ?2)`,
    )
      .bind(fit, NOW.toISOString())
      .run();
    const asked = { client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: WEDNESDAY, window: "morning" };
    const answer = await book({ ...asked, covers: fit, dye: true });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; price: { amount: number } }>();
    expect(body.price.amount).toBe(0);
    expect(await dyeOfHold(body.hold_id)).toEqual({ dye_minutes: 30, dye_amount: 0, dye_gst_percent: 5 });
    expect(await dyeOfVisit(body.hold_id)).toEqual({ added_from: "booking", minutes: 30, amount: 0 });
  });
});
