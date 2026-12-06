// Booking from the public site (docs/decisions/0051-booking-from-the-site.md): the same path the
// referral landing takes, without an invite. NOW is Monday 21 September 2026, noon in India.
// Every name and number here is made up.

import { aGenericFirstFit, aPackage } from "../fixtures/index.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeQueue, markDatabase, NOW, provedNumberCode, request, withProof } from "../helpers.ts";
import { ADDRESS, pincode, VISITOR, post, site } from "./consultations-fixtures.ts";
import { BOOKING_RULES, SAME_DAY_BOOKING } from "../../../src/policy/start-times.ts";

beforeEach(async () => {
  await markDatabase();
  await aGenericFirstFit();
  await env.DB.prepare(
    "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at, city, fits_trained) VALUES ('t1', 't1', 'Imran Qureshi', 'IQ', 1, ?1, 'Gurgaon', 1)",
  )
    .bind(NOW.toISOString())
    .run();
});

// The form drew every day and window, so a full one failed only after the whole form was filled.
describe("GET /api/availability/public", () => {
  type Open = {
    plan: string;
    days: {
      date: string;
      windows: Record<string, boolean>;
      hours: unknown;
      starts: { time: string; open: boolean }[];
    }[];
  };
  const ALL_OPEN = { morning: true, afternoon: true, evening: true };
  const NONE_OPEN = { morning: false, afternoon: false, evening: false };
  /** Each window's hours that day, the times in code while ops set none. */
  const HOURS = {
    morning: { start: "09:00", end: "12:00" },
    afternoon: { start: "12:00", end: "16:00" },
    evening: { start: "16:00", end: "20:00" },
  };

  const open = (query: string, settings = {}) => request(site(settings), `/api/availability/public?${query}`);
  const daysOf = async (query: string, settings = {}) => {
    const answer = await open(query, settings);
    expect(answer.status).toBe(200);
    return (await answer.json<Open>()).days;
  };
  const windowsOn = (days: Open["days"], date: string) => days.find((day) => day.date === date)?.windows;
  const book = async (body: object) =>
    request(
      site(),
      "/api/consultation",
      post(
        await withProof({
          ...VISITOR,
          pincode: "122018",
          date: "2026-09-23",
          window: "morning",
          consent: true,
          terms: true,
          address: ADDRESS,
          ...body,
        }),
      ),
      { CRM_QUEUE: fakeQueue() },
    );

  beforeEach(async () => {
    await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
  });

  it("answers the fortnight from today, open where someone is free, for a minute's cache, naming nobody", async () => {
    const answer = await open("pincode=122018&plan=consultation");

    expect(answer.status).toBe(200);
    expect(answer.headers.get("Cache-Control")).toBe("public, max-age=60");
    const text = await answer.text();
    expect(text).not.toContain("Imran");
    const { plan, days } = JSON.parse(text) as Open;
    expect(plan).toBe("consultation");
    expect(days).toHaveLength(14);
    const tomorrow = days.find((day) => day.date === "2026-09-22");
    expect(tomorrow).toMatchObject({ windows: ALL_OPEN, hours: HOURS });
    // Its starts every half hour from 9, the last an hour's consultation and its wrap-up end by 8.
    expect(tomorrow?.starts.map((start) => start.time)).toEqual(
      Array.from({ length: 20 }, (_, index) => {
        const minute = 9 * 60 + index * 30;
        return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
      }),
    );
    expect(tomorrow?.starts.every((start) => start.open)).toBe(true);
    expect(days.at(-1)?.date).toBe("2026-10-04");
  });

  // At 10:55 on 18 Nov the site offered nothing before the next morning, where the app would have booked 14:00 that day.
  it("offers today from the lead time on while ops let consultations be booked for today, and refuses earlier", async () => {
    const days = await daysOf("pincode=122018&plan=consultation");
    // Noon on Monday, with a three-hour lead: from 15:00.
    const today = days[0];
    expect(today?.date).toBe("2026-09-21");
    expect(today?.starts.filter((start) => start.open).map((start) => start.time)[0]).toBe("15:00");
    expect(today?.windows).toEqual({ morning: false, afternoon: true, evening: true });

    expect((await book({ date: "2026-09-21", window: "evening", starts_at: "2026-09-21T10:30:00.000Z" })).status).toBe(
      201,
    );
    const early = await book({
      mobile: "9810000003",
      date: "2026-09-21",
      window: "afternoon",
      starts_at: "2026-09-21T07:30:00.000Z",
    });
    expect(await early.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("asks ops for today only at a start the form offers, while self-serve booking is off", async () => {
    const off = { selfServeBooking: false, selfServeConsultations: false };
    const ask = async (body: object) =>
      request(
        site(off),
        "/api/consultation",
        post(
          await withProof({
            ...VISITOR,
            pincode: "122018",
            consent: true,
            terms: true,
            address: ADDRESS,
            date: "2026-09-21",
            window: "evening",
            ...body,
          }),
        ),
        { CRM_QUEUE: fakeQueue() },
      );
    // 19:30 is no start: an hour and its wrap-up end by 8 only from 18:30.
    expect(await (await ask({ starts_at: "2026-09-21T14:00:00.000Z" })).json()).toMatchObject({
      error: { code: "not_bookable" },
    });
    // A morning start sent with the evening window is refused for its window, on any day.
    expect(await (await ask({ starts_at: "2026-09-21T04:30:00.000Z" })).json()).toMatchObject({
      error: { code: "invalid_request", fields: ["starts_at"] },
    });
    expect((await ask({ starts_at: "2026-09-21T13:00:00.000Z" })).status).toBe(201);
  });

  // The request grid is an hour long; a slot is its own length, and the hold keeps it to its own starts.
  it("books a shorter consultation today at a late start the form offers", async () => {
    await env.DB.prepare("UPDATE services SET minutes = 45 WHERE kind = 'consultation'").run();
    const days = await daysOf("pincode=122018&plan=consultation");
    expect(days[0]?.starts.find((start) => start.time === "19:00")).toMatchObject({ open: true });
    const late = await book({ date: "2026-09-21", window: "evening", starts_at: "2026-09-21T13:30:00.000Z" });
    expect(late.status).toBe(201);
  });

  it("offers nothing today while ops keep consultations to another day", async () => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('same_day_booking', ?1, 'ops', ?2)",
    )
      .bind(JSON.stringify({ ...SAME_DAY_BOOKING, consultation: "no" }), NOW.toISOString())
      .run();
    const days = await daysOf("pincode=122018&plan=consultation");
    expect(days).toHaveLength(14);
    expect(days[0]?.date).toBe("2026-09-22");
    const today = await book({ date: "2026-09-21", window: "evening", starts_at: "2026-09-21T10:30:00.000Z" });
    expect(await today.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("closes a day once its technician's is full, as booking it would be refused, and a day ops blacked out", async () => {
    // A visit a technician a day, so one booking fills Imran's day.
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('booking_rules', ?1, 'ops', ?2)",
    )
      .bind(JSON.stringify({ ...BOOKING_RULES, visits: 1 }), NOW.toISOString())
      .run();
    expect((await book({ window: "afternoon" })).status).toBe(201);
    await env.DB.prepare("INSERT INTO visit_blackouts (date, reason) VALUES ('2026-09-24', 'Dussehra')").run();

    const days = await daysOf("pincode=122018&plan=consultation");

    expect(windowsOn(days, "2026-09-23")).toEqual(NONE_OPEN);
    expect(windowsOn(days, "2026-09-24")).toEqual(NONE_OPEN);
    const second = await book({ mobile: "9810000003", window: "afternoon" });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: "taken" } });
  });

  it("offers one visit the morning and the afternoon only, where its three hours fit", async () => {
    // Ops book a one visit for three hours. The technician's noon consultation leaves the morning too short for it, and
    // the afternoon after it.
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('one_visit_minutes', '180', 'ops@localhost', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    expect((await book({ window: "afternoon" })).status).toBe(201);

    const days = await daysOf("pincode=122018&plan=one_visit");

    expect(days[0]).toMatchObject({
      date: "2026-09-22",
      windows: { morning: true, afternoon: true, evening: false },
      hours: HOURS,
    });
    expect(windowsOn(days, "2026-09-23")).toEqual({ morning: false, afternoon: true, evening: false });
    const proved = await provedNumberCode("+919810000003");
    const refused = await book({ mobile: "9810000003", one_visit: true, window: "morning", number_code_id: proved });
    expect(refused.status).toBe(409);
  });

  it("closes every window while nobody works, and one visit while ops offer no hair system", async () => {
    await env.DB.prepare("UPDATE technicians SET active = 0").run();
    for (const day of await daysOf("pincode=122018&plan=consultation")) expect(day.windows).toEqual(NONE_OPEN);

    await env.DB.batch([
      env.DB.prepare("UPDATE technicians SET active = 1"),
      env.DB.prepare("UPDATE services SET retired_date = '2026-09-01' WHERE kind = 'first_fit'"),
    ]);
    for (const day of await daysOf("pincode=122018&plan=one_visit")) expect(day.windows).toEqual(NONE_OPEN);
  });

  it("opens every window the plan starts in while self-serve booking is off: the request waits for ops", async () => {
    // A hair system ops offer, which the fortnight's one visits are held as once the generic first fit is retired.
    await aPackage({ code: "essential", name: "Mane Man Essential", firstFit: 3_200_000 });
    await env.DB.prepare("UPDATE technicians SET active = 0").run();
    const off = { selfServeBooking: false, selfServeConsultations: false };

    const [today, ...later] = await daysOf("pincode=122018&plan=consultation", off);
    // Today from the lead time on: the morning is over.
    expect(today?.windows).toEqual({ morning: false, afternoon: true, evening: true });
    for (const day of later) expect(day.windows).toEqual(ALL_OPEN);
    for (const day of await daysOf("pincode=122018&plan=one_visit", off)) {
      expect(day.windows).toEqual({ morning: true, afternoon: true, evening: false });
    }
  });

  it("opens every window on a day the price book charges for a consultation, which ops are asked for", async () => {
    await env.DB.batch([
      env.DB.prepare("UPDATE technicians SET active = 0"),
      env.DB.prepare(
        "INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from) VALUES ('consultation', 'standard', 50000, 0, '2026-09-23')",
      ),
    ]);

    const days = await daysOf("pincode=122018&plan=consultation");

    expect(windowsOn(days, "2026-09-22")).toEqual(NONE_OPEN);
    expect(windowsOn(days, "2026-09-23")).toEqual(ALL_OPEN);
  });

  it("refuses a pincode we do not serve, or do not know, and a plan or pincode not shaped as one", async () => {
    await pincode("400050", "Bandra", "Mumbai", false);
    for (const pin of ["400050", "110001"]) {
      const answer = await open(`pincode=${pin}&plan=consultation`);
      expect(answer.status).toBe(422);
      expect(await answer.json()).toMatchObject({ error: { code: "not_bookable" } });
    }
    for (const query of ["pincode=122018&plan=fit", "pincode=12201&plan=consultation", "pincode=122018"]) {
      expect((await open(query)).status).toBe(400);
    }
  });
});
