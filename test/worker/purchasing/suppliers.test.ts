// Suppliers (src/routes/ops/suppliers.ts, src/domain/purchasing/suppliers.ts; docs/decisions/0165-suppliers.md). NOW is
// Monday 21 September 2026, 12 noon in India.
//
// What these hold: a supplier is added, changed and retired, never under another's name; what it supplies of a stock
// code is set afresh and taken off its list; a stock code nobody added is refused; and a consumable a supplier lists
// is not deleted. Many stock codes go on its list at once with their price and lead time left blank, and each blank is
// filled in afterwards.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, request } from "../helpers.ts";
import { working, type Working } from "../job-fixtures.ts";

let job: Working;

interface Suppliers {
  suppliers: {
    id: string;
    name: string;
    currency: string;
    warranty_days: number;
    retired_at: string | null;
    items: {
      consumable_code: string;
      unit_price: number | null;
      pack_size: number;
      minimum_order: number;
      gst_percent: number;
      lead_time_days: number | null;
    }[];
  }[];
}

const SUPPLIER = {
  name: "Lumina Hair Co",
  gstin: null,
  country: "CN",
  currency: "USD",
  contact_name: "Wei Chen",
  contact_phone: "+8613800138000",
  contact_email: "orders@lumina.example",
  payment_terms_days: 30,
  warranty_days: 90,
};

const ITEM = {
  consumable_code: "solvent",
  their_code: "SV-500",
  unit_price: 1250,
  pack_size: 12,
  minimum_order: 24,
  lead_time_days: 21,
};

const fieldsOf = async (res: Response) => (await res.json<{ error: { fields?: string[] } }>()).error.fields;

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
});

describe("a supplier", () => {
  it("is added, changed and retired, never under another's name", async () => {
    const added = await job.opsPost("/api/suppliers", SUPPLIER);
    expect(added.status).toBe(200);
    const [supplier] = (await added.json<Suppliers>()).suppliers;
    expect(supplier).toMatchObject({ name: "Lumina Hair Co", currency: "USD", warranty_days: 90, retired_at: null });

    expect(await fieldsOf(await job.opsPost("/api/suppliers", { ...SUPPLIER, name: "lumina hair co" }))).toEqual([
      "name",
    ]);
    const bad = await job.opsPost("/api/suppliers", { ...SUPPLIER, name: "Other", gstin: "not-a-gstin" });
    expect(bad.status).toBe(400);

    const id = supplier?.id ?? "";
    const changed = await job.opsPost(`/api/suppliers/${id}`, { ...SUPPLIER, warranty_days: 180 });
    expect((await changed.json<Suppliers>()).suppliers[0]?.warranty_days).toBe(180);
    const retired = await job.opsPost(`/api/suppliers/${id}/retire`);
    expect((await retired.json<Suppliers>()).suppliers[0]?.retired_at).not.toBeNull();
    const restored = await job.opsPost(`/api/suppliers/${id}/restore`);
    expect((await restored.json<Suppliers>()).suppliers[0]?.retired_at).toBeNull();
    expect((await job.opsPost("/api/suppliers/nobody/retire")).status).toBe(404);
  });

  it("lists what it supplies, set afresh and taken off, and keeps a consumable it lists from deletion", async () => {
    const added = await job.opsPost("/api/suppliers", SUPPLIER);
    const id = (await added.json<Suppliers>()).suppliers[0]?.id ?? "";

    await job.opsPost(`/api/suppliers/${id}/items`, ITEM);
    const set = await job.opsPost(`/api/suppliers/${id}/items`, { ...ITEM, unit_price: 1300, lead_time_days: 14 });
    expect((await set.json<Suppliers>()).suppliers[0]?.items).toEqual([
      { ...ITEM, unit_price: 1300, lead_time_days: 14, gst_percent: 0 },
    ]);
    const taxed = await job.opsPost(`/api/suppliers/${id}/items`, { ...ITEM, gst_percent: 18 });
    expect((await taxed.json<Suppliers>()).suppliers[0]?.items).toMatchObject([{ gst_percent: 18 }]);
    expect((await job.opsPost(`/api/suppliers/${id}/items`, { ...ITEM, gst_percent: 12 })).status).toBe(400);
    const unknown = await job.opsPost(`/api/suppliers/${id}/items`, { ...ITEM, consumable_code: "glue" });
    expect(await fieldsOf(unknown)).toEqual(["consumable_code"]);

    const deleting = await job.opsPost("/api/consumables/solvent/delete");
    expect(deleting.status).toBe(409);

    const removed = await job.opsPost(`/api/suppliers/${id}/items/solvent/remove`);
    expect((await removed.json<Suppliers>()).suppliers[0]?.items).toEqual([]);
    const audit = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'supplier.%'",
    ).first<number>("n");
    expect(audit).toBe(5);
    expect((await request(job.ops, "/api/suppliers")).status).toBe(200);
  });
});

describe("many stock codes put on a supplier's list at once", () => {
  const TEN = ["Glue", "Tape", "Shampoo", "Comb", "Scissors", "Cape", "Brush", "Spray", "Wipes", "Gloves"];
  const codes = TEN.map((name) => name.toLowerCase());

  beforeEach(async () => {
    for (const name of TEN) await job.opsPost("/api/consumables", { name, unit: "piece", sku_cost: 100 });
  });

  it("go on together, price and lead time blank, and each blank is filled in afterwards", async () => {
    const id = (await (await job.opsPost("/api/suppliers", SUPPLIER)).json<Suppliers>()).suppliers[0]?.id ?? "";
    const added = await job.opsPost(`/api/suppliers/${id}/items/add`, { consumable_codes: codes });
    expect(added.status).toBe(200);
    const items = (await added.json<Suppliers>()).suppliers[0]?.items ?? [];
    expect(items.map((item) => item.consumable_code).sort()).toEqual([...codes].sort());
    for (const item of items) {
      expect(item).toMatchObject({ unit_price: null, lead_time_days: null, pack_size: 1, minimum_order: 1 });
      expect(item.gst_percent).toBe(18);
    }

    const filled = await job.opsPost(`/api/suppliers/${id}/items`, {
      consumable_code: "glue",
      their_code: null,
      unit_price: 900,
      pack_size: 1,
      minimum_order: 1,
      gst_percent: 18,
      lead_time_days: 10,
    });
    const glue = (await filled.json<Suppliers>()).suppliers[0]?.items.find((item) => item.consumable_code === "glue");
    expect(glue).toMatchObject({ unit_price: 900, lead_time_days: 10 });
  });

  it("keep the figures of a code already listed, and refuse a code nobody added or one named twice", async () => {
    const id = (await (await job.opsPost("/api/suppliers", SUPPLIER)).json<Suppliers>()).suppliers[0]?.id ?? "";
    await job.opsPost(`/api/suppliers/${id}/items`, ITEM);
    const added = await job.opsPost(`/api/suppliers/${id}/items/add`, { consumable_codes: ["solvent", "glue"] });
    const items = (await added.json<Suppliers>()).suppliers[0]?.items ?? [];
    expect(items.find((item) => item.consumable_code === "solvent")).toMatchObject({
      unit_price: 1250,
      lead_time_days: 21,
    });

    const unknown = await job.opsPost(`/api/suppliers/${id}/items/add`, { consumable_codes: ["glue", "nothing"] });
    expect(await fieldsOf(unknown)).toEqual(["consumable_codes"]);
    expect((await job.opsPost(`/api/suppliers/${id}/items/add`, { consumable_codes: ["tape", "tape"] })).status).toBe(
      400,
    );
    expect((await job.opsPost("/api/suppliers/nobody/items/add", { consumable_codes: ["tape"] })).status).toBe(400);
  });
});
