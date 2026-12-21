// Booking in the app: availability and holds (docs/decisions/0045-self-serve-booking.md),
// over the window-to-slot map (0035) and the clash check (0034). NOW is Monday
// 21 September 2026, 12 noon in India, so the first bookable day is Tuesday the
// 22nd. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, SANDEEP, SANA, technician, client, visit, wornPiece } from "./client-booking-fixtures.ts";
import { aPackage } from "../fixtures/index.ts";
import { startOffers } from "../../../src/domain/booking/start-offers.ts";
import { serviceToOffer } from "../../../src/domain/booking/services.ts";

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
});

/**
 * A service of the client's choosing (docs/decisions/0085-services-ops-can-edit.md, 0211-packages.md): every service
 * but the consultation is a package's, priced, timed and retired from a day in the console, and a booking names the
 * one it is for, or is for the client's package's.
 */
describe("choosing a service", () => {
  /** A service of a package's retired from a day, as ops retire one. */
  const retire = (kind: string, tier: string, from: string) =>
    env.DB.prepare("UPDATE services SET retired_date = ?3 WHERE kind = ?1 AND tier = ?2").bind(kind, tier, from).run();

  interface Days {
    service: { tier: string; name: string; minutes: number };
    price: { amount_ex_gst: number };
    days: { date: string; windows: { window: string; open: boolean }[] }[];
  }
  const availabilityOf = async (who: { cookie: string }, query: string) =>
    (await request(app, `/api/availability?${query}`, { headers: { Cookie: who.cookie } })).json<Days>();

  it("lists on Home the service visit of the client's package, else the standard one, and every replacement on sale", async () => {
    const rohit = await client();
    // Their hair system falls due this month, so its replacement may be booked from tomorrow.
    await wornPiece(rohit.id, "2026-09-30");
    await aPackage({ code: "premium", name: "Premium", firstFit: 4_000_000 });

    const me = await (
      await request(app, "/api/me", { headers: { Cookie: rohit.cookie } })
    ).json<{
      booking: { types: string[]; services: { type: string; tier: string; name: string; minutes: number }[] };
    }>();

    // A fitted client books service visits and replacements, not the first fit, which is not theirs to book. They are
    // on no package, so they are offered the standard service visit; a replacement is every one on sale, which they
    // choose among as they book it (ADR 0253). The standard package sells no hair system, so no replacement (0348).
    expect(me.booking.types).toEqual(["service", "replacement"]);
    // A replacement is shown as its hair system and its package's service visit; a service visit has no parts (0361).
    expect(me.booking.services).toEqual([
      expect.objectContaining({ type: "service", tier: "standard", name: "Service visit", minutes: 90, parts: null }),
      expect.objectContaining({
        type: "replacement",
        tier: "premium",
        minutes: 135,
        parts: {
          hair_system: { amount_ex_gst: 3_800_000, amount: 3_800_000, gst_percent: 0 },
          service_visit: { amount_ex_gst: 200_000, amount: 200_000, gst_percent: 0 },
        },
      }),
    ]);
  });

  // Every replacement on sale is offered; one booked naming none is their package's, the hair system made to them and
  // its service visit, once ops sell the package their consultation recommended (ADR 0348).
  it("offers every replacement on sale, and holds the client's package's where the booking names none", async () => {
    const rohit = await client();
    await wornPiece(rohit.id, "2026-09-30");
    // Made to the packages' own hair system's spec, so it is in stock in their size.
    await env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
         grey_percent, density_percent)
       VALUES ('hp-premium', ?1, 'ops@localhost', ?2, 'premium', 8, 10, '1B', 0, 100)`,
    )
      .bind(rohit.id, NOW.toISOString())
      .run();
    const homeReplacements = async () =>
      (
        await (
          await request(app, "/api/me", { headers: { Cookie: rohit.cookie } })
        ).json<{
          booking: { services: { type: string; tier: string }[] };
        }>()
      ).booking.services.filter((each) => each.type === "replacement");
    expect(await homeReplacements()).toEqual([]);

    await aPackage({ code: "premium", name: "Premium", firstFit: 4_000_000 });
    expect(await homeReplacements()).toEqual([expect.objectContaining({ tier: "premium" })]);
    const held = await hold(rohit, { type: "replacement", date: "2026-09-22", window: "morning" });
    expect(await held.json()).toMatchObject({ service: { tier: "premium" }, price: { amount_ex_gst: 4_000_000 } });
  });

  // A package no longer sold stays its own clients' to choose at their replacement (ADR 0348).
  it("offers a package no longer sold only to the clients on it, at their replacement", async () => {
    const rohit = await client();
    await wornPiece(rohit.id, "2026-09-30");
    await aPackage({ code: "essential", name: "Essential", firstFit: 3_000_000 });
    await aPackage({ code: "classic", name: "Classic", firstFit: 3_500_000, sort: 2 });
    await env.DB.prepare(
      "UPDATE services SET retired_date = '2026-09-22' WHERE kind = 'first_fit' AND tier = 'classic'",
    ).run();
    const replacements = async () =>
      (
        await (
          await request(app, "/api/me", { headers: { Cookie: rohit.cookie } })
        ).json<{
          booking: { services: { type: string; tier: string }[] };
        }>()
      ).booking.services
        .filter((each) => each.type === "replacement")
        .map((each) => each.tier);
    const asClassic = { type: "replacement", tier: "classic", date: "2026-09-22", window: "morning" };

    expect(await replacements()).toEqual(["essential"]);
    const refused = await hold(rohit, asClassic);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: { code: "not_bookable" } });

    await env.DB.prepare("UPDATE people SET package = 'classic' WHERE id = ?1").bind(rohit.id).run();
    expect(await replacements()).toEqual(["essential", "classic"]);
    expect((await hold(rohit, asClassic)).status).toBe(201);
  });

  it("suggests on Home a replacement the client may choose, their own package's first", async () => {
    const rohit = await client();
    await wornPiece(rohit.id, "2026-10-20");
    // Classic comes first in ops' order, but is no longer sold.
    await aPackage({ code: "classic", name: "Classic", firstFit: 3_500_000, sort: 0 });
    await aPackage({ code: "essential", name: "Essential", firstFit: 3_000_000, sort: 1 });
    await env.DB.prepare(
      "UPDATE services SET retired_date = '2026-09-01' WHERE kind = 'first_fit' AND tier = 'classic'",
    ).run();
    // As Home's replacement prompt and the next visit ask it, for the month it falls due.
    const suggested = () => serviceToOffer(env.DB, rohit.id, { kind: "replacement", on: "2026-10-01" });

    expect(await suggested()).toBe("essential");
    await env.DB.prepare("UPDATE people SET package = 'classic' WHERE id = ?1").bind(rohit.id).run();
    expect(await suggested()).toBe("classic");
  });

  it("leaves a first fit in a size no stock code is made to for ops to order and book", async () => {
    const lead = await client(true);
    await aPackage({ code: "premium", name: "Premium first fit", firstFit: 4_000_000 });
    // Their profile is complete, its base an inch wider than any hair system ranged.
    await env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
         grey_percent, density_percent)
       VALUES ('hp-wide', ?1, 'ops@localhost', ?2, 'premium', 9, 10, '1B', 0, 100)`,
    )
      .bind(lead.id, NOW.toISOString())
      .run();

    const days = await request(app, "/api/availability?type=first_fit&tier=premium", {
      headers: { Cookie: lead.cookie },
    });
    expect(days.status).toBe(422);
    expect(await days.json()).toMatchObject({ error: { code: "made_to_order" } });
    const held = await hold(lead, { type: "first_fit", tier: "premium", date: "2026-09-22", window: "morning" });
    expect(held.status).toBe(422);
    expect(await held.json()).toMatchObject({ error: { code: "made_to_order" } });
  });

  it("offers a longer service only where its half-slots fit, and holds it for its own length and price", async () => {
    const lead = await client(true);
    // Seven half-slots: from the morning's first two only (src/policy/visit-length.ts).
    await aPackage({ code: "premium", name: "Premium first fit", firstFit: 4_000_000, firstFitMinutes: 300 });

    const offered = await availabilityOf(lead, "type=first_fit&tier=premium");
    expect(offered.service).toEqual({ tier: "premium", name: "Premium first fit", minutes: 300 });
    expect(offered.price.amount_ex_gst).toBe(4_000_000);
    // A window it cannot start in is left out, rather than offered as full.
    expect(offered.days[0]?.windows.map(({ window, open }) => ({ window, open }))).toEqual([
      { window: "morning", open: true },
    ]);

    const held = await hold(lead, { type: "first_fit", tier: "premium", date: "2026-09-22", window: "morning" });
    expect(held.status).toBe(201);
    expect(await held.json()).toMatchObject({
      service: { tier: "premium", name: "Premium first fit", minutes: 300 },
      price: { amount_ex_gst: 4_000_000 },
      // The late fee is its kind's, one figure a kind.
      late_fee: { amount_ex_gst: 400_000 },
      starts_at: "2026-09-22T03:30:00.000Z",
      ends_at: "2026-09-22T08:30:00.000Z",
    });
    const kept = await env.DB.prepare("SELECT tier, minutes, amount_ex_gst FROM slot_holds").first();
    expect(kept).toEqual({ tier: "premium", minutes: 300, amount_ex_gst: 4_000_000 });
    // Each quarter hour of its five hours and ten minutes' wrap-up, 9 am to 2:10 pm, and the lock on Imran's day.
    const claims = await env.DB.prepare("SELECT claim FROM slot_claims ORDER BY claim").all<{ claim: string }>();
    const quarters = Array.from({ length: 21 }, (_, index) => {
      const minute = 9 * 60 + index * 15;
      return `at:${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    });
    expect(claims.results.map((claim) => claim.claim)).toEqual([...quarters, "rev:1"]);
  });

  it("keeps a visit of a longer service from being overlapped, as long as its service is", async () => {
    // Sandeep is switched off, so only Imran's time is offered.
    const rohit = await client();
    await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(SANDEEP).run();
    await aPackage({ code: "premium", name: "Premium first fit", firstFit: 4_000_000, firstFitMinutes: 300 });
    // Imran fits a premium first fit from 9 am on Wednesday: seven half-slots, into the evening's first.
    const booked = await visit(null, "first_fit", "scheduled", "2026-09-23T03:30:00.000Z", IMRAN);
    await env.DB.prepare("UPDATE appointments SET tier = 'premium' WHERE id = ?1").bind(booked).run();

    // A service visit fits after its five hours, its wrap-up, a drive and the break: from 3 pm.
    const firstStart = async () => {
      const [day] = await startOffers({
        db: env.DB,
        placing: { personId: rohit.id },
        visit: { type: "service", minutes: 90 },
        from: "2026-09-23",
        days: 1,
        now: NOW,
      });
      return day?.starts[0]?.time;
    };
    expect(await firstStart()).toBe("15:00");

    // The same visit as the standard first fit, three hours, leaves Imran room from 12:30.
    await env.DB.prepare("UPDATE appointments SET tier = NULL WHERE id = ?1").bind(booked).run();
    expect(await firstStart()).toBe("12:30");
  });

  it("books the kind's standard service where the booking names none, as an app from before services does", async () => {
    const held = await (
      await hold(await client(), { type: "service", date: "2026-09-22", window: "afternoon" })
    ).json();
    expect(held).toMatchObject({ service: { tier: "standard", name: "Service visit", minutes: 90 } });
  });

  it("offers no service its kind does not hold, nor one from the day it is retired", async () => {
    const rohit = await client();
    const gold = await hold(rohit, { type: "service", tier: "gold", date: "2026-09-22", window: "afternoon" });
    expect(gold.status).toBe(422);
    await aPackage({ code: "premium", name: "Premium", firstFit: 4_000_000, serviceVisit: 250_000 });
    await retire("service", "premium", "2026-09-24");

    const offered = await availabilityOf(rohit, "type=service&tier=premium");
    // Today shut, as Booking for today has a service; then two days before the retiring.
    expect(offered.days.map((day) => day.windows.some((window) => window.open))).toEqual([
      false,
      true,
      true,
      ...Array.from({ length: 11 }, () => false),
    ]);
    const onTheDay = { type: "service", tier: "premium", date: "2026-09-24", window: "afternoon" };
    expect((await hold(rohit, onTheDay)).status).toBe(422);
    expect((await hold(rohit, { ...onTheDay, date: "2026-09-23" })).status).toBe(201);
  });

  it("offers a kind's service to nobody who may not book the kind", async () => {
    const lead = await client(true);
    await aPackage({ code: "premium", name: "Premium", firstFit: 4_000_000, serviceVisit: 250_000 });
    const answer = await request(app, "/api/availability?type=service&tier=premium", {
      headers: { Cookie: lead.cookie },
    });
    expect(answer.status).toBe(422);
  });

  // Only the hair systems ops offer, and no generic first fit in their place.
  describe("a first fit, sold only as a package ops offer", () => {
    /** Ops retire the first fit the migrations began with, as they retire any service in the console. */
    const retireTheFirstFit = () =>
      env.DB.prepare(
        "UPDATE services SET retired_date = '2026-09-01' WHERE kind = 'first_fit' AND tier = 'standard'",
      ).run();
    const codeOf = async (answer: Response) => (await answer.json<{ error: { code: string } }>()).error.code;

    it("lists on Home only the hair systems ops offer, by their names and prices", async () => {
      const lead = await client(true);
      await retireTheFirstFit();
      await aPackage({ code: "essential", name: "Mane Man Essential", firstFit: 3_200_000 });

      const me = await (
        await request(app, "/api/me", { headers: { Cookie: lead.cookie } })
      ).json<{
        booking: { services: { type: string; tier: string; name: string }[]; next: { tier: string | null } | null };
      }>();
      expect(me.booking.services).toEqual([
        expect.objectContaining({ type: "first_fit", tier: "essential", name: "Mane Man Essential" }),
      ]);
      expect(me.booking.next).toMatchObject({ tier: "essential" });
    });

    it("gives each hair system on Home the line ops wrote for it, and none where they wrote none", async () => {
      const lead = await client(true);
      await retireTheFirstFit();
      await aPackage({ code: "essential", name: "Mane Man Essential", firstFit: 3_200_000 });
      await aPackage({ code: "active", name: "Mane Man Active", firstFit: 3_600_000 });
      await env.DB.prepare(
        "UPDATE services SET description = 'Built for everyday wear.' WHERE kind = 'first_fit' AND tier = 'essential'",
      ).run();

      const me = await (
        await request(app, "/api/me", { headers: { Cookie: lead.cookie } })
      ).json<{ booking: { services: { tier: string; description: string | null }[] } }>();
      expect(me.booking.services.map(({ tier, description }) => ({ tier, description }))).toEqual([
        { tier: "active", description: null },
        { tier: "essential", description: "Built for everyday wear." },
      ]);
    });

    it("books the hair system named, and refuses a first fit that names none", async () => {
      const lead = await client(true);
      await retireTheFirstFit();
      await aPackage({ code: "essential", name: "Mane Man Essential", firstFit: 3_200_000 });

      const unnamed = await hold(lead, { type: "first_fit", date: "2026-09-24", window: "morning" });
      expect(unnamed.status).toBe(422);
      expect(await codeOf(unnamed)).toBe("not_bookable");

      const named = await hold(lead, { type: "first_fit", tier: "essential", date: "2026-09-24", window: "morning" });
      expect(named.status).toBe(201);
      expect(await named.json()).toMatchObject({
        service: { tier: "essential", name: "Mane Man Essential" },
        price: { amount_ex_gst: 3_200_000 },
      });
    });

    it("refuses a first fit as no_product while ops offer no hair system, and lists none", async () => {
      const lead = await client(true);
      await retireTheFirstFit();

      const days = await request(app, "/api/availability?type=first_fit", { headers: { Cookie: lead.cookie } });
      expect(days.status).toBe(422);
      expect(await codeOf(days)).toBe("no_product");
      const held = await hold(lead, { type: "first_fit", tier: "standard", date: "2026-09-24", window: "morning" });
      expect(held.status).toBe(422);
      expect(await codeOf(held)).toBe("no_product");

      const me = await (
        await request(app, "/api/me", { headers: { Cookie: lead.cookie } })
      ).json<{
        booking: { types: string[]; services: unknown[]; next: unknown };
      }>();
      expect(me.booking.types).toEqual(["first_fit", "service"]);
      expect(me.booking.services).toEqual([]);
      expect(me.booking.next).toMatchObject({ type: "first_fit", tier: null });
    });
  });
});
