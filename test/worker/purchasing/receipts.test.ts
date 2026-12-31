// Receipts against purchase orders (src/routes/ops/purchasing.receipts.ts, src/domain/purchasing/receipts.ts;
// docs/decisions/0167-receipts-and-landed-cost.md). NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: what arrives of an order sent goes into the warehouse in its lot, the damaged and those that failed
// their check never do; each line's landed cost is the supplier's price in rupees and its share of the extras, kept on
// its lot; a hair system's pieces are labelled as they arrive, and a tool's, each at what it cost; the order is part received, then received, or closed
// short; and a receipt is refused against an order not sent, a line not of it, or another currency with no rate. An
// order delivered to a stockroom is received there, by a login whose places hold it, whatever place a request names;
// a delivery with no order still goes only into the warehouse.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { receiveOrder } from "../../../src/domain/purchasing/receipts.ts";
import { receiptIdOf } from "../../../src/lib/receipt-id.ts";
import { landedUnitCosts } from "../../../src/policy/purchasing.ts";
import { racedBy } from "../booking/raced-db.ts";
import { markDatabase, NOW, request } from "../helpers.ts";
import { working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

let job: Working;

interface Orders {
  orders: {
    id: string;
    state: string;
    lines: { id: string; consumable_code: string; received: number }[];
    receipts: { lines: { received: number; landed_unit_paise: number | null }[] }[];
  }[];
}

const fieldsOf = async (res: Response) => (await res.json<{ error: { code: string; fields?: string[] } }>()).error;
const held = async (code: string, place = "central") =>
  (await env.DB.prepare("SELECT quantity FROM stock_balances WHERE consumable_code = ?1 AND place = ?2")
    .bind(code, place)
    .first<number>("quantity")) ?? 0;

async function supplierOf(currency: string, items: { code: string; price: number }[]): Promise<string> {
  const added = await job.opsPost("/api/suppliers", {
    name: `Supplier ${currency}`,
    gstin: null,
    country: currency === "INR" ? "IN" : "CN",
    currency,
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 0,
    warranty_days: 90,
  });
  const id =
    (await added.json<{ suppliers: { id: string; name: string }[] }>()).suppliers.find(
      (each) => each.name === `Supplier ${currency}`,
    )?.id ?? "";
  for (const item of items) {
    await job.opsPost(`/api/suppliers/${id}/items`, {
      consumable_code: item.code,
      their_code: null,
      unit_price: item.price,
      pack_size: 1,
      minimum_order: 1,
      lead_time_days: 14,
    });
  }
  return id;
}

/** An order to the supplier, drafted, approved twice and sent. */
async function sentOrder(supplier: string, lines: { consumable_code: string; quantity: number }[], place = "central") {
  const drafted = await job.opsPost("/api/purchase-orders", {
    supplier_id: supplier,
    lines,
    expected_on: null,
    note: null,
    delivery_place_id: place,
  });
  const order = (await drafted.json<Orders>()).orders[0];
  const id = order?.id ?? "";
  await job.opsPost(`/api/purchase-orders/${id}/approve`);
  await env.DB.prepare("UPDATE purchase_orders SET approved_by = 'first@maneman.in' WHERE id = ?1").bind(id).run();
  await job.opsPost(`/api/purchase-orders/${id}/approve`);
  await job.opsPost(`/api/purchase-orders/${id}/send`);
  return { id, lines: order?.lines ?? [] };
}

const receipt = (lines: Record<string, unknown>[], more: Record<string, unknown> = {}) => ({
  lines,
  supplier_invoice: "INV-88",
  rate_micro_rupees: null,
  freight_paise: 0,
  duty_paise: 0,
  clearing_paise: 0,
  note: null,
  ...more,
});

const line = (id: string, received: number, more: Record<string, unknown> = {}) => ({
  po_line_id: id,
  received,
  damaged: 0,
  qc_failed: 0,
  lot_code: null,
  expires_on: null,
  ...more,
});

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  await env.DB.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
});

describe("a receipt against an order in rupees", () => {
  it("is answered as in where the orders cannot be read after it, and brought in once if pressed again", async () => {
    const supplier = await supplierOf("INR", [{ code: "solvent", price: 4500 }]);
    const order = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 48 }]);
    const unread = new Proxy(env.DB, {
      get: (db, name) => {
        if (name !== "prepare") return (Reflect.get(db, name) as () => unknown).bind(db);
        return (sql: string) => {
          if (sql.includes("COALESCE(sku_cost_paise")) throw new Error("D1_ERROR: Network connection lost.");
          return db.prepare(sql);
        };
      },
    });
    const press = async () => {
      const init = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://maneman.test",
          "Idempotency-Key": "receipt-0000001",
        },
        body: JSON.stringify(receipt([line(order.lines[0]?.id ?? "", 24)])),
      };
      const answer = await request(job.ops, `/api/purchase-orders/${order.id}/receipts`, init, { DB: unread });
      return [answer.status, await answer.text()];
    };
    expect(await press()).toEqual([204, ""]);
    expect(await press()).toEqual([204, ""]);
    expect(await held("solvent")).toBe(24);
  });

  it("is its press's, so one pressed again is answered as in though its key was let go, whatever the order is by then", async () => {
    const supplier = await supplierOf("INR", [{ code: "solvent", price: 4500 }]);
    const order = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 24 }]);
    const other = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 24 }]);
    const PRESS = "3f0c9a52-7d41-4a86-9b1e-5c2d8e6f7a10";
    const press = async (at: { id: string; lines: { id: string }[] }, invoice: string | null) => {
      const answer = await request(job.ops, `/api/purchase-orders/${at.id}/receipts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test", "Idempotency-Key": PRESS },
        body: JSON.stringify(receipt([line(at.lines[0]?.id ?? "", 24)], { supplier_invoice: invoice })),
      });
      await env.DB.prepare("DELETE FROM idempotency").run();
      // The key is never shown, in the orders or a refusal.
      expect(await answer.text()).not.toContain(PRESS);
      return answer.status;
    };
    expect([await press(order, "INV-88"), await press(order, "INV-88")]).toEqual([200, 200]);
    expect((await env.DB.prepare("SELECT id, po_id FROM receipts").all()).results).toEqual([
      { id: await receiptIdOf(PRESS), po_id: order.id },
    ]);
    // Never said to be in on another order.
    expect(await press(other, null)).toBe(500);
    expect(await held("solvent")).toBe(24);
  });

  it("brings what arrived into the warehouse in its lot, at its landed cost, and moves the order on", async () => {
    const supplier = await supplierOf("INR", [{ code: "solvent", price: 4500 }]);
    const order = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 48 }]);
    const lineId = order.lines[0]?.id ?? "";

    const first = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 24, { damaged: 2, lot_code: "SV-7", expires_on: "2027-09-30" })], {
        freight_paise: 24_000,
      }),
    );
    expect(first.status).toBe(200);
    const after = (await first.json<Orders>()).orders.find((each) => each.id === order.id);
    expect(after?.state).toBe("part_received");
    expect(after?.receipts[0]?.lines[0]).toMatchObject({ received: 24, landed_unit_paise: 5500 });
    expect(await held("solvent")).toBe(24);
    expect(
      await env.DB.prepare("SELECT landed_cost_paise FROM stock_lots WHERE lot_code = 'SV-7'").first<number>(
        "landed_cost_paise",
      ),
    ).toBe(5500);

    const rest = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 24)], { supplier_invoice: "INV-91" }),
    );
    expect((await rest.json<Orders>()).orders.find((each) => each.id === order.id)?.state).toBe("received");
    expect(await held("solvent")).toBe(48);
  });

  it("counts each SKU into stock in its units, as the order held them, its lot's cost shared over them", async () => {
    await job.opsPost("/api/consumables/solvent", { sku: "bottle", sku_size: 250, sku_cost: 65_000 });
    const supplier = await supplierOf("INR", [{ code: "solvent", price: 60_000 }]);
    const order = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 4 }]);
    // A later change of size leaves what was ordered as it was.
    await env.DB.prepare("UPDATE consumables SET sku_size = 500 WHERE code = 'solvent'").run();

    const answer = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(order.lines[0]?.id ?? "", 3, { damaged: 1, lot_code: "SV-9" })], { freight_paise: 15_000 }),
    );
    const after = (await answer.json<Orders>()).orders.find((each) => each.id === order.id);
    expect(after?.receipts[0]?.lines[0]).toMatchObject({ received: 3, damaged: 1, landed_unit_paise: 65_000 });
    expect(await held("solvent")).toBe(750);
    const lot = env.DB.prepare("SELECT landed_cost_paise FROM stock_lots WHERE lot_code = 'SV-9'");
    expect(await lot.first<number>("landed_cost_paise")).toBe(260);
  });

  it("labels each piece of a tool, at its landed cost", async () => {
    await job.opsPost("/api/consumables", { name: "Clipper", tool: true, sku_cost: 600_000 });
    const supplier = await supplierOf("INR", [
      { code: "clipper", price: 650_000 },
      { code: "solvent", price: 4500 },
    ]);
    const order = await sentOrder(supplier, [
      { consumable_code: "clipper", quantity: 3 },
      { consumable_code: "solvent", quantity: 10 },
    ]);
    const lineOf = (code: string) => order.lines.find((each) => each.consumable_code === code)?.id ?? "";
    const answer = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineOf("clipper"), 2, { damaged: 1 }), line(lineOf("solvent"), 10)], { freight_paise: 134_500 }),
    );
    expect(answer.status).toBe(200);
    // Rs. 13,000 of clippers and Rs. 450 of solvent share Rs. 1,345 of freight by value: Rs. 650 a clipper.
    const { tools } = await (
      await request(job.ops, "/api/tools")
    ).json<{ tools: { label: string; status: string; cost: number; bought_on: string }[] }>();
    expect(tools.map(({ label, status, cost, bought_on: on }) => [label.slice(0, 6), status, cost, on])).toEqual([
      ["T-0001", "spare", 715_000, "2026-09-21"],
      ["T-0002", "spare", 715_000, "2026-09-21"],
    ]);
  });

  it("takes no more of a line than it still owes, and a supplier's invoice once", async () => {
    const supplier = await supplierOf("INR", [{ code: "solvent", price: 4500 }]);
    const order = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 8 }]);
    const lineId = order.lines[0]?.id ?? "";
    // Six good and two damaged: the two are still owed, so the order stays part received.
    const first = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 6, { damaged: 2 })], { supplier_invoice: "MHI/2612/118" }),
    );
    expect(first.status).toBe(200);

    // The same delivery taken again, as a second tap or a second person would.
    const again = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 2)], { supplier_invoice: " mhi/2612/118 " }),
    );
    expect(again.status).toBe(400);
    expect((await again.json<{ error: { fields: string[] } }>()).error.fields).toEqual(["supplier_invoice"]);

    const over = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 3)], { supplier_invoice: "MHI/2612/140" }),
    );
    expect(over.status).toBe(400);
    expect((await over.json<{ error: { fields: string[] } }>()).error.fields).toEqual(["lines.0"]);
    expect(await held("solvent")).toBe(6);

    // The two replacements, on their own invoice.
    const replaced = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 2)], { supplier_invoice: "MHI/2612/140" }),
    );
    expect((await replaced.json<Orders>()).orders.find((each) => each.id === order.id)?.state).toBe("received");
    expect(await held("solvent")).toBe(8);
  });

  it("closes an order short, and refuses a receipt it cannot take", async () => {
    const supplier = await supplierOf("INR", [{ code: "solvent", price: 4500 }]);
    const drafted = await job.opsPost("/api/purchase-orders", {
      supplier_id: supplier,
      lines: [{ consumable_code: "solvent", quantity: 10 }],
      expected_on: null,
      note: null,
    });
    const draftId = (await drafted.json<Orders>()).orders[0]?.id ?? "";
    const draftLine =
      (await (await request(job.ops, "/api/purchase-orders")).json<Orders>()).orders[0]?.lines[0]?.id ?? "";
    const early = await job.opsPost(`/api/purchase-orders/${draftId}/receipts`, receipt([line(draftLine, 5)]));
    expect((await fieldsOf(early)).code).toBe("order_state");

    const order = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 10 }]);
    const lineId = order.lines[0]?.id ?? "";
    expect(
      (await fieldsOf(await job.opsPost(`/api/purchase-orders/${order.id}/receipts`, receipt([line(draftLine, 5)]))))
        .fields,
    ).toEqual(["lines.0"]);
    expect(
      (await fieldsOf(await job.opsPost(`/api/purchase-orders/${order.id}/receipts`, receipt([line(lineId, 0)]))))
        .fields,
    ).toEqual(["lines"]);
    await job.opsPost(`/api/purchase-orders/${order.id}/receipts`, receipt([line(lineId, 6)]));
    const closed = await job.opsPost(`/api/purchase-orders/${order.id}/close`);
    expect((await closed.json<Orders>()).orders.find((each) => each.id === order.id)?.state).toBe("closed");
  });
});

describe("a receipt against an order delivered to a stockroom", () => {
  let room: string;
  let order: { id: string; lines: { id: string }[] };

  beforeEach(async () => {
    const added = await job.opsPost("/api/stock/places", {
      kind: "stockroom",
      name: "Gurgaon stockroom",
      parent_id: "central",
      city: "Gurgaon",
    });
    room =
      (await added.json<{ places: { id: string; name: string }[] }>()).places.find(
        (place) => place.name === "Gurgaon stockroom",
      )?.id ?? "";
    await job.opsPost(`/api/stock/places/${room}`, { delivery_address: "Unit 4, Sector 44\nGurgaon 122003" });
    const supplier = await supplierOf("INR", [{ code: "solvent", price: 4500 }]);
    order = await sentOrder(supplier, [{ consumable_code: "solvent", quantity: 48 }], room);
    await listStaff("ops.gurgaon@maneman.test", ["supply_chain:act:city:Gurgaon"]);
    await listStaff("ops.delhi@maneman.test", ["supply_chain:act:city:Delhi"]);
    await enforce();
  });

  it("is received there by Gurgaon ops, and refused to a login whose places do not hold it", async () => {
    const lineId = order.lines[0]?.id ?? "";
    const delhi = await post(
      opsAs(person("ops.delhi@maneman.test")),
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 24)]),
    );
    expect(delhi.status).toBe(404);
    expect((await fieldsOf(delhi)).code).toBe("not_found");

    const gurgaon = opsAs(person("ops.gurgaon@maneman.test"));
    const taken = await post(
      gurgaon,
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 24, { lot_code: "SV-9" })]),
    );
    expect(taken.status).toBe(200);
    expect(await held("solvent", room)).toBe(24);
    expect(await held("solvent")).toBe(0);
  });

  it("plays nobody's answer back to one who sends the ID they read in the orders as a key, the body the same", async () => {
    await listStaff("head@maneman.test", ["supply_chain:manage:national"]);
    const sentBy = (email: string, key: string) =>
      request(opsAs(person(email)), `/api/purchase-orders/${order.id}/receipts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test", "Idempotency-Key": key },
        body: JSON.stringify(receipt([line(order.lines[0]?.id ?? "", 24)])),
      });
    expect((await sentBy("head@maneman.test", "5b2e7c14-90ad-4f3b-8d61-2a7f0c9e4b38")).status).toBe(200);
    const read = await request(opsAs(person("ops.gurgaon@maneman.test")), "/api/purchase-orders");
    const { orders } = await read.json<{ orders: { id: string; receipts: { id: string }[] }[] }>();
    const shown = orders.find(({ id }) => id === order.id)?.receipts[0]?.id ?? "";
    const theirs = await sentBy("ops.gurgaon@maneman.test", shown);
    // Taken as a press of their own, of an invoice that is in already.
    expect(await theirs.json<object>()).toMatchObject({
      error: { code: "invalid_request", fields: ["supplier_invoice"] },
    });
    expect(await held("solvent", room)).toBe(24);
  });

  it("lands at the place the order names, whatever place the request names", async () => {
    const lineId = order.lines[0]?.id ?? "";
    const gurgaon = opsAs(person("ops.gurgaon@maneman.test"));
    const named = await post(
      gurgaon,
      `/api/purchase-orders/${order.id}/receipts?delivery_place_id=central`,
      receipt([line(lineId, 24)]),
    );
    expect(named.status).toBe(200);
    expect(await held("solvent", room)).toBe(24);
    expect(await held("solvent")).toBe(0);
    const inBody = await post(
      gurgaon,
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 24)], { delivery_place_id: "central" }),
    );
    expect(inBody.status).toBe(400);
    expect(await held("solvent", room)).toBe(24);
  });

  it("lands nothing where the order was moved after the receipt read its place", async () => {
    const moved = racedBy(
      () =>
        env.DB.prepare("UPDATE purchase_orders SET delivery_place_id = 'central' WHERE id = ?1").bind(order.id).run(),
      "INSERT INTO receipts",
    );
    const asked = {
      poId: order.id,
      lines: [
        {
          poLineId: order.lines[0]?.id ?? "",
          received: 24,
          damaged: 0,
          qcFailed: 0,
          qcFailedPoints: [],
          lotCode: null,
          expiresOn: null,
        },
      ],
      supplierInvoice: null,
      checks: [],
      rateMicro: null,
      extras: { freight: 0, duty: 0, clearing: 0 },
      note: null,
      within: null,
      pressId: null,
    };
    const written = { actor: { kind: "staff", id: "ops@localhost" }, requestId: "race", now: NOW } as const;
    expect(await receiveOrder(moved, asked, written)).toEqual({ ok: false, code: "order_state" });
    expect(await held("solvent", room)).toBe(0);
    expect(await held("solvent")).toBe(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM receipts").first<number>("n")).toBe(0);
  });

  it("shows Gurgaon ops what arrived, but not what it landed at", async () => {
    const gurgaon = opsAs(person("ops.gurgaon@maneman.test"));
    const taken = await post(
      gurgaon,
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(order.lines[0]?.id ?? "", 24)]),
    );
    const shown = (await taken.json<Orders>()).orders.find((each) => each.id === order.id);
    expect(shown?.receipts[0]?.lines[0]).toMatchObject({ received: 24, landed_unit_paise: null });
    await listStaff("head@maneman.test", ["supply_chain:manage:national"]);
    const national = await request(opsAs(person("head@maneman.test")), "/api/purchase-orders");
    const costed = (await national.json<Orders>()).orders.find((each) => each.id === order.id);
    expect(costed?.receipts[0]?.lines[0]).toMatchObject({ received: 24, landed_unit_paise: 4500 });
  });

  it("cannot then be sent elsewhere, something of it having arrived", async () => {
    const lineId = order.lines[0]?.id ?? "";
    await post(
      opsAs(person("ops.gurgaon@maneman.test")),
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 24)]),
    );
    await listStaff("head@maneman.test", ["supply_chain:manage:national"]);
    const moved = await post(opsAs(person("head@maneman.test")), `/api/purchase-orders/${order.id}/place`, {
      delivery_place_id: "central",
    });
    expect(moved.status).toBe(409);
    expect((await fieldsOf(moved)).code).toBe("order_state");
  });
});

describe("a delivery with no order", () => {
  it("goes only into the warehouse, refusing a place named", async () => {
    const delivery = { consumable_code: "solvent", quantity: 10, lot_code: "SV-2", expires_on: null };
    expect((await job.opsPost("/api/stock/deliveries", delivery)).status).toBe(200);
    expect(await held("solvent")).toBe(10);
    expect((await job.opsPost("/api/stock/deliveries", { ...delivery, place: "stockroom-gurgaon" })).status).toBe(400);
  });
});

describe("a receipt against an order in another currency", () => {
  it("takes the rupee rate, shares the extras by value, and labels each hair system piece", async () => {
    const hair = await job.opsPost("/api/hair-systems", {
      product: "essential",
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 20,
      density_percent: 100,
      unit_cost: 1_200_000,
    });
    const code = (await hair.json<{ code: string }>()).code;
    const supplier = await supplierOf("USD", [{ code, price: 12_000 }]);
    const order = await sentOrder(supplier, [{ consumable_code: code, quantity: 3 }]);
    const lineId = order.lines[0]?.id ?? "";

    const noRate = await job.opsPost(`/api/purchase-orders/${order.id}/receipts`, receipt([line(lineId, 2)]));
    expect((await fieldsOf(noRate)).fields).toEqual(["rate_micro_rupees"]);
    const received = await job.opsPost(
      `/api/purchase-orders/${order.id}/receipts`,
      receipt([line(lineId, 2, { qc_failed: 1, qc_failed_points: ["lace_knots"], lot_code: "HS-9" })], {
        rate_micro_rupees: 83_250_000,
        duty_paise: 300_000,
      }),
    );
    const landed = (await received.json<Orders>()).orders.find((each) => each.id === order.id)?.receipts[0]?.lines[0];
    // $120.00 at Rs. 83.25 is Rs. 9,990; the duty of Rs. 3,000 shared over two pieces adds Rs. 1,500 each.
    expect(landed?.landed_unit_paise).toBe(1_149_000);
    const units = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM stock_units WHERE consumable_code = ?1 AND place = 'central' AND state = 'held'",
    )
      .bind(code)
      .first<number>("n");
    expect(units).toBe(2);
  });
});

describe("the landed cost", () => {
  it("shares the extras by value, and by count where no line brought value", () => {
    expect(
      landedUnitCosts(
        [
          { unitPrice: 1000, received: 10 },
          { unitPrice: 3000, received: 10 },
        ],
        RUPEES,
        4000,
      ),
    ).toEqual([1100, 3300]);
    expect(landedUnitCosts([{ unitPrice: 0, received: 4 }], RUPEES, 400)).toEqual([100]);
    expect(landedUnitCosts([{ unitPrice: 500, received: 0 }], RUPEES, 400)).toEqual([500]);
  });

  // A yen price is whole yen, and a dinar's thousandths: costed as hundredths, one was 100 times too low.
  it("reads a price in its currency's own smallest unit", () => {
    expect(landedUnitCosts([{ unitPrice: 1050, received: 1 }], { currency: "USD", micro: 83_250_000 }, 0)).toEqual([
      87_413,
    ]);
    expect(landedUnitCosts([{ unitPrice: 100, received: 1 }], { currency: "JPY", micro: 560_000 }, 0)).toEqual([5600]);
    expect(landedUnitCosts([{ unitPrice: 1000, received: 1 }], { currency: "KWD", micro: 270_000_000 }, 0)).toEqual([
      27_000,
    ]);
  });
});

const RUPEES = { currency: "INR", micro: 1_000_000 };
