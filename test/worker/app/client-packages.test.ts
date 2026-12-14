// The packages a client compares in their app (src/routes/client/packages.ts; docs/decisions/0211-packages.md): each
// on sale from tomorrow, in ops' order, with how often it is serviced and replaced; and, once the client has had a
// consultation, priced from the price book in their city as a technician's Options price them, a first fit and a
// replacement in their parts (docs/decisions/0361-prices-after-the-consultation.md). NOW is Monday 21 September 2026,
// 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { asClient, client, signedIn } from "../clients.ts";
import { aPackage, anAddress, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const ROHIT = "p-rohit";

let cookie: string;

beforeEach(async () => {
  await markDatabase();
  await client(ROHIT, "+919810000001");
  cookie = await signedIn(ROHIT);
  await aPackage({ code: "essential", name: "Mane Man Essential", firstFit: 3000000, sort: 1 });
  await aPackage({
    code: "natural",
    name: "Mane Man Natural",
    firstFit: 4000000,
    sort: 2,
    everyDays: 45,
    afterMonths: 9,
  });
});

type Offered = { packages: { code: string; [field: string]: unknown }[] };

const offered = async () => (await (await asClient(cookie, "/api/packages")).json<Offered>()).packages;
const ofCode = async (code: string) => (await offered()).find((each) => each.code === code);
const rupees = (paise: number) => ({ amount_ex_gst: paise, amount: paise, gst_percent: 0 });

/** Rohit's consultation last Monday, closed as done, or as the status given. */
const consultation = (status = "completed") =>
  aVisit({ person_id: ROHIT, type: "consultation", status, window_start: "2026-09-14T05:00:00.000Z" });

describe("the packages a client compares before their consultation", () => {
  it("lists each on sale in ops' order, with how often it is serviced and replaced, and no price", async () => {
    const packages = (await offered()).filter((each) => each.code === "essential" || each.code === "natural");
    const unpriced = {
      first_fit: null,
      first_fit_parts: null,
      service: null,
      replacement: null,
      replacement_parts: null,
    };
    expect(packages).toEqual([
      expect.objectContaining({ code: "essential", ...unpriced, service_every_days: 30, replace_after_months: 6 }),
      expect.objectContaining({ code: "natural", ...unpriced, service_every_days: 45, replace_after_months: 9 }),
    ]);
  });

  it("gives no price while the consultation is still to come, or was cancelled", async () => {
    await consultation("scheduled");
    expect(await ofCode("essential")).toMatchObject({ first_fit: null, service: null, replacement: null });
    await consultation("cancelled");
    expect(await ofCode("essential")).toMatchObject({ first_fit: null, service: null, replacement: null });
  });

  it("gives no price for a service of a patch we did not supply, which is no consultation (ADR 0406)", async () => {
    const serviced = { person_id: ROHIT, type: "service", tier: "own_patch", status: "completed" };
    await aVisit({ ...serviced, window_start: "2026-09-14T05:00:00.000Z" });
    expect(await ofCode("essential")).toMatchObject({ first_fit: null, service: null, replacement: null });
  });
});

describe("the packages a client compares in a one visit under way", () => {
  // The fit panel on Home shows the price of the hair system sent, so the four are priced beside it.
  it("prices them once the technician sends the hair system chosen, and not before", async () => {
    const { id } = await aVisit({ person_id: ROHIT, type: "first_fit", status: "in_progress", one_visit: "booked" });
    expect(await ofCode("essential")).toMatchObject({ first_fit: null });
    await env.DB.prepare(
      `INSERT INTO fit_approvals (appointment_id, tier, state, asks, asked_at, updated_at)
       VALUES (?1, 'natural', 'asked', 1, ?2, ?2)`,
    )
      .bind(id, NOW.toISOString())
      .run();
    expect(await ofCode("essential")).toMatchObject({ first_fit: rupees(3000000) });
  });
});

describe("the packages a client compares once consulted", () => {
  beforeEach(async () => {
    await consultation();
  });

  // A replacement had a price of its own; it is a new hair system and the service visit, as a first fit is (ADR 0348).
  it("lists each on sale in ops' order, with its prices and how often it is serviced and replaced", async () => {
    const packages = (await offered()).filter((each) => each.code === "essential" || each.code === "natural");
    expect(packages).toEqual([
      expect.objectContaining({
        code: "essential",
        name: "Mane Man Essential",
        first_fit: rupees(3000000),
        first_fit_parts: { hair_system: rupees(2800000), service_visit: rupees(200000) },
        service: rupees(200000),
        replacement: rupees(3000000),
        replacement_parts: { hair_system: rupees(2800000), service_visit: rupees(200000) },
        service_every_days: 30,
        replace_after_months: 6,
      }),
      expect.objectContaining({
        code: "natural",
        first_fit: rupees(4000000),
        replacement: rupees(4000000),
        service_every_days: 45,
        replace_after_months: 9,
      }),
    ]);
  });

  it("reads tomorrow's prices, the first day a visit or a price change can be on", async () => {
    await env.DB.prepare(
      `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
       VALUES ('service', 'essential', 250000, 0, '2026-09-22')`,
    ).run();
    expect(await ofCode("essential")).toMatchObject({ service: rupees(250000), first_fit: rupees(3050000) });
  });

  it("reads the client's city's own price before the book's", async () => {
    // Their newest address, in Mumbai, which sets its own service visit price.
    await anAddress(ROHIT, {
      created_at: new Date(NOW.getTime() + 60_000).toISOString(),
      city: "Mumbai",
      locality: "Bandra West",
      pincode: "400050",
    });
    await env.DB.prepare(
      `INSERT INTO city_prices (item, tier, city, amount_ex_gst, gst_percent, valid_from)
       VALUES ('service', 'essential', 'Mumbai', 300000, 0, '2026-01-01')`,
    ).run();
    expect(await ofCode("essential")).toMatchObject({ service: rupees(300000) });
  });
});

describe("the packages a client compares, consulted or not", () => {
  it("leaves out a package ops have retired", async () => {
    await env.DB.prepare(
      "UPDATE services SET retired_date = '2026-09-01' WHERE tier = 'natural' AND kind = 'first_fit'",
    ).run();
    expect((await offered()).map((each) => each.code)).not.toContain("natural");
  });

  it("is the signed-in client's alone", async () => {
    expect((await asClient("", "/api/packages")).status).toBe(401);
  });
});
