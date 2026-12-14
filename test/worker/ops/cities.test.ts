// Our cities as data (src/routes/ops/cities.ts, docs/decisions/0198-cities-as-data.md): a city added and renamed in the
// console, each with its state for GST, the rules and prices a city sets apart, and the GST registration a state's
// visits are supplied from. NOW is Monday 21 September 2026, 12 noon in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { NO_GST } from "../../../src/config/gst.ts";
import { cityRules, inputsIn, reminderHourCame } from "../../../src/domain/cities/city-rules.ts";
import { supplyFor } from "../../../src/domain/cities/gst-registrations.ts";
import { workableJob } from "../../../src/domain/field/workable-job.ts";
import { priceOf } from "../../../src/domain/money/price-book.ts";
import { COMMITTED } from "../../../src/domain/platform/ops-settings.ts";
import type { App } from "../../../src/http/context.ts";
import { aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { POST, auditFor } from "./ops-settings-fixtures.ts";

let ops: App;

const send = (method: string, path: string, body?: unknown) =>
  request(ops, path, { method, headers: POST, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

const PUNE = { name: "Pune", state_code: "MH", state: "Maharashtra", zone: null, served: false, active: true };

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("a city", () => {
  it("is listed with its state, its zone and whether we serve it", async () => {
    const body = await (await request(ops, "/api/cities")).json<{ cities: { name: string; state_code: string }[] }>();
    expect(body.cities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Gurgaon", state_code: "HR", state: "Haryana", zone: "NCR", served: true }),
        expect.objectContaining({ name: "Mumbai", state_code: "MH", served: false }),
      ]),
    );
  });

  it("is listed with how many active technicians work there", async () => {
    await aTechnician({ city: "Gurgaon" });
    await aTechnician({ city: "Gurgaon" });
    await aTechnician({ city: "Gurgaon", active: 0 });
    const body = await (await request(ops, "/api/cities")).json<{ cities: { name: string; technicians: number }[] }>();
    const count = (name: string) => body.cities.find((city) => city.name === name)?.technicians;
    expect([count("Gurgaon"), count("Delhi")]).toEqual([2, 0]);
  });

  it("is added in the console, last in the order, and audited; a name held already is refused", async () => {
    const added = await send("POST", "/api/cities", PUNE);
    expect(added.status).toBe(201);
    expect(await added.json<unknown>()).toMatchObject({ city: { name: "Pune", state: "Maharashtra" } });
    expect((await auditFor("city.add")).results).toEqual([expect.objectContaining({ subject_id: "Pune" })]);

    expect((await send("POST", "/api/cities", PUNE)).status).toBe(409);
    expect((await send("POST", "/api/cities", { ...PUNE, name: "Nashik", zone: "Deccan" })).status).toBe(400);
  });

  it("is renamed with every row that names it", async () => {
    await aTechnician({ id: "t-g", city: "Gurgaon" });
    await env.DB.prepare(
      "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122018', 'Sector 65', 'Gurgaon', 1)",
    ).run();
    const { id: theirs = "" } = await aPerson({ said_city: "Gurgaon" });
    const renamed = await send("PATCH", "/api/cities/Gurgaon", {
      name: "Gurugram",
      state_code: "HR",
      state: "Haryana",
      zone: "NCR",
      served: true,
      active: true,
    });
    expect(renamed.status).toBe(200);
    const named = async (sql: string) => (await env.DB.prepare(sql).first<{ city: string }>())?.city;
    expect(await named("SELECT city FROM technicians WHERE id = 't-g'")).toBe("Gurugram");
    expect(await named("SELECT city FROM serviceable_pincodes WHERE pincode = '122018'")).toBe("Gurugram");
    // The city a client told us they are in is theirs by its new name too.
    expect(await named(`SELECT said_city AS city FROM people WHERE id = '${theirs}'`)).toBe("Gurugram");
    expect(await env.DB.prepare("SELECT 1 FROM cities WHERE name = 'Gurgaon'").first()).toBeNull();
    expect((await auditFor("city.rename")).results).toEqual([expect.objectContaining({ subject_id: "Gurugram" })]);
  });

  it("is deleted, its own rules with it, only while nothing else names it", async () => {
    await send("POST", "/api/cities", PUNE);
    await send("PATCH", "/api/cities/Pune/rules/checkin_radius_m", { value: 400 });
    await env.DB.prepare(
      "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122018', 'Sector 65', 'Gurgaon', 0)",
    ).run();
    const listed = await (await send("GET", "/api/cities")).json<{ cities: { name: string; deletable: boolean }[] }>();
    expect(listed.cities.filter((city) => ["Gurgaon", "Pune"].includes(city.name))).toEqual([
      expect.objectContaining({ name: "Gurgaon", deletable: false }),
      expect.objectContaining({ name: "Pune", deletable: true }),
    ]);

    const named = await send("DELETE", "/api/cities/Gurgaon");
    expect(named.status).toBe(409);
    expect(await named.json()).toMatchObject({ error: { code: "in_use" } });
    expect((await send("DELETE", "/api/cities/Pune")).status).toBe(204);
    expect(await env.DB.prepare("SELECT 1 FROM cities WHERE name = 'Pune'").first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM city_settings WHERE city = 'Pune'").first()).toBeNull();
    expect((await auditFor("city.delete")).results).toEqual([expect.objectContaining({ subject_id: "Pune" })]);
    expect((await send("DELETE", "/api/cities/Pune")).status).toBe(404);
  });

  it("is the only city a served pincode may name", async () => {
    await expect(
      env.DB.prepare(
        "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('411001', 'Camp', 'Pune', 0)",
      ).run(),
    ).rejects.toThrow(/not one of our cities/);
  });
});

// Only NCR came with the migrations, and the console could put a city in no other zone.
describe("a zone", () => {
  it("is added in the console, last in the order, and audited; a city may then be put in it", async () => {
    const added = await send("POST", "/api/zones", { name: "Deccan" });
    expect(added.status).toBe(201);
    expect(await added.json()).toEqual({ zones: ["NCR", "Deccan"] });
    expect((await auditFor("zone.add")).results).toEqual([expect.objectContaining({ subject_id: "Deccan" })]);
    expect((await send("POST", "/api/cities", { ...PUNE, zone: "Deccan" })).status).toBe(201);
  });

  it("refuses a name another zone goes by, however it is cased, and one that is not a name", async () => {
    const taken = await send("POST", "/api/zones", { name: "ncr" });
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ error: { code: "taken", fields: ["name"] } });
    expect((await send("POST", "/api/zones", { name: "=SUM(A1)" })).status).toBe(400);
    expect((await auditFor("zone.add")).results).toEqual([]);
  });

  // A zone could be added, never renamed or deleted.
  it("is renamed, its cities, hub and staff grants moving with it in one batch, and audited", async () => {
    await send("POST", "/api/zones", { name: "Deccan" });
    expect((await send("POST", "/api/cities", { ...PUNE, zone: "Deccan" })).status).toBe(201);
    await aTechnician({ id: "t-deccan", zone: "Deccan" });
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO stock_places (id, kind, name, parent_id, zone, created_by, created_at)
         VALUES ('hub-deccan', 'hub', 'Deccan hub', 'central', 'Deccan', 'test', ?1)`,
      ).bind(NOW.toISOString()),
    ]);

    const renamed = await send("PATCH", "/api/zones/Deccan", { name: "Western" });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({ zones: ["NCR", "Western"] });
    const named = env.DB.prepare(
      `SELECT (SELECT zone FROM cities WHERE name = 'Pune') AS city,
              (SELECT zone FROM stock_places WHERE id = 'hub-deccan') AS hub,
              (SELECT zone FROM technicians WHERE id = 't-deccan') AS technician`,
    );
    const western = { city: "Western", hub: "Western", technician: "Western" };
    expect(await named.first()).toEqual(western);
    expect((await auditFor("zone.rename")).results).toEqual([expect.objectContaining({ subject_id: "Western" })]);

    // Another zone's name, exactly or however cased, merges nothing into it.
    for (const name of ["NCR", "ncr"]) {
      const taken = await send("PATCH", "/api/zones/Western", { name });
      expect(taken.status).toBe(409);
      expect(await taken.json()).toMatchObject({ error: { code: "taken", fields: ["name"] } });
    }
    expect(await named.first()).toEqual(western);
    expect((await auditFor("zone.rename")).results).toHaveLength(1);
    expect((await send("PATCH", "/api/zones/Nowhere", { name: "Eastern" })).status).toBe(404);
  });

  // A role held at a city or a zone (docs/decisions/0335-roles.md) follows it, and keeps it.
  it("moves a role held at a city or a zone with it when it is renamed, and keeps a zone a role names", async () => {
    await send("POST", "/api/zones", { name: "Deccan" });
    const at = NOW.toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO staff (email, active, added_by, added_at) VALUES ('lead@maneman.test', 1, 'test', ?1)",
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
         VALUES ('lead@maneman.test', 'city_manager', 'city', 'Gurgaon', 'test', ?1),
                ('lead@maneman.test', 'zone_manager', 'zone', 'Deccan', 'test', ?1)`,
      ).bind(at),
    ]);
    const city = { name: "Gurugram", state_code: "HR", state: "Haryana", zone: "NCR", served: true, active: true };
    expect((await send("PATCH", "/api/cities/Gurgaon", city)).status).toBe(200);
    expect((await send("PATCH", "/api/zones/Deccan", { name: "Western" })).status).toBe(200);
    const places = await env.DB.prepare("SELECT geography, place FROM staff_roles ORDER BY geography").all();
    expect(places.results).toEqual([
      { geography: "city", place: "Gurugram" },
      { geography: "zone", place: "Western" },
    ]);
    expect((await send("DELETE", "/api/zones/Western")).status).toBe(409);
  });

  it("is deleted only while nothing names it, as the list says", async () => {
    await send("POST", "/api/zones", { name: "Deccan" });
    const listed = await (await send("GET", "/api/cities")).json<{ deletable_zones: string[] }>();
    expect(listed.deletable_zones).toEqual(["Deccan"]);
    const named = await send("DELETE", "/api/zones/NCR");
    expect(named.status).toBe(409);
    expect(await named.json()).toMatchObject({ error: { code: "in_use" } });
    expect((await send("DELETE", "/api/zones/Deccan")).status).toBe(204);
    expect(await env.DB.prepare("SELECT name FROM zones").all()).toMatchObject({ results: [{ name: "NCR" }] });
    expect((await auditFor("zone.delete")).results).toEqual([expect.objectContaining({ subject_id: "Deccan" })]);
    expect((await send("DELETE", "/api/zones/Deccan")).status).toBe(404);
  });
});

describe("a city's own rules", () => {
  it("are set within the national rule's bounds, read in the city's inputs, and given back to the national rule", async () => {
    const set = await send("PATCH", "/api/cities/Mumbai/rules/checkin_radius_m", { value: 400 });
    expect(set.status).toBe(200);
    expect((await send("PATCH", "/api/cities/Mumbai/rules/checkin_radius_m", { value: 5 })).status).toBe(400);
    expect((await send("PATCH", "/api/cities/Mumbai/rules/no_show_wait_min", { value: 20 })).status).toBe(400);

    const rules = await cityRules(env.DB);
    expect(inputsIn(COMMITTED, rules.get("Mumbai") ?? {}).checkinRadiusM).toBe(400);
    expect(inputsIn(COMMITTED, rules.get("Delhi") ?? {}).checkinRadiusM).toBe(COMMITTED.checkinRadiusM);

    expect((await send("DELETE", "/api/cities/Mumbai/rules/checkin_radius_m")).status).toBe(204);
    expect((await cityRules(env.DB)).get("Mumbai")).toBeUndefined();
  });

  it("come with a job in the city, read in the same look as the job", async () => {
    await send("PATCH", "/api/cities/Mumbai/rules/checkin_radius_m", { value: 400 });
    await aTechnician({ id: "t-m", city: "Mumbai" });
    await aVisit({ id: "v-m", technician_id: "t-m", service_city: "Mumbai" });
    await aVisit({ id: "v-d", technician_id: "t-m", service_city: "Delhi" });
    expect((await workableJob(env.DB, "v-m"))?.cityRules).toEqual({ checkin_radius_m: 400 });
    expect((await workableJob(env.DB, "v-d"))?.cityRules).toEqual({});
  });

  it("hold a city's reminders until its own hour, and the others until the national one", () => {
    const tenAm = new Date("2026-09-21T04:30:00.000Z");
    const hours = { national: 9, cities: new Map([["Mumbai", 11]]) };
    expect(reminderHourCame("a.service_city", 1, hours, tenAm)?.values).toEqual(["[]", 1, '["Mumbai"]']);
    expect(reminderHourCame("a.service_city", 1, { national: 11, cities: new Map() }, tenAm)).toBeNull();
  });
});

describe("a city's own prices", () => {
  it("come before the book's there from their day, as the client pays them, and one still to come is taken back", async () => {
    const book = await priceOf(env.DB, "service", { on: "2026-09-30", tier: "standard" });
    expect(book).not.toBeNull();
    const set = await send("POST", "/api/cities/Mumbai/prices", {
      item: "service",
      tier: "standard",
      amount: 472_000,
      gst_percent: 18,
      valid_from: "2026-09-25",
    });
    expect(set.status).toBe(201);

    expect(await priceOf(env.DB, "service", { on: "2026-09-30", tier: "standard", city: "Mumbai" })).toEqual({
      amount_ex_gst: 400_000,
      amount: 472_000,
      gst_percent: 18,
    });
    expect(await priceOf(env.DB, "service", { on: "2026-09-24", tier: "standard", city: "Mumbai" })).toEqual(book);
    expect(await priceOf(env.DB, "service", { on: "2026-09-30", tier: "standard", city: "Delhi" })).toEqual(book);

    expect((await send("DELETE", "/api/cities/Mumbai/prices/service/standard/2026-09-25")).status).toBe(204);
    expect(await priceOf(env.DB, "service", { on: "2026-09-30", tier: "standard", city: "Mumbai" })).toEqual(book);
  });

  it("are refused before tomorrow, as the book's are", async () => {
    const today = await send("POST", "/api/cities/Mumbai/prices", {
      item: "service",
      tier: "standard",
      amount: 472_000,
      gst_percent: 18,
      valid_from: "2026-09-21",
    });
    expect(today.status).toBe(400);
  });

  // The book had none before today, but the city did: a client there may have been quoted it today.
  it("are refused from today where the city had its own price before, though the book has none", async () => {
    await send("POST", "/api/services", { kind: "consultation", name: "Premium" });
    await env.DB.prepare(
      `INSERT INTO city_prices (item, tier, city, amount_ex_gst, gst_percent, amount_paise, valid_from)
       VALUES ('consultation', 'premium', 'Mumbai', 400000, 18, 472000, '2026-09-01')`,
    ).run();
    const today = await send("POST", "/api/cities/Mumbai/prices", {
      item: "consultation",
      tier: "premium",
      amount: 500_000,
      gst_percent: 18,
      valid_from: "2026-09-21",
    });
    expect(today.status).toBe(400);
    expect(await today.json()).toMatchObject({ error: { fields: ["valid_from"] } });
  });

  it("price a visit in the city where it is", async () => {
    await send("POST", "/api/cities/Mumbai/prices", {
      item: "service",
      tier: "standard",
      amount: 472_000,
      gst_percent: 18,
      valid_from: "2026-09-22",
    });
    await aVisit({ id: "v-mumbai", service_city: "Mumbai" });
    const price = await priceOf(env.DB, "service", { on: "2026-09-22", tier: "standard", city: "Mumbai" });
    expect(price?.amount_ex_gst).toBe(400_000);
  });
});

describe("a state's GST registration", () => {
  const HEAD = { gstin: "06AAACM1234A1Z5", stateCode: "HR", sac: "999721" };

  it("supplies the visits in its state from its Books branch, within the state; any other's from the one in force", async () => {
    const set = await send("POST", "/api/gst-registrations", {
      state_code: "MH",
      gstin: "27AAACM1234A1Z1",
      books_branch_id: "branch-mh",
    });
    expect(set.status).toBe(201);
    const supply = await supplyFor(env.DB, HEAD);
    expect(supply("Mumbai")).toEqual({ placeOfSupply: "MH", branchId: "branch-mh", intraState: true });
    // Supplied from Haryana: CGST and SGST within it, IGST across into Delhi.
    expect(supply("Gurgaon")).toEqual({ placeOfSupply: "HR", branchId: null, intraState: true });
    expect(supply("Delhi")).toEqual({ placeOfSupply: "DL", branchId: null, intraState: false });
    expect(supply(null)).toEqual({ placeOfSupply: "HR", branchId: null, intraState: true });
    expect((await supplyFor(env.DB, NO_GST))("Mumbai")).toEqual({
      placeOfSupply: null,
      branchId: null,
      intraState: false,
    });

    expect(
      (
        await send("POST", "/api/gst-registrations", {
          state_code: "KA",
          gstin: "27AAACM1234A1Z1",
          books_branch_id: null,
        })
      ).status,
    ).toBe(409);
    expect((await send("DELETE", "/api/gst-registrations/MH")).status).toBe(204);
    expect((await send("DELETE", "/api/gst-registrations/MH")).status).toBe(404);
  });
});
