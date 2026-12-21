// Dye chosen with a visit in the app (docs/decisions/0428-dye.md): offered only once it has a price and minutes, it
// grows the time held by its minutes and the amount by its price, and a credit that pays for the visit pays for the dye
// too. NOW is Monday 21 September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, SANA, client, technician } from "./client-booking-fixtures.ts";

let app: App;

type Who = { readonly id: string; readonly cookie: string };

const DAY = "2026-09-24";
/** 4 pm that day in India. */
const DAY_4PM = "2026-09-24T10:30:00.000Z";

const post = (who: Who, path: string, body: object) =>
  request(app, path, {
    method: "POST",
    headers: { Cookie: who.cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
    body: JSON.stringify(body),
  });

const availability = async (who: Who, query: string) =>
  (await request(app, `/api/availability?${query}`, { headers: { Cookie: who.cookie } })).json<{
    service: { minutes: number };
    dye: { minutes: number; price: { amount: number } } | null;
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

interface Held {
  id: string;
  service: { minutes: number };
  price: { amount: number };
  dye: { minutes: number; price: { amount: number } } | null;
}

beforeEach(async () => {
  await markDatabase();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANA, "Sana Mirza", "SM");
  await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(SANA).run();
});

describe("dye at booking", () => {
  it("is offered nowhere, and refused, until it has a price and minutes", async () => {
    const rohit = await client();
    expect((await availability(rohit, "type=service")).dye).toBeNull();
    const refused = await post(rohit, "/api/holds", { type: "service", date: DAY, starts_at: DAY_4PM, dye: true });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("grows the time held by its minutes and the amount by its price, its part kept beside", async () => {
    await dyeSet();
    const rohit = await client();
    const offered = await availability(rohit, "type=service");
    expect(offered.dye).toMatchObject({ minutes: 30, price: { amount: 80_000 } });
    const plain = await (
      await post(rohit, "/api/holds", { type: "service", date: DAY, starts_at: DAY_4PM })
    ).json<Held>();
    expect(plain.dye).toBeNull();
    const withDye = await post(rohit, "/api/holds", { type: "service", date: DAY, starts_at: DAY_4PM, dye: true });
    expect(withDye.status).toBe(201);
    const held = await withDye.json<Held>();
    expect(held.id).not.toBe(plain.id);
    expect(held.service.minutes).toBe(plain.service.minutes + 30);
    expect(held.price.amount).toBe(plain.price.amount + 80_000);
    expect(held.dye).toEqual({ minutes: 30, price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 } });
  });

  it("refuses dye with a move", async () => {
    await dyeSet();
    const rohit = await client();
    const moving = crypto.randomUUID();
    const refused = await post(rohit, "/api/holds", {
      type: "service",
      date: DAY,
      starts_at: DAY_4PM,
      moving,
      dye: true,
    });
    expect(refused.status).toBe(400);
  });

  it("is paid for by the credit that pays for the visit", async () => {
    await dyeSet();
    const rohit = await client();
    await grantCredits(env.DB, { personId: rohit.id, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    const held = await (
      await post(rohit, "/api/holds", { type: "service", date: DAY, starts_at: DAY_4PM, dye: true })
    ).json<Held>();
    expect((await post(rohit, "/api/bookings", { hold_id: held.id, terms: true })).status).toBe(201);
    const dye = await env.DB.prepare(
      `SELECT d.added_from, d.minutes, d.amount, d.agreed_at FROM appointment_dyes d
       JOIN slot_holds h ON h.appointment_id = d.appointment_id WHERE h.id = ?1`,
    )
      .bind(held.id)
      .first<{ added_from: string; minutes: number; amount: number; agreed_at: string | null }>();
    expect(dye).toMatchObject({ added_from: "booking", minutes: 30, amount: 0 });
    expect(dye?.agreed_at).not.toBeNull();
  });
});

describe("dye in the app before and after booking", () => {
  const me = async (who: Who) =>
    (await request(app, "/api/me", { headers: { Cookie: who.cookie } })).json<{
      booking: { services: { type: string; dye: { minutes: number; price: { amount: number } } | null }[] };
      next_visit: { dye: boolean } | null;
    }>();

  it("names dye with each service offered once it has a price and minutes, and none before", async () => {
    const rohit = await client();
    const before = (await me(rohit)).booking.services;
    expect(before.length).toBeGreaterThan(0);
    expect(before.map((service) => service.dye)).toEqual(before.map(() => null));
    await dyeSet();
    const service = (await me(rohit)).booking.services.find((each) => each.type === "service");
    expect(service?.dye).toEqual({ minutes: 30, price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 } });
  });

  it("says the visit booked with dye has it, and one booked without has none", async () => {
    await dyeSet();
    const rohit = await client();
    const held = await (
      await post(rohit, "/api/holds", { type: "service", date: DAY, starts_at: DAY_4PM, dye: true })
    ).json<Held>();
    await grantCredits(env.DB, { personId: rohit.id, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run();
    expect((await post(rohit, "/api/bookings", { hold_id: held.id, terms: true })).status).toBe(201);
    expect((await me(rohit)).next_visit).toMatchObject({ dye: true });
    await env.DB.prepare("UPDATE appointment_dyes SET removed_at = ?1").bind(NOW.toISOString()).run();
    expect((await me(rohit)).next_visit).toMatchObject({ dye: false });
  });
});
