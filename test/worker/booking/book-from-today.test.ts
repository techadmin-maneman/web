// Booking from today in the app (docs/decisions/0429-book-from-today.md): a demo, a service and a replacement for later
// today, from the lead time ops set, as Booking for today allows; a service on any day however far off its due day; a
// first fit never for today. NOW is Monday 21 September 2026, 12 noon in India, and the lead time 3 hours, so today's
// first start is 3 pm. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { SAME_DAY_BOOKING } from "../../../src/policy/start-times.ts";
import { aGenericFirstFit } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, SANA, client, essential, technician, wornPiece } from "./client-booking-fixtures.ts";

let app: App;

type Who = { readonly id: string; readonly cookie: string };

const TODAY = "2026-09-21";
/** 4 pm today in India, after the lead time. */
const TODAY_4PM = "2026-09-21T10:30:00.000Z";
/** 1 pm today in India, inside the lead time. */
const TODAY_1PM = "2026-09-21T07:30:00.000Z";

const hold = (who: Who, body: object) =>
  request(app, "/api/holds", {
    method: "POST",
    headers: { Cookie: who.cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
    body: JSON.stringify(body),
  });

const availability = async (who: Who, query: string) =>
  (await request(app, `/api/availability?${query}`, { headers: { Cookie: who.cookie } })).json<{
    opens: string;
    days: { date: string }[];
  }>();

const sameDay = (value: object) =>
  env.DB.prepare("INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('same_day_booking', ?1, 'ops', ?2)")
    .bind(JSON.stringify({ ...SAME_DAY_BOOKING, ...value }), NOW.toISOString())
    .run();

/** A lead who has booked nothing yet: a demo is what they may book. */
async function lead(): Promise<Who> {
  const who = await client();
  await env.DB.prepare("DELETE FROM appointments WHERE person_id = ?1").bind(who.id).run();
  return who;
}

beforeEach(async () => {
  await markDatabase();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANA, "Sana Mirza", "SM");
  await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(SANA).run();
  await aGenericFirstFit();
});

describe("booking for later today", () => {
  it("books a demo for later today, never inside the lead time", async () => {
    const rohit = await lead();
    expect((await availability(rohit, "type=consultation")).days[0]?.date).toBe(TODAY);
    const early = await hold(rohit, { type: "consultation", date: TODAY, starts_at: TODAY_1PM });
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ error: { code: "taken" } });
    expect((await hold(rohit, { type: "consultation", date: TODAY, starts_at: TODAY_4PM })).status).toBe(201);
  });

  it("books a service for later today, ten days before it falls due", async () => {
    // Their last service was on 1 September, so the next falls due on 1 October.
    const rohit = await client();
    const me = await (
      await request(app, "/api/me", { headers: { Cookie: rohit.cookie } })
    ).json<{
      booking: { next: { type: string; due_on: string } };
    }>();
    expect(me.booking.next).toMatchObject({ type: "service", due_on: "2026-10-01" });
    expect((await availability(rohit, "type=service")).opens).toBe(TODAY);
    const held = await hold(rohit, { type: "service", date: TODAY, starts_at: TODAY_4PM });
    expect(held.status).toBe(201);
    expect(await held.json()).toMatchObject({ type: "service", date: TODAY });
  });

  it("books a replacement for later today, once the month its hair patch falls due has begun", async () => {
    const rohit = await client();
    await wornPiece(rohit.id, "2026-09-28");
    expect((await availability(rohit, "type=replacement")).opens).toBe(TODAY);
    expect((await hold(rohit, { type: "replacement", date: TODAY, starts_at: TODAY_4PM })).status).toBe(201);
  });

  it("offers nothing today for a visit Booking for today keeps to another day", async () => {
    await sameDay({ service: "no" });
    const rohit = await client();
    const held = await hold(rohit, { type: "service", date: TODAY, starts_at: TODAY_4PM });
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ error: { code: "taken" } });
  });

  it("refuses a first fit for today, even where Booking for today would allow it", async () => {
    await sameDay({ first_fit: "yes" });
    await essential();
    const rohit = await client(true);
    expect((await availability(rohit, "type=first_fit&tier=essential")).opens).toBe("2026-09-22");
    const held = await hold(rohit, { type: "first_fit", tier: "essential", date: TODAY, starts_at: TODAY_4PM });
    expect(held.status).toBe(422);
    expect(await held.json()).toMatchObject({ error: { code: "not_bookable" } });
  });
});
