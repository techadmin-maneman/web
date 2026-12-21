// Add-ons chosen with a visit in the app (docs/decisions/0431-add-ons.md): offered only once each has a price and
// minutes, they grow the time held by their minutes and the amount by their prices, and a credit that pays for the visit
// pays for them too. Dye and a second add-on throughout. NOW is Monday 21 September 2026, 12 noon in India. Every name
// and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, SANA, client, technician } from "./client-booking-fixtures.ts";
import { addOnsSet, DYE, SCALP } from "./add-on-fixtures.ts";

let app: App;

type Who = { readonly id: string; readonly cookie: string };

const DAY = "2026-09-24";
/** 4 pm that day in India. */
const DAY_4PM = "2026-09-24T10:30:00.000Z";
const AT_4PM = { type: "service", date: DAY, starts_at: DAY_4PM };

const post = (who: Who, path: string, body: object) =>
  request(app, path, {
    method: "POST",
    headers: { Cookie: who.cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
    body: JSON.stringify(body),
  });

interface Offered {
  code: string;
  minutes: number;
  price: { amount: number };
}

const availability = async (who: Who, query: string) =>
  (await request(app, `/api/availability?${query}`, { headers: { Cookie: who.cookie } })).json<{
    service: { minutes: number };
    add_ons: Offered[];
  }>();

interface Held {
  id: string;
  service: { minutes: number };
  price: { amount: number };
  add_ons: Offered[];
}

const held = async (who: Who, body: object) => (await post(who, "/api/holds", { ...AT_4PM, ...body })).json<Held>();

beforeEach(async () => {
  await markDatabase();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANA, "Sana Mirza", "SM");
  await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(SANA).run();
});

describe("add-ons at booking", () => {
  it("offers none, and refuses one, until it has a price and minutes", async () => {
    const rohit = await client();
    expect((await availability(rohit, "type=service")).add_ons).toEqual([]);
    const refused = await post(rohit, "/api/holds", { ...AT_4PM, add_ons: ["dye"] });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("grows the time held by their minutes and the amount by their prices, each part kept beside", async () => {
    await addOnsSet(NOW);
    const rohit = await client();
    expect((await availability(rohit, "type=service")).add_ons).toEqual([DYE, SCALP]);
    const plain = await held(rohit, {});
    expect(plain.add_ons).toEqual([]);
    const both = await post(rohit, "/api/holds", { ...AT_4PM, add_ons: ["scalp_care", "dye"] });
    expect(both.status).toBe(201);
    const withBoth = await both.json<Held>();
    expect(withBoth.id).not.toBe(plain.id);
    expect(withBoth.service.minutes).toBe(plain.service.minutes + 50);
    expect(withBoth.price.amount).toBe(plain.price.amount + 130_000);
    expect(withBoth.add_ons).toEqual([DYE, SCALP]);
    const one = await held(rohit, { add_ons: ["scalp_care"] });
    expect(one.id).not.toBe(withBoth.id);
    expect(one.service.minutes).toBe(plain.service.minutes + 20);
    expect(one.add_ons).toEqual([SCALP]);
  });

  it("gives back the hold at Checkout asked for with the same add-ons, in any order, and no other", async () => {
    await addOnsSet(NOW);
    const rohit = await client();
    const first = await held(rohit, { add_ons: ["dye", "scalp_care"] });
    expect((await post(rohit, "/api/bookings", { hold_id: first.id, terms: true })).status).toBe(201);
    expect((await held(rohit, { add_ons: ["scalp_care", "dye"] })).id).toBe(first.id);
    expect((await held(rohit, { add_ons: ["dye"] })).id).not.toBe(first.id);
  });

  it("refuses add-ons with a move, one asked twice, and one not offered", async () => {
    await addOnsSet(NOW);
    const rohit = await client();
    const moving = crypto.randomUUID();
    expect((await post(rohit, "/api/holds", { ...AT_4PM, moving, add_ons: ["dye"] })).status).toBe(400);
    expect((await post(rohit, "/api/holds", { ...AT_4PM, add_ons: ["dye", "dye"] })).status).toBe(400);
    await env.DB.prepare("UPDATE add_ons SET offered = 0 WHERE code = 'scalp_care'").run();
    expect((await post(rohit, "/api/holds", { ...AT_4PM, add_ons: ["dye", "scalp_care"] })).status).toBe(422);
  });

  it("moves a visit with its add-ons' minutes, and books a charged move's new visit for the service alone", async () => {
    await addOnsSet(NOW);
    const rohit = await client();
    const plain = (await availability(rohit, "type=service")).service.minutes;
    await grantCredits(env.DB, { personId: rohit.id, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    const both = await held(rohit, { add_ons: ["dye", "scalp_care"] });
    expect((await post(rohit, "/api/bookings", { hold_id: both.id, terms: true })).status).toBe(201);
    const booked = await env.DB.prepare("SELECT appointment_id FROM slot_holds WHERE id = ?1")
      .bind(both.id)
      .first<{ appointment_id: string }>();
    const moving = `type=service&moving=${booked?.appointment_id}`;
    expect((await availability(rohit, moving)).service.minutes).toBe(plain + 50);
    // Brought inside the 24 hours before it, where moving it is charged.
    await env.DB.prepare(
      `UPDATE appointments SET window_start = strftime('%Y-%m-%dT%H:%M:%fZ', window_start, '-3 days'),
         window_end = strftime('%Y-%m-%dT%H:%M:%fZ', window_end, '-3 days') WHERE id = ?1`,
    )
      .bind(booked?.appointment_id)
      .run();
    expect((await availability(rohit, moving)).service.minutes).toBe(plain);
  });

  it("is paid for by the credit that pays for the visit", async () => {
    await addOnsSet(NOW);
    const rohit = await client();
    await grantCredits(env.DB, { personId: rohit.id, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    const both = await held(rohit, { add_ons: ["dye", "scalp_care"] });
    expect((await post(rohit, "/api/bookings", { hold_id: both.id, terms: true })).status).toBe(201);
    const { results } = await env.DB.prepare(
      `SELECT d.add_on, d.added_from, d.minutes, d.amount, d.agreed_at IS NOT NULL AS agreed FROM appointment_add_ons d
       JOIN slot_holds h ON h.appointment_id = d.appointment_id WHERE h.id = ?1 ORDER BY d.add_on`,
    )
      .bind(both.id)
      .all();
    expect(results).toEqual([
      { add_on: "dye", added_from: "booking", minutes: 30, amount: 0, agreed: 1 },
      { add_on: "scalp_care", added_from: "booking", minutes: 20, amount: 0, agreed: 1 },
    ]);
  });
});

describe("add-ons in the app before and after booking", () => {
  const me = async (who: Who) =>
    (await request(app, "/api/me", { headers: { Cookie: who.cookie } })).json<{
      booking: { services: { type: string; add_ons: Offered[] }[] };
      next_visit: { add_ons: string[] } | null;
    }>();

  it("names the add-ons with each service offered once they have a price and minutes, and none before", async () => {
    const rohit = await client();
    const before = (await me(rohit)).booking.services;
    expect(before.length).toBeGreaterThan(0);
    expect(before.map((service) => service.add_ons)).toEqual(before.map(() => []));
    await addOnsSet(NOW);
    const service = (await me(rohit)).booking.services.find((each) => each.type === "service");
    expect(service?.add_ons).toEqual([DYE, SCALP]);
  });

  it("names the add-ons the visit was booked with, and drops one taken off", async () => {
    await addOnsSet(NOW);
    const rohit = await client();
    const both = await held(rohit, { add_ons: ["dye", "scalp_care"] });
    await grantCredits(env.DB, { personId: rohit.id, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    expect((await post(rohit, "/api/bookings", { hold_id: both.id, terms: true })).status).toBe(201);
    expect((await me(rohit)).next_visit).toMatchObject({ add_ons: ["Dye", "Scalp care"] });
    await env.DB.prepare("UPDATE appointment_add_ons SET removed_at = ?1 WHERE add_on = 'dye'")
      .bind(NOW.toISOString())
      .run();
    expect((await me(rohit)).next_visit).toMatchObject({ add_ons: ["Scalp care"] });
  });
});
