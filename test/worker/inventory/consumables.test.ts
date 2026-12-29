// The consumables ops keep, and what each service is expected to use, on the ops
// surface (src/routes/ops/consumables.ts, docs/decisions/0087-consumables-and-stock.md).
// NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: a consumable is added, renamed, costed, retired and
// restored, each with its audit entry and never two of one name; a service's
// expected use names only consumables and services that exist.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";

let ops: App;

const ORIGIN = { Origin: "https://maneman.test" };

const post = (path: string, body?: unknown) =>
  request(ops, path, {
    method: "POST",
    ...(body === undefined
      ? { headers: ORIGIN }
      : { headers: { ...ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });

interface Consumable {
  code: string;
  name: string;
  unit: string;
  sku_cost: number;
  reorder_kit: number | null;
  reorder_central: number | null;
  reorder_store: number | null;
  retired_from: string | null;
  offered: boolean;
}

interface Consumables {
  consumables: Consumable[];
  services: {
    visit_type: string;
    tier: string;
    name: string;
    retired_date: string | null;
    expected: { code: string; quantity: number }[];
  }[];
  today: string;
}

const listed = async (): Promise<Consumables> => (await request(ops, "/api/consumables")).json<Consumables>();

const TAPE = {
  name: "Tape strips",
  unit: "strip",
  sku_cost: 1200,
  reorder_kit: 10,
  reorder_central: 100,
  reorder_store: 30,
};
const SOLVENT = { name: "Solvent", unit: "ml", sku_cost: 50 };

async function add(body: Record<string, unknown>): Promise<Consumables> {
  const answer = await post("/api/consumables", body);
  expect(answer.status).toBe(200);
  return answer.json<Consumables>();
}

const auditFor = (action: string) =>
  env.DB.prepare("SELECT actor, subject_id, detail FROM audit_log WHERE action = ?1 ORDER BY id")
    .bind(action)
    .all<{ actor: string; subject_id: string; detail: string }>();

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("the catalogue", () => {
  it("adds a consumable under a code made from its name, offered from now", async () => {
    const { consumables } = await add(TAPE);

    expect(consumables).toEqual([
      {
        code: "tape_strips",
        name: "Tape strips",
        unit: "strip",
        tool: false,
        sku: "strip",
        sku_size: 1,
        sku_cost: 1200,
        reorder_kit: 10,
        reorder_central: 100,
        reorder_store: 30,
        retired_from: null,
        offered: true,
        shelf_life_days: null,
        hair_system: null,
      },
    ]);
    const [entry] = (await auditFor("consumable.add")).results;
    expect(entry).toMatchObject({ actor: "ops@localhost", subject_id: "tape_strips" });
  });

  it("refuses a second consumable of the same name, whatever its case, and names the field", async () => {
    await add(TAPE);
    const answer = await post("/api/consumables", { ...TAPE, name: "TAPE STRIPS" });

    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["name"] } });
    expect((await listed()).consumables).toHaveLength(1);
  });

  it("refuses a name that opens as a formula, a cost past its bound, and a unit that is not a word", async () => {
    for (const body of [
      { ...TAPE, name: "=HYPERLINK(1)" },
      { ...TAPE, sku_cost: 10_000_001 },
      { ...TAPE, unit: "1 ml" },
    ]) {
      expect((await post("/api/consumables", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await listed()).consumables).toEqual([]);
  });

  it("is bought in its own SKU, whose cost is shared over the units it holds", async () => {
    const { consumables } = await add({ name: "Solvent", unit: "ml", sku: " Bottle", sku_size: 250, sku_cost: 65_000 });
    expect(consumables[0]).toMatchObject({ unit: "ml", sku: "bottle", sku_size: 250, sku_cost: 65_000 });
    const perUnit = () => env.DB.prepare("SELECT unit_cost FROM consumables").first<number>("unit_cost");
    expect(await perUnit()).toBe(260);

    const changed = await post("/api/consumables/solvent", { sku_size: 500 });
    expect((await changed.json<Consumables>()).consumables[0]).toMatchObject({ sku_size: 500, sku_cost: 65_000 });
    expect(await perUnit()).toBe(130);
    const [entry] = (await auditFor("consumable.change")).results;
    expect(JSON.parse(entry?.detail ?? "{}")).toEqual({ sku_size_from: 250, sku_size_to: 500 });

    for (const size of [0, 1.5, 100_001]) {
      expect((await post("/api/consumables/solvent", { sku_size: size })).status, String(size)).toBe(400);
    }
  });

  it("keeps the size a supplier prices, and a hair system's one piece: another size is another consumable", async () => {
    await add({ name: "Solvent", unit: "ml", sku: "bottle", sku_size: 250, sku_cost: 65_000 });
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
         VALUES ('s-1', 'Kesh Supplies', 'IN', 'INR', 0, 0, '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO supplier_items (supplier_id, consumable_code, unit_price, pack_size, minimum_order, lead_time_days,
           updated_at)
         VALUES ('s-1', 'solvent', 60000, 1, 1, 7, '2026-09-01T00:00:00.000Z')`,
      ),
    ]);
    const refused = await post("/api/consumables/solvent", { sku_size: 500 });
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["sku_size"] } });
    // The size it already has is no change, and its name and cost change as ever.
    expect((await post("/api/consumables/solvent", { sku_size: 250, sku_cost: 70_000 })).status).toBe(200);

    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', '2026-09-01T00:00:00.000Z')`,
    ).run();
    const system = await post("/api/hair-systems", {
      product: "essential",
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 20,
      density_percent: 100,
      unit_cost: 1_200_000,
    });
    const { code } = await system.json<{ code: string }>();
    const sized = await post(`/api/consumables/${code}`, { sku_size: 2 });
    expect(await sized.json()).toMatchObject({ error: { code: "invalid_request", fields: ["sku_size"] } });
  });

  it("goes on being sold by its unit when the unit is renamed, unless it has a SKU of its own", async () => {
    await add(TAPE);
    await post("/api/consumables/tape_strips", { unit: "tab" });
    expect((await listed()).consumables[0]).toMatchObject({ unit: "tab", sku: "tab" });
    await post("/api/consumables/tape_strips", { sku: "roll", sku_size: 36 });
    await post("/api/consumables/tape_strips", { unit: "strip" });
    expect((await listed()).consumables[0]).toMatchObject({ unit: "strip", sku: "roll" });
  });

  it("renames it and changes its cost, keeping its code, with each before and after audited", async () => {
    await add(TAPE);
    const answer = await post("/api/consumables/tape_strips", { name: "Contour tape", sku_cost: 1500 });

    expect(answer.status).toBe(200);
    const [tape] = (await answer.json<Consumables>()).consumables;
    expect(tape).toMatchObject({ code: "tape_strips", name: "Contour tape", sku_cost: 1500, unit: "strip" });
    const [entry] = (await auditFor("consumable.change")).results;
    expect(JSON.parse(entry?.detail ?? "{}")).toEqual({
      name_from: "Tape strips",
      name_to: "Contour tape",
      sku_cost_from: 1200,
      sku_cost_to: 1500,
    });
  });

  it("clears a reorder level with null, and leaves every field not sent as it was", async () => {
    await add(TAPE);
    await post("/api/consumables/tape_strips", { reorder_kit: null });

    const [tape] = (await listed()).consumables;
    expect(tape).toMatchObject({ reorder_kit: null, reorder_central: 100, name: "Tape strips" });
  });

  it("will not rename one to another's name, and answers 404 for a code nobody added", async () => {
    await add(TAPE);
    await add(SOLVENT);

    const clash = await post("/api/consumables/solvent", { name: "tape strips" });
    expect(clash.status).toBe(400);
    expect(await clash.json()).toMatchObject({ error: { fields: ["name"] } });
    expect((await post("/api/consumables/glue", { sku_cost: 1 })).status).toBe(404);
  });

  it("retires one from a day, still offered until then, and restores it", async () => {
    await add(TAPE);

    const later = await post("/api/consumables/tape_strips/retire", { from: "2026-10-01" });
    expect((await later.json<Consumables>()).consumables[0]).toMatchObject({
      retired_from: "2026-10-01",
      offered: true,
    });

    const today = await post("/api/consumables/tape_strips/retire", { from: "2026-09-21" });
    expect((await today.json<Consumables>()).consumables[0]).toMatchObject({
      retired_from: "2026-09-21",
      offered: false,
    });

    const restored = await post("/api/consumables/tape_strips/restore");
    expect((await restored.json<Consumables>()).consumables[0]).toMatchObject({ retired_from: null, offered: true });
    expect((await auditFor("consumable.retire")).results).toHaveLength(2);
    expect((await auditFor("consumable.restore")).results).toHaveLength(1);
  });

  it("will not retire one from a day gone by", async () => {
    await add(TAPE);
    const answer = await post("/api/consumables/tape_strips/retire", { from: "2026-09-20" });

    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["from"] } });
  });
});

describe("deleting a consumable", () => {
  it("deletes one added by mistake, with what services were set to use of it, and audits it", async () => {
    await add(TAPE);
    await post("/api/service-usage", {
      visit_type: "service",
      tier: "standard",
      items: [{ code: "tape_strips", quantity: 4 }],
    });

    const answer = await post("/api/consumables/tape_strips/delete");

    expect(answer.status).toBe(200);
    const { consumables, services } = await answer.json<Consumables>();
    expect(consumables).toEqual([]);
    expect(services.find((each) => each.visit_type === "service")?.expected).toEqual([]);
    expect((await auditFor("consumable.delete")).results).toEqual([
      expect.objectContaining({ subject_id: "tape_strips", detail: JSON.stringify({ name: "Tape strips" }) }),
    ]);
  });

  it("refuses one an add-on uses, keeps it, and audits nothing (docs/decisions/0431-add-ons.md)", async () => {
    await add(SOLVENT);
    await env.DB.prepare("UPDATE add_ons SET consumable = 'solvent' WHERE code = 'dye'").run();

    const answer = await post("/api/consumables/solvent/delete");

    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: "in_use" } });
    expect((await listed()).consumables.map((each) => each.code)).toEqual(["solvent"]);
    expect((await auditFor("consumable.delete")).results).toEqual([]);
  });

  const AT = "2026-09-01T06:00:00.000Z";
  const moved = (quantity: number) =>
    env.DB.prepare(
      `INSERT INTO stock_movements (id, consumable_code, location, quantity, reason, actor_kind, actor, created_at)
       VALUES (?1, 'solvent', 'central', ?2, 'received', 'staff', 'someone@localhost', ?3)`,
    ).bind(crypto.randomUUID(), quantity, AT);
  const supplier = () =>
    env.DB.prepare(
      `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
       VALUES ('s-1', 'Kesh Supplies', 'IN', 'INR', 30, 0, ?1, ?1)`,
    ).bind(AT);
  const lists = () =>
    env.DB.prepare(
      `INSERT INTO supplier_items (supplier_id, consumable_code, unit_price, pack_size, minimum_order, lead_time_days,
         updated_at) VALUES ('s-1', 'solvent', 50, 1, 1, 7, ?1)`,
    ).bind(AT);
  const order = () => [
    env.DB.prepare(
      `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, drafted_by, drafted_at, updated_at)
       VALUES ('po-1', 1, 's-1', 'INR', 'drafted', 'someone@localhost', ?1, ?1)`,
    ).bind(AT),
    env.DB.prepare(
      "INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price) VALUES ('l-1', 'po-1', 'solvent', 5, 50)",
    ),
  ];
  const labelled = () =>
    env.DB.prepare(
      `INSERT INTO stock_units (id, code, serial, consumable_code, state, place, labelled_at, moved_at)
       VALUES ('u-1', 'MM-SOL-0000001-K', 1, 'solvent', 'held', 'central', ?1, ?1)`,
    ).bind(AT);
  const planned = () =>
    env.DB.prepare(
      `INSERT INTO plan_lines (id, run_id, kind, consumable_code, from_place, to_place, proposed, usable, need,
         safety, state, drafted_at)
       VALUES ('p-1', 'run-1', 'transfer', 'solvent', 'central', 'central', 5, 0, 5, 0, 'proposed', ?1)`,
    ).bind(AT);
  /** What names it, and the reason said: stock held now before all else, a supplier's list last. */
  const KEPT: readonly [string, () => D1PreparedStatement[], string][] = [
    ["in stock now, though ordered too", () => [supplier(), ...order(), moved(10)], "has_stock"],
    ["in stock once, all of it gone", () => [moved(10), moved(-10)], "has_stock"],
    ["on a purchase order, though a supplier lists it", () => [supplier(), lists(), ...order()], "has_orders"],
    ["a supplier lists", () => [supplier(), lists()], "supplier_lists"],
    ["with a labelled piece, though no tool", () => [moved(1), labelled()], "has_stock"],
    ["the supply plan asks for", () => [planned()], "in_use"],
  ];

  it.each(KEPT)("refuses one %s with that reason, keeps it, and audits nothing", async (_, rows, reason) => {
    await add(SOLVENT);
    await env.DB.batch(rows());

    const answer = await post("/api/consumables/solvent/delete");

    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code: reason } });
    expect((await listed()).consumables.map((each) => each.code)).toEqual(["solvent"]);
    expect((await auditFor("consumable.delete")).results).toEqual([]);
  });

  it("answers 404 for a code nobody added", async () => {
    expect((await post("/api/consumables/nothing/delete")).status).toBe(404);
  });
});

describe("what each service is expected to use", () => {
  it("lists every service the price book prices that uses the kit: no consultation, which uses nothing", async () => {
    const { services } = await listed();
    expect(services.map(({ visit_type, tier }) => `${visit_type}/${tier}`)).toEqual([
      "first_fit/standard",
      "service/standard",
      "service/own_patch",
      "replacement/standard",
    ]);
  });

  it("refuses to set what a consultation uses", async () => {
    await add(TAPE);
    const answer = await post("/api/service-usage", {
      visit_type: "consultation",
      tier: "standard",
      items: [{ code: "tape_strips", quantity: 1 }],
    });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["visit_type"] } });
  });

  it("sets a service's whole list, and a consumable left out next time is expected no more", async () => {
    await add(TAPE);
    await add(SOLVENT);

    const first = await post("/api/service-usage", {
      visit_type: "service",
      tier: "standard",
      items: [
        { code: "tape_strips", quantity: 4 },
        { code: "solvent", quantity: 10 },
      ],
    });
    expect(first.status).toBe(200);
    const service = (await first.json<Consumables>()).services.find((each) => each.visit_type === "service");
    expect(service?.expected).toEqual([
      { code: "solvent", quantity: 10 },
      { code: "tape_strips", quantity: 4 },
    ]);

    await post("/api/service-usage", {
      visit_type: "service",
      tier: "standard",
      items: [{ code: "tape_strips", quantity: 6 }],
    });
    const again = (await listed()).services.find((each) => each.visit_type === "service");
    expect(again?.expected).toEqual([{ code: "tape_strips", quantity: 6 }]);
    expect((await auditFor("consumable.usage")).results.map((entry) => entry.subject_id)).toEqual([
      "service/standard",
      "service/standard",
    ]);
  });

  // ADR 0087, amended by ADR 0085: a service is a row of the services table, not a pair the price book prices.
  it("follows a service the console holds, retired or not, and refuses a pair it does not, whatever the book prices", async () => {
    await add(TAPE);
    const premium = { visit_type: "first_fit", tier: "premium", items: [{ code: "tape_strips", quantity: 8 }] };

    await env.DB.prepare(
      "INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from) VALUES ('first_fit', 'premium', 4000000, 0, '2026-10-01')",
    ).run();
    const refused = await post("/api/service-usage", premium);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["tier"] } });

    // Retired from a day: a first fit sold before it is still done, and its technician's steppers read this.
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, retired_date, updated_by, updated_at)
       VALUES ('first_fit', 'premium', 'Premium first fit', 240, 1, '2026-10-15', 'ops@maneman.in', '2026-09-26T06:00:00.000Z')`,
    ).run();
    const taken = await post("/api/service-usage", premium);
    expect(taken.status).toBe(200);
    const services = (await taken.json<Consumables>()).services;
    expect(services.find((each) => each.tier === "premium")).toEqual({
      visit_type: "first_fit",
      tier: "premium",
      name: "Premium first fit",
      retired_date: "2026-10-15",
      expected: [{ code: "tape_strips", quantity: 8 }],
    });
    // In the console's order: each kind's services together, the standard one first.
    expect(services.map((each) => each.name)).toEqual([
      "First fit",
      "Premium first fit",
      "Service visit",
      "Service, your own patch",
      "Replacement",
    ]);
  });

  it("refuses a consumable nobody added, and one named twice, by the line", async () => {
    await add(TAPE);
    const answer = await post("/api/service-usage", {
      visit_type: "service",
      tier: "standard",
      items: [
        { code: "tape_strips", quantity: 4 },
        { code: "glue", quantity: 1 },
        { code: "tape_strips", quantity: 2 },
      ],
    });

    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["items.1.code", "items.2.code"] } });
    expect((await listed()).services.every((each) => each.expected.length === 0)).toBe(true);
  });

  it("refuses a quantity of none, or past what a stepper counts to", async () => {
    await add(TAPE);
    for (const quantity of [0, 1000]) {
      const answer = await post("/api/service-usage", {
        visit_type: "service",
        tier: "standard",
        items: [{ code: "tape_strips", quantity }],
      });
      expect(answer.status, String(quantity)).toBe(400);
    }
  });
});
