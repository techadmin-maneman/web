// Booking in the app: availability and holds (docs/decisions/0045-self-serve-booking.md). NOW is Monday
// 21 September 2026, 12 noon in India, so the first bookable day is Tuesday the
// 22nd. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { DEFAULT_SLOT_TIMES, unitAt, windowAt } from "../../../src/policy/slot-times.ts";
import { appFor, fakeDependencies, LOCAL_SETTINGS, markDatabase, NOW, request, savedAddress } from "../helpers.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { aPerson } from "../fixtures/index.ts";
import {
  IMRAN,
  SANDEEP,
  SANA,
  technician,
  essential,
  client,
  visit,
  later,
  theFirstFit,
} from "./client-booking-fixtures.ts";

let app: App;

const hold = (who: { cookie: string }, body: object, on: App = app) =>
  request(on, "/api/holds", {
    method: "POST",
    headers: { Cookie: who.cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  await markDatabase();
  app = appFor("local", fakeDependencies(), {}, "client");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await technician(SANDEEP, "Sandeep Rawat", "SR");
  await technician(SANA, "Sana Mirza", "SM");
  await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(SANA).run();
  await theFirstFit();
});

describe("the working day", () => {
  it("reads a time of day as its half-slot and window", () => {
    const unit = (time: string) => unitAt(time, DEFAULT_SLOT_TIMES);
    const window = (time: string) => windowAt(time, DEFAULT_SLOT_TIMES);
    expect([unit("09:00"), unit("11:15"), unit("12:00"), unit("18:30")]).toEqual([0, 1, 2, 7]);
    expect([window("09:30"), window("12:00"), window("16:00")]).toEqual(["morning", "afternoon", "evening"]);
  });
});

describe("GET /api/availability", () => {
  it("offers 14 days from today, each window open where a technician is free", async () => {
    const rohit = await client();
    const answer = await request(app, "/api/availability?type=service", { headers: { Cookie: rohit.cookie } });
    expect(answer.status).toBe(200);
    const body = await answer.json<{
      price: object;
      days: { date: string; windows: { window: string; open: boolean }[] }[];
    }>();
    // The price on the first day, today, under the price book's row before 22 September.
    expect(body.price).toEqual({ amount_ex_gst: 200000, amount: 210000, gst_percent: 5 });
    // Who would come is never promised.
    expect(body).not.toHaveProperty("regular");
    expect(body.days).toHaveLength(14);
    expect(body.days[0]?.date).toBe("2026-09-21");
    expect(body.days[1]).toMatchObject({
      date: "2026-09-22",
      price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 },
      // Each window with its hours that day (docs/decisions/0102-window-times.md). At noon on Monday, Tuesday's
      // morning and noon windows are already inside the 24 hours, so a service visit booked in them is charged to change.
      windows: [
        { window: "morning", start: "09:00", end: "12:00", open: true, change_charged: true },
        { window: "afternoon", start: "12:00", end: "16:00", open: true, change_charged: true },
        { window: "evening", start: "16:00", end: "20:00", open: true, change_charged: false },
      ],
    });
  });

  // A window inside the notice is still sold, and marked.
  it("marks only the windows inside the notice ops set, and none where the kind costs nothing to change late", async () => {
    type Marks = { change_notice_hours: number; days: { windows: { change_charged: boolean }[] }[] };
    const opsSet = (name: string, value: unknown) =>
      env.DB.prepare("INSERT OR REPLACE INTO ops_settings (name, value, set_by, set_at) VALUES (?1, ?2, 'ops', ?3)")
        .bind(name, JSON.stringify(value), NOW.toISOString())
        .run();
    const rohit = await client();
    // A new isolate each time, so the settings are read afresh rather than from the minute's cache.
    const marks = async () => {
      const answer = await request(later(0), "/api/availability?type=service", { headers: { Cookie: rohit.cookie } });
      const body = await answer.json<Marks>();
      // Tuesday and Wednesday, after today.
      return { hours: body.change_notice_hours, firstTwoDays: body.days.slice(1, 3).map((day) => day.windows) };
    };

    await opsSet("change_notice_hours", 48);
    const inside48 = await marks();
    expect(inside48.hours).toBe(48);
    expect(inside48.firstTwoDays.map((windows) => windows.map((each) => each.change_charged))).toEqual([
      [true, true, true],
      [true, true, false],
    ]);

    await opsSet("late_change_charge", {
      consultation: "nothing",
      first_fit: "late_fee",
      service: "nothing",
      replacement: "visit",
    });
    const neverCharged = await marks();
    expect(neverCharged.firstTwoDays.flat().map((each) => each.change_charged)).not.toContain(true);
  });

  it("leaves the evening off a first fit, which cannot start that late, and names the last day to ask for", async () => {
    const lead = await client(true);
    await essential();
    const ask = async (from: string) =>
      (
        await request(app, `/api/availability?type=first_fit&tier=essential&from=${from}`, {
          headers: { Cookie: lead.cookie },
        })
      ).json<{ last: string; days: { date: string; windows: { window: string }[] }[] }>();
    const first = await ask("2026-09-22");
    expect(first.days[0]?.windows.map((each) => each.window)).toEqual(["morning", "afternoon"]);
    // Forty-five days from tomorrow.
    expect(first.last).toBe("2026-11-05");

    // "Later dates" asks from the day after the last shown; the strip still ends on the last day.
    const later = await ask("2026-11-01");
    expect(later.days[0]?.date).toBe("2026-10-23");
    expect(later.days.at(-1)?.date).toBe("2026-11-05");
  });

  // A technician never takes two of a client's visits in a row (docs/decisions/0111).
  // Never the same technician twice in a row, unless nobody else in the city is free (ADR 0117).
  it("keeps a window open with the technician of the client's last visit where nobody else is free", async () => {
    const rohit = await client(false, { lastWith: IMRAN });
    const strip = async () =>
      (
        await request(app, "/api/availability?type=service&from=2026-09-23", { headers: { Cookie: rohit.cookie } })
      ).json<{ days: { windows: { window: string; open: boolean }[] }[] }>();
    expect((await strip()).days[0]?.windows[1]).toMatchObject({ window: "afternoon", open: true });

    await visit(null, "first_fit", "dispatched", "2026-09-23T07:30:00.000Z", SANDEEP); // Wednesday, 1 pm
    expect((await strip()).days[0]?.windows[1]).toMatchObject({ window: "afternoon", open: true });
  });

  it("keeps a window open with the technician of the client's next visit where nobody else is free", async () => {
    const rohit = await client();
    await visit(rohit.id, "service", "scheduled", "2026-09-28T06:30:00.000Z", IMRAN); // next Monday, with Imran
    await visit(null, "first_fit", "dispatched", "2026-09-23T07:30:00.000Z", SANDEEP); // Wednesday, 1 pm
    const strip = await (
      await request(app, "/api/availability?type=service&from=2026-09-23", { headers: { Cookie: rohit.cookie } })
    ).json<{ days: { windows: { window: string; open: boolean }[] }[] }>();
    expect(strip.days[0]?.windows[1]).toMatchObject({ window: "afternoon", open: true });
  });

  it("will not offer a kind of visit the client may not book, and is off where self-serve booking is", async () => {
    const lead = await client(true);
    const service = await request(app, "/api/availability?type=service", { headers: { Cookie: lead.cookie } });
    expect(service.status).toBe(422);
    const firstFit = await request(app, "/api/availability?type=first_fit&tier=standard", {
      headers: { Cookie: lead.cookie },
    });
    expect(firstFit.status).toBe(200);

    const off = appFor(
      "local",
      fakeDependencies(),
      { ...LOCAL_SETTINGS, selfServeBooking: false, selfServeConsultations: false },
      "client",
    );
    const answer = await request(off, "/api/availability?type=first_fit", { headers: { Cookie: lead.cookie } });
    expect(answer.status).toBe(409);
    expect((await answer.json<{ error: { code: string } }>()).error.code).toBe("ops_assisted");
  });

  // At launch with no online payment: a consultation costs nothing, so the client books it; a paid visit goes to ops.
  it("books a consultation itself while online payment is off, and sends a paid visit to ops", async () => {
    const lead = await client(true);
    const free = appFor("local", fakeDependencies(), { ...LOCAL_SETTINGS, selfServeBooking: false }, "client");
    const ask = (path: string) => request(free, path, { headers: { Cookie: lead.cookie } });

    // This lead has had their consultation, so none is offered again; but the app asked, and was not sent to ops.
    expect((await ask("/api/availability?type=consultation")).status).not.toBe(409);
    const firstFit = await ask("/api/availability?type=first_fit&tier=standard");
    expect(firstFit.status).toBe(409);
    expect((await firstFit.json<{ error: { code: string } }>()).error.code).toBe("ops_assisted");
    const me = await (await ask("/api/me")).json<{ booking: { self_serve: boolean; self_serve_kinds: string[] } }>();
    expect(me.booking).toMatchObject({ self_serve: false, self_serve_kinds: ["consultation"] });
  });
});

describe("a consultation and fit in one visit (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md)", () => {
  /** Someone new, with an address we come to, signed in to the app. */
  const someoneNew = async () => {
    const person = { id: crypto.randomUUID() };
    await aPerson({ id: person.id, name: "Kabir Sood" });
    await savedAddress(person.id, "122018");
    const session = await openSession(env.DB, { kind: "client", subjectId: person.id, deviceLabel: null, now: NOW });
    return { id: person.id, cookie: `mm_app=${session}` };
  };

  it("holds both visits' time for someone new, with nothing paid, under its own terms; never once consulted", async () => {
    const kabir = await someoneNew();
    const person = { id: kabir.id };
    const days = await request(app, "/api/availability?type=first_fit&one_visit=true", {
      headers: { Cookie: kabir.cookie },
    });
    expect(days.status).toBe(200);
    const offered = await days.json<{
      service: { name: string; minutes: number };
      price: { amount: number };
      days: { date: string; starts: { starts_at: string; open: boolean }[] }[];
    }>();
    // Its own two hours, whatever the consultation and the first fit are booked for.
    expect(offered.service).toMatchObject({ name: "Demo and fit", minutes: 120 });
    expect(offered.price.amount).toBe(0);
    const day = offered.days.find((each) => each.starts.some((start) => start.open));
    const start = day?.starts.find((each) => each.open);
    if (day === undefined || start === undefined) throw new Error("a start is open in the fortnight");

    const held = await hold(kabir, { type: "first_fit", one_visit: true, date: day.date, starts_at: start.starts_at });
    expect(held.status).toBe(201);
    const row = await env.DB.prepare(
      "SELECT one_visit, minutes, amount, late_change_charge, no_show_charge FROM slot_holds WHERE person_id = ?1",
    )
      .bind(person.id)
      .first();
    expect(row).toEqual({
      one_visit: 1,
      minutes: 120,
      amount: 0,
      late_change_charge: "nothing",
      no_show_charge: "nothing",
    });

    const consulted = await client(true);
    const refused = await request(app, "/api/availability?type=first_fit&one_visit=true", {
      headers: { Cookie: consulted.cookie },
    });
    expect((await refused.json<{ error: { code: string } }>()).error.code).toBe("not_bookable");
  });

  it("starts in the morning or the afternoon, never the evening, as on the site and in the console", async () => {
    // The one visit's two hours would fit in the evening.
    const kabir = await someoneNew();
    const offered = await (
      await request(app, "/api/availability?type=first_fit&one_visit=true", { headers: { Cookie: kabir.cookie } })
    ).json<{
      service: { minutes: number };
      days: {
        date: string;
        windows: { window: string; end: string }[];
        starts: { time: string; starts_at: string; open: boolean }[];
      }[];
    }>();
    expect(offered.service.minutes).toBe(120);
    const [day] = offered.days;
    const afternoon = day?.windows.find((each) => each.window === "afternoon");
    if (day === undefined || afternoon === undefined) throw new Error("the strip's first day has an afternoon");
    expect(day.windows.map((each) => each.window)).toEqual(["morning", "afternoon"]);
    expect(day.starts.filter((start) => start.time >= afternoon.end)).toEqual([]);

    const held = await hold(kabir, {
      type: "first_fit",
      one_visit: true,
      date: day.date,
      starts_at: new Date(`${day.date}T${afternoon.end}:00+05:30`).toISOString(),
    });
    expect(held.status).toBe(400);
  });
});

describe("what a client may book, and when (docs/decisions/0068-a-paid-hold-is-kept.md)", () => {
  const availability = async (who: { cookie: string }, type = "service") =>
    (await request(app, `/api/availability?type=${type}`, { headers: { Cookie: who.cookie } })).json<{
      days: { date: string; price: { amount: number }; windows: { open: boolean }[] }[];
    }>();

  it("offers no second first fit while one is still to happen, nor starts paying for one", async () => {
    const lead = await client(true);
    const first = await (
      await hold(lead, { type: "first_fit", tier: "standard", date: "2026-09-24", window: "morning" })
    ).json<{
      id: string;
    }>();
    // Ops booked the first fit in FSM meanwhile.
    await visit(lead.id, "first_fit", "scheduled", "2026-09-25T03:30:00.000Z", SANDEEP);
    const second = await hold(lead, { type: "first_fit", tier: "standard", date: "2026-09-26", window: "morning" });
    expect(second.status).toBe(422);
    const paying = await request(app, "/api/bookings", {
      method: "POST",
      headers: { Cookie: lead.cookie, "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify({ hold_id: first.id, terms: true }),
    });
    expect(paying.status).toBe(409);
  });

  it("offers nothing, and holds nothing, on a day ops blacked out", async () => {
    await env.DB.prepare("INSERT INTO visit_blackouts (date, reason) VALUES ('2026-09-23', 'Dussehra')").run();
    const rohit = await client();
    const { days } = await availability(rohit);
    expect(days.find((day) => day.date === "2026-09-23")?.windows.map((window) => window.open)).toEqual([
      false,
      false,
      false,
    ]);
    expect((await hold(rohit, { type: "service", date: "2026-09-23", window: "afternoon" })).status).toBe(409);
  });

  it("prices each day at the price in force on it", async () => {
    await env.DB.prepare(
      "INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from) VALUES ('service', 'standard', 210000, 0, '2026-09-25')",
    ).run();
    const { days } = await availability(await client());
    expect(days.find((day) => day.date === "2026-09-24")?.price.amount).toBe(200000);
    expect(days.find((day) => day.date === "2026-09-25")?.price.amount).toBe(210000);
  });
});
