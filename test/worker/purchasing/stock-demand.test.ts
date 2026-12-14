// What the weeks ahead will use (src/domain/purchasing/stock-demand.ts), and opening counts with a lot
// (docs/decisions/0160-demand-and-opening-counts.md). NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: the visits booked in the next four weeks expect their services' use, by city, beside what the city
// holds; each fit expects the hair system made to its client's profile, and is at risk where its city holds too few
// or its client has no profile; and a count that finds more than was held can put it in a lot, with its expiry.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { refreshStockRisks } from "../../../src/domain/inventory/stock-risks.ts";
import { NOW, markDatabase, request } from "../helpers.ts";
import { aHairProfile } from "../fixtures/index.ts";
import { IMRAN, working, type Working } from "../job-fixtures.ts";
import { STOCK_WATCH } from "../../../src/policy/stock.ts";

let job: Working;

interface Demand {
  demand: { consumable_code: string; city: string | null; expected: number; held: number }[];
  at_risk: { appointment_id: string; city: string | null; consumable_code: string | null }[];
}

const demand = async (): Promise<Demand> => (await request(job.ops, "/api/stock/demand")).json<Demand>();

const SPEC = {
  product: "essential",
  base_width_in: 8,
  base_length_in: 10,
  colour: "1B",
  grey_percent: 20,
  density_percent: 100,
};

/** A fit booked for `person` three days on, in Gurgaon with Imran: a first fit of Essential, unless named. */
async function fitBooked(
  id: string,
  person: string,
  booked: { readonly type: string; readonly tier: string | null } = { type: "first_fit", tier: "essential" },
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, 'A client')",
    ).bind(person, NOW.toISOString(), `+9198100${person.slice(-5)}`),
    env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, tier, status, window_start, window_end, technician_id,
         service_city, service_pincode, synced_at)
       VALUES (?1, ?1, ?2, ?5, ?6, 'scheduled', '2026-09-24T05:30:00.000Z', '2026-09-24T08:00:00.000Z',
         ?3, 'Gurgaon', '122018', ?4)`,
    ).bind(id, person, IMRAN, NOW.toISOString(), booked.type, booked.tier),
  ]);
}

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await env.DB.prepare("UPDATE technicians SET city = 'Gurgaon'").run();
  await env.DB.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  await job.opsPost("/api/service-usage", {
    visit_type: "service",
    tier: "standard",
    items: [{ code: "solvent", quantity: 10 }],
  });
});

describe("the weeks ahead", () => {
  it("expects each booked visit's use in its city, beside what the city holds", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 4, from: "central", to: IMRAN });
    const { demand: rows } = await demand();
    expect(rows).toContainEqual({ consumable_code: "solvent", city: "Gurgaon", expected: 10, held: 4 });
  });

  // A kit is named only for visits allotted at the lock (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
  it("names a kit short for its technician's visits already allotted, and not for a draft the plan may still move", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 4, from: "central", to: IMRAN });
    const short = async () => (await request(job.ops, "/api/stock/demand")).json<{ kits_short: unknown[] }>();
    expect((await short()).kits_short).toEqual([
      expect.objectContaining({
        technician_id: IMRAN,
        city: "Gurgaon",
        consumable_code: "solvent",
        expected: 10,
        held: 4,
      }),
    ]);
    await env.DB.prepare("UPDATE appointments SET technician_draft = 1 WHERE technician_id = ?1").bind(IMRAN).run();
    expect((await short()).kits_short).toEqual([]);
  });

  it("reads a kit below nothing as holding none, as the city's own figure does", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 4, from: "central", to: IMRAN });
    await env.DB.prepare("UPDATE stock_balances SET quantity = -3 WHERE place = ?1").bind(IMRAN).run();
    const { kits_short } = await (await request(job.ops, "/api/stock/demand")).json<{ kits_short: unknown[] }>();
    expect(kits_short).toEqual([expect.objectContaining({ technician_id: IMRAN, expected: 10, held: 0 })]);
  });

  it("expects the hair system made to each fit's profile, and marks a fit at risk where its city holds too few", async () => {
    const added = await job.opsPost("/api/hair-systems", { ...SPEC, unit_cost: 1_200_000 });
    expect(added.status).toBe(200);
    const code = (await added.json<{ code: string }>()).code;
    await fitBooked("fit-1", "44444444-4444-4444-8444-444444444441");
    await env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
         grey_percent, density_percent)
       VALUES ('hp-1', ?1, 'ops@localhost', ?2, 'essential', 8, 10, '1B', 20, 100)`,
    )
      .bind("44444444-4444-4444-8444-444444444441", NOW.toISOString())
      .run();
    await fitBooked("fit-2", "44444444-4444-4444-8444-444444444442");

    const ahead = await demand();
    expect(ahead.demand).toContainEqual({ consumable_code: code, city: "Gurgaon", expected: 1, held: 0 });
    expect(ahead.at_risk).toEqual([
      { appointment_id: "fit-1", window_start: "2026-09-24T05:30:00.000Z", city: "Gurgaon", consumable_code: code },
      { appointment_id: "fit-2", window_start: "2026-09-24T05:30:00.000Z", city: "Gurgaon", consumable_code: null },
    ]);

    await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 2 });
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: IMRAN });
    expect((await demand()).at_risk.map((fit) => fit.appointment_id)).toEqual(["fit-2"]);
  });

  it("names a kit short of the hair system its technician's allotted fit is made to, until the kit holds it", async () => {
    const added = await job.opsPost("/api/hair-systems", { ...SPEC, unit_cost: 1_200_000 });
    const code = (await added.json<{ code: string }>()).code;
    const person = "44444444-4444-4444-8444-444444444443";
    await fitBooked("fit-3", person);
    await env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
         grey_percent, density_percent)
       VALUES ('hp-3', ?1, 'ops@localhost', ?2, 'essential', 8, 10, '1B', 20, 100)`,
    )
      .bind(person, NOW.toISOString())
      .run();
    const short = async () =>
      (await request(job.ops, "/api/stock/demand")).json<{ kits_short: { consumable_code: string }[] }>();
    expect((await short()).kits_short).toContainEqual(
      expect.objectContaining({ technician_id: IMRAN, consumable_code: code, expected: 1, held: 0 }),
    );
    await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 1 });
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: IMRAN });
    expect((await short()).kits_short.map((kit) => kit.consumable_code)).not.toContain(code);
  });
});

describe("a replacement", () => {
  it("expects the hair system of the package booked, which the client may change, else the one they wear", async () => {
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'natural', 'Mane Man Natural', 120, 2, 'test', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const codeOf = async (product: string) =>
      (
        await (
          await job.opsPost("/api/hair-systems", { ...SPEC, product, unit_cost: 1_200_000 })
        ).json<{ code: string }>()
      ).code;
    const essential = await codeOf("essential");
    const natural = await codeOf("natural");
    const [switching, keeping] = ["44444444-4444-4444-8444-444444444451", "44444444-4444-4444-8444-444444444452"];
    await fitBooked("rep-1", switching, { type: "replacement", tier: "natural" });
    await fitBooked("rep-2", keeping, { type: "replacement", tier: null });
    for (const person of [switching, keeping]) {
      await env.DB.prepare(
        `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
           grey_percent, density_percent)
         VALUES (?1, ?1, 'ops@localhost', ?2, 'essential', 8, 10, '1B', 20, 100)`,
      )
        .bind(person, NOW.toISOString())
        .run();
    }
    // Both wear Essential: one books Natural for its replacement, the other books none and keeps Essential.
    expect((await demand()).at_risk.map((fit) => [fit.appointment_id, fit.consumable_code])).toEqual([
      ["rep-1", natural],
      ["rep-2", essential],
    ]);
  });
});

describe("stock at risk", () => {
  const tasks = async () => {
    const board = await (
      await request(job.ops, "/api/tasks")
    ).json<{
      groups: { group: string; tasks: { id: string; detail: string | null }[] }[];
    }>();
    return board.groups.find((each) => each.group === "stock_at_risk")?.tasks ?? [];
  };

  it("puts each fit with no hair system in its city on the board, once, and takes it off once there is one", async () => {
    const added = await job.opsPost("/api/hair-systems", { ...SPEC, unit_cost: 1_200_000 });
    const code = (await added.json<{ code: string }>()).code;
    await fitBooked("fit-1", "44444444-4444-4444-8444-444444444441");
    await env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
         grey_percent, density_percent)
       VALUES ('hp-1', ?1, 'ops@localhost', ?2, 'essential', 8, 10, '1B', 20, 100)`,
    )
      .bind("44444444-4444-4444-8444-444444444441", NOW.toISOString())
      .run();
    await fitBooked("fit-2", "44444444-4444-4444-8444-444444444442");
    // Measured, in a colour no hair system is made in.
    await aHairProfile("44444444-4444-4444-8444-444444444442", { colour: "613" });

    for (let run = 0; run < 2; run += 1) await refreshStockRisks(env.DB, "2026-09-21", NOW, STOCK_WATCH.demand_days);
    expect(await tasks()).toEqual([
      expect.objectContaining({ id: "fit-1", detail: code }),
      expect.objectContaining({ id: "fit-2", detail: "" }),
    ]);

    await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 1 });
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: IMRAN });
    await refreshStockRisks(env.DB, "2026-09-21", NOW, STOCK_WATCH.demand_days);
    expect((await tasks()).map((task) => task.id)).toEqual(["fit-2"]);

    // Fitted after all, before the hour's refresh comes round.
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = 'fit-2'").run();
    expect(await tasks()).toEqual([]);
  });
});

describe("an opening count", () => {
  it("puts what it found into the lot named, with its expiry, and what it found unnamed into no lot", async () => {
    await job.opsPost("/api/stock/counts", {
      consumable_code: "solvent",
      place_id: IMRAN,
      counted: 80,
      lot_code: "SV-77",
      expires_on: "2027-02-28",
    });
    await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: IMRAN, counted: 100 });
    const book = await (
      await request(job.ops, "/api/stock")
    ).json<{
      holdings: {
        consumable_code: string;
        place_id: string;
        quantity: number;
        lots: { lot_code: string; quantity: number }[];
      }[];
    }>();
    const kit = book.holdings.find((each) => each.consumable_code === "solvent" && each.place_id === IMRAN);
    expect(kit).toMatchObject({ quantity: 100, lots: [{ lot_code: "SV-77", quantity: 80 }] });
  });
});
