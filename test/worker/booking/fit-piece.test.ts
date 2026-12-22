// Where a fit's piece is for each technician who may take it (src/domain/booking/occupancy.ts): every one trained to
// fit in the visit's city, with whether their kit, or their city's stockroom, holds a piece of the client's exact spec,
// or neither, which the choice of who goes counts (src/policy/allotment.ts) and the evening's kit check tells ops of.
// And ops are told at the booking of a fit with no piece of its client's spec in reach, too soon for any supplier to
// deliver one (src/domain/inventory/stock-gap.ts).
// NOW is Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { fittingOf, techniciansFor } from "../../../src/domain/booking/occupancy.ts";
import { startOffers } from "../../../src/domain/booking/start-offers.ts";
import { tellOfStockGap } from "../../../src/domain/inventory/stock-gap.ts";
import { NOW, markDatabase } from "../helpers.ts";
import { IMRAN, SAMEER, working, type Working } from "../job-fixtures.ts";
import { pincode } from "../site/consultations-fixtures.ts";

const CLIENT = "88888888-8888-4888-8888-888888888882";

let job: Working;
let code: string;

/** Each technician offered, by ID, with where the piece is for them. */
async function offered(fitting: { product: string | null } | null): Promise<Record<string, string | null>> {
  const { technicians, pieces } = await techniciansFor(
    env.DB,
    null,
    { pincode: "122018", personId: CLIENT, on: "2026-09-21" },
    fitting,
  );
  return Object.fromEntries(technicians.map((each) => [each.id, pieces.get(each.id) ?? null]));
}

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await pincode("122018", "Sector 65", "Gurgaon", true);
  const at = NOW.toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE technicians SET city = 'Gurgaon', fits_trained = 1"),
    env.DB.prepare(
      `INSERT INTO stock_places (id, kind, name, parent_id, zone, city, created_by, created_at)
       VALUES ('gurgaon-room', 'stockroom', 'Gurgaon stockroom', 'central', NULL, 'Gurgaon', 'test', ?1)`,
    ).bind(at),
    env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
    ).bind(at),
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810088882', 'A client')",
    ).bind(CLIENT, at),
    env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
         grey_percent, density_percent)
       VALUES ('hp-fit', ?1, 'ops@localhost', ?2, 'essential', 8, 10, '1B', 20, 100)`,
    ).bind(CLIENT, at),
  ]);
  const added = await job.opsPost("/api/hair-systems", {
    product: "essential",
    base_width_in: 8,
    base_length_in: 10,
    colour: "1B",
    grey_percent: 20,
    density_percent: 100,
    unit_cost: 1_200_000,
  });
  code = (await added.json<{ code: string }>()).code;
});

describe("a fit's technicians", () => {
  it("are every trained fitter in the city, none with a piece where none can reach one", async () => {
    expect(await offered({ product: "essential" })).toEqual({ [IMRAN]: "none", [SAMEER]: "none" });
  });

  it("show whose kit holds a piece of the client's exact spec", async () => {
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: SAMEER, counted: 1 });
    expect(await offered({ product: "essential" })).toEqual({ [IMRAN]: "none", [SAMEER]: "kit" });
    // A replacement fits the profile's own product; a first fit paid for another is matched to that, which none holds.
    expect(await offered({ product: null })).toEqual({ [IMRAN]: "none", [SAMEER]: "kit" });
    // No piece is made to that spec as Natural, so it is made to order: nobody can hold one, and none counts.
    expect(await offered({ product: "natural" })).toEqual({ [IMRAN]: null, [SAMEER]: null });
    // A replacement is matched to the package it is booked as, which may differ from the one worn; with none, the worn.
    expect(await offered(fittingOf("replacement", "natural"))).toEqual({ [IMRAN]: null, [SAMEER]: null });
    expect(await offered(fittingOf("replacement", null))).toEqual({ [IMRAN]: "none", [SAMEER]: "kit" });
  });

  it("show the city's stockroom where it holds one", async () => {
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: "gurgaon-room", counted: 1 });
    expect(await offered({ product: "essential" })).toEqual({ [IMRAN]: "stockroom", [SAMEER]: "stockroom" });
  });

  it("show a kit before the stockroom, for the one who would not need to fetch it", async () => {
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: "gurgaon-room", counted: 1 });
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: SAMEER, counted: 1 });
    expect(await offered({ product: "essential" })).toEqual({ [IMRAN]: "stockroom", [SAMEER]: "kit" });
  });

  it("send the fit to the one whose kit holds the piece first, at every start both can take", async () => {
    // Imran's week holds a visit more than Sameer's, which counts against him; the piece in his kit outweighs it.
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: IMRAN, counted: 1 });
    const [day] = await startOffers({
      db: env.DB,
      placing: { personId: CLIENT, pincode: "122018" },
      visit: { type: "first_fit", minutes: 120, fitting: { product: "essential" } },
      from: "2026-09-23",
      days: 1,
      now: NOW,
    });
    const shared = (day?.starts ?? []).filter((start) => start.takers.length > 1);
    expect(shared.length).toBeGreaterThan(0);
    for (const start of shared) expect(start.takers[0]?.technician.id).toBe(IMRAN);
  });

  it("carry no piece for a visit that fits nothing", async () => {
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: SAMEER, counted: 1 });
    expect(await offered(null)).toEqual({ [IMRAN]: null, [SAMEER]: null });
  });
});

describe("a fit booked", () => {
  const told: string[] = [];
  const alertOnce = (alert: { message: string }) => {
    told.push(alert.message);
    return Promise.resolve();
  };
  const fit = (date: string) => ({
    appointmentId: "fit-1",
    personId: CLIENT,
    type: "first_fit",
    tier: "essential",
    date,
    technicianId: IMRAN,
  });
  const supplied = async (leadDays: number, price: number | null = 1_200_000) => {
    const added = await job.opsPost("/api/suppliers", {
      name: "Kesh Supplies",
      gstin: null,
      country: "IN",
      currency: "INR",
      contact_name: null,
      contact_phone: null,
      contact_email: null,
      payment_terms_days: 30,
      warranty_days: 90,
    });
    const id = (await added.json<{ suppliers: { id: string }[] }>()).suppliers[0]?.id ?? "";
    await job.opsPost(`/api/suppliers/${id}/items`, {
      consumable_code: code,
      their_code: null,
      unit_price: price,
      pack_size: 1,
      minimum_order: 1,
      lead_time_days: leadDays,
    });
  };

  beforeEach(() => {
    told.length = 0;
  });

  it("tells ops when no piece of the client's spec is in reach and no supplier delivers in time", async () => {
    await supplied(14);
    await tellOfStockGap(env.DB, fit("2026-09-24"), { alertOnce, now: NOW });
    expect(told).toEqual([
      "Move or order Mane Man Essential · 10 × 8 in · #1B · 20% grey · 100% density for the fit on 2026-09-24: none is in Gurgaon or " +
        "on its way; the quickest supplier takes 14 days.",
    ]);
  });

  it("says so where no supplier sells it, and says nothing of a client with no profile to match", async () => {
    await tellOfStockGap(env.DB, fit("2026-10-30"), { alertOnce, now: NOW });
    expect(told).toEqual([expect.stringContaining("none is in Gurgaon or on its way; no supplier sells it.")]);
    const noProfile = {
      ...fit("2026-10-30"),
      appointmentId: "fit-2",
      personId: "88888888-8888-4888-8888-888888888889",
    };
    await tellOfStockGap(env.DB, noProfile, { alertOnce, now: NOW });
    expect(told).toHaveLength(1);
  });

  it("reads a replacement as the package booked, which the client may change from the one they wear", async () => {
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'natural', 'Mane Man Natural', 120, 2, 'test', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    await job.opsPost("/api/hair-systems", {
      product: "natural",
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 20,
      density_percent: 100,
      unit_cost: 1_400_000,
    });
    // The Essential they wear is in the stockroom; the Natural they booked is nowhere.
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: "gurgaon-room", counted: 1 });
    await tellOfStockGap(
      env.DB,
      { ...fit("2026-09-24"), type: "replacement", tier: "natural" },
      { alertOnce, now: NOW },
    );
    expect(told).toEqual([expect.stringContaining("Move or order Mane Man Natural")]);
  });

  it("reads a supplier that lists the piece with no price yet as selling none: no order can name it", async () => {
    await supplied(3, null);
    await tellOfStockGap(env.DB, fit("2026-10-30"), { alertOnce, now: NOW });
    expect(told).toEqual([expect.stringContaining("none is in Gurgaon or on its way; no supplier sells it.")]);
  });

  it("says no lead time is set where one sells it at a price but gives none: an order can name it", async () => {
    await supplied(3);
    await env.DB.prepare("UPDATE supplier_items SET lead_time_days = NULL").run();
    await tellOfStockGap(env.DB, fit("2026-10-30"), { alertOnce, now: NOW });
    expect(told).toEqual([expect.stringContaining("none is in Gurgaon or on its way; no lead time set.")]);
  });

  it("says nothing where a supplier delivers before the visit, or a piece is in the city's stockroom", async () => {
    await supplied(3);
    await tellOfStockGap(env.DB, fit("2026-10-05"), { alertOnce, now: NOW });
    await job.opsPost("/api/stock/counts", { consumable_code: code, place_id: "gurgaon-room", counted: 1 });
    await tellOfStockGap(env.DB, fit("2026-09-22"), { alertOnce, now: NOW });
    expect(told).toEqual([]);
  });
});

describe("staging's test records", () => {
  it("book a test client only with a test technician, and a real client never with one", async () => {
    const everyone = await env.DB.prepare("SELECT id FROM technicians ORDER BY id").all<{ id: string }>();
    await env.DB.prepare("UPDATE technicians SET test_record = 1 WHERE id = ?1").bind(IMRAN).run();
    expect(Object.keys(await offered(null))).toEqual(
      everyone.results.map((row) => row.id).filter((id) => id !== IMRAN),
    );

    await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(CLIENT).run();
    expect(Object.keys(await offered(null))).toEqual([IMRAN]);
  });
});
