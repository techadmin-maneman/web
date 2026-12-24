// Purchase orders (src/routes/ops/purchasing.ts, src/domain/purchasing/purchase-orders.ts;
// docs/decisions/0166-purchase-orders.md). NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: an order is drafted from an active supplier's list at its prices, at least its minimum of each; it
// needs two approvers, never the same one twice, unless it is in rupees and worth no more than the amount ops set; and
// it is marked sent, or cancelled with why, once. The list says when it is not every order there is. An item with no
// price yet is refused on an order. An order names where it is delivered: the warehouse, or a hub or stockroom with a
// delivery address; once approved, only one who may approve it changes that, and a city login sees only the orders
// delivered to its places.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { needsSecondApproval } from "../../../src/policy/purchasing.ts";
import { draftOrder } from "../../../src/domain/purchasing/order-drafts.ts";
import { moveDelivery, ORDERS_SHOWN } from "../../../src/domain/purchasing/purchase-orders.ts";
import { changePlace } from "../../../src/domain/inventory/stock-places.ts";
import { A_NUMBER, markDatabase, request } from "../helpers.ts";
import { working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

let job: Working;
let supplier: string;

interface Orders {
  more: boolean;
  orders: {
    id: string;
    number: number;
    supplier_id: string;
    state: string;
    total: number;
    currency: string;
    approved_by: string | null;
    second_approved_by: string | null;
    cancel_reason: string | null;
    needs_second_approval: boolean;
    lines: {
      consumable_code: string;
      quantity: number;
      unit_price: number;
      their_code: string | null;
      pack_size: number | null;
    }[];
    delivery_place_id: string;
  }[];
  suppliers: { id: string; items: unknown[] }[];
  delivery_places: { id: string; kind: string; delivery_address: string | null }[];
  consumables: { code: string; sku_cost: number | null }[];
}

const fieldsOf = async (res: Response) => (await res.json<{ error: { code: string; fields?: string[] } }>()).error;
const draft = (lines: { consumable_code: string; quantity: number }[], to = supplier) =>
  job.opsPost("/api/purchase-orders", { supplier_id: to, lines, expected_on: "2026-10-15", note: null });
const firstOrder = async (res: Response) => (await res.json<Orders>()).orders[0];

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  await job.opsPost("/api/consumables", { name: "Tape strips", unit: "strip", sku_cost: 1200 });
  const added = await job.opsPost("/api/suppliers", {
    name: "Kesh Supplies",
    gstin: null,
    country: "IN",
    currency: "INR",
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 15,
    warranty_days: 0,
  });
  supplier = (await added.json<{ suppliers: { id: string }[] }>()).suppliers[0]?.id ?? "";
  await job.opsPost(`/api/suppliers/${supplier}/items`, {
    consumable_code: "solvent",
    their_code: null,
    unit_price: 4500,
    pack_size: 12,
    minimum_order: 24,
    lead_time_days: 7,
  });
});

describe("drafting an order", () => {
  it("takes each line at the supplier's price, and refuses one it does not list or below its minimum", async () => {
    const drafted = await draft([{ consumable_code: "solvent", quantity: 48 }]);
    expect(drafted.status).toBe(200);
    expect(await firstOrder(drafted)).toMatchObject({
      number: A_NUMBER,
      state: "drafted",
      currency: "INR",
      total: 216_000,
      lines: [{ consumable_code: "solvent", quantity: 48, unit_price: 4500 }],
    });
    expect((await fieldsOf(await draft([{ consumable_code: "tape_strips", quantity: 50 }]))).fields).toEqual([
      "lines.0",
    ]);
    expect((await fieldsOf(await draft([{ consumable_code: "solvent", quantity: 12 }]))).fields).toEqual(["lines.0"]);
    const twice = [
      { consumable_code: "solvent", quantity: 24 },
      { consumable_code: "solvent", quantity: 24 },
    ];
    expect((await fieldsOf(await draft(twice))).fields).toEqual(["lines"]);
    await job.opsPost(`/api/suppliers/${supplier}/retire`);
    expect((await fieldsOf(await draft([{ consumable_code: "solvent", quantity: 24 }]))).fields).toEqual([
      "supplier_id",
    ]);
  });
});

describe("ordered from the list of what to order", () => {
  const LISTED = "2026-09-21T06:00:00.000Z";
  const orderAs = (app: Working["ops"], change: object = {}) =>
    post(app, "/api/purchase-orders", {
      supplier_id: supplier,
      lines: [{ consumable_code: "solvent", quantity: 24 }],
      expected_on: null,
      note: null,
      ...change,
    });

  it("is refused once somebody else has ordered the place the item since, whoever presses first", async () => {
    await job.opsPost(`/api/suppliers/${supplier}/items`, {
      consumable_code: "tape_strips",
      their_code: null,
      unit_price: 1200,
      pack_size: 1,
      minimum_order: 1,
      lead_time_days: 7,
    });
    await listStaff("asha@maneman.in", ["supply_chain:act:national"]);
    await listStaff("neha@maneman.in", ["supply_chain:act:national"]);
    await enforce();
    const [asha, neha] = [opsAs(person("asha@maneman.in")), opsAs(person("neha@maneman.in"))];
    const both = await Promise.all([asha, neha].map((app) => orderAs(app, { listed_at: LISTED })));
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const lost = both.find(({ status }) => status === 409);
    expect(lost === undefined ? null : (await fieldsOf(lost)).code).toBe("already_sent");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first("n")).toBe(1);

    const [first, second] = both[0]?.status === 200 ? [asha, neha] : [neha, asha];
    const tape = { listed_at: LISTED, lines: [{ consumable_code: "tape_strips", quantity: 1 }] };
    expect((await orderAs(second, tape)).status).toBe(200);
    // Nor from the same person's other screen; the press that ordered it may order more. One who lists nothing, or read
    // the list since, is not held back, nor is one after a cancelling.
    expect((await fieldsOf(await orderAs(first, { listed_at: LISTED }))).code).toBe("already_sent");
    expect((await orderAs(first, { listed_at: LISTED, sent_with: 1 })).status).toBe(200);
    expect((await orderAs(first, { listed_at: "2026-09-21T06:30:00.001Z" })).status).toBe(200);
    expect((await orderAs(second)).status).toBe(200);
    await env.DB.prepare("UPDATE purchase_orders SET state = 'cancelled'").run();
    expect((await orderAs(second, { listed_at: LISTED })).status).toBe(200);
  });

  it("is answered as drafted where the orders cannot be read after it, and drafted once if pressed again", async () => {
    const unread = new Proxy(env.DB, {
      get: (db, name) => {
        if (name !== "prepare") return (Reflect.get(db, name) as () => unknown).bind(db);
        return (sql: string) => {
          if (sql.includes("COALESCE(sku_cost_paise")) throw new Error("D1_ERROR: Network connection lost.");
          return db.prepare(sql);
        };
      },
    });
    const ordered = {
      supplier_id: supplier,
      lines: [{ consumable_code: "solvent", quantity: 24 }],
      expected_on: null,
      note: null,
    };
    const headers = { "Content-Type": "application/json", Origin: "https://maneman.test" };
    const press = async () => {
      const init = {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": "press-0000002" },
        body: JSON.stringify(ordered),
      };
      const answer = await request(job.ops, "/api/purchase-orders", init, { DB: unread });
      return [answer.status, await answer.text()];
    };
    expect(await press()).toEqual([204, ""]);
    // The answer lost, the console sends the press again under its key.
    expect(await press()).toEqual([204, ""]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first("n")).toBe(1);
  });
});

describe("an order in SKUs, with GST", () => {
  const ITEM = { consumable_code: "solvent", their_code: null, unit_price: 65_000, lead_time_days: 7 };
  const listed = () =>
    job.opsPost(`/api/suppliers/${supplier}/items`, { ...ITEM, pack_size: 1, minimum_order: 1, gst_percent: 18 });
  const registered = (gstin: string | null, currency = "INR") =>
    job.opsPost(`/api/suppliers/${supplier}`, {
      name: "Kesh Supplies",
      gstin,
      country: "IN",
      currency,
      contact_name: null,
      contact_phone: null,
      contact_email: null,
      payment_terms_days: 15,
      warranty_days: 0,
    });

  it("keeps the size and the GST it was drafted at, and its total takes the GST", async () => {
    await env.DB.prepare("UPDATE consumables SET sku = 'bottle', sku_size = 250 WHERE code = 'solvent'").run();
    await registered("07AABCK1234M1Z5");
    await listed();
    const drafted = await firstOrder(await draft([{ consumable_code: "solvent", quantity: 3 }]));
    const line = { quantity: 3, sku_size: 250, unit_price: 65_000, gst_percent: 18 };
    expect(drafted).toMatchObject({ gst: 35_100, total: 230_100, lines: [line] });

    await job.opsPost(`/api/suppliers/${supplier}/items`, { ...ITEM, pack_size: 1, minimum_order: 1, gst_percent: 5 });
    const { orders } = await (await request(job.ops, "/api/purchase-orders")).json<Orders>();
    expect(orders[0]).toMatchObject({ total: 230_100, lines: [line] });
  });

  it("carries no GST from a supplier without a GSTIN", async () => {
    await listed();
    const drafted = await firstOrder(await draft([{ consumable_code: "solvent", quantity: 3 }]));
    expect(drafted).toMatchObject({ gst: 0, total: 195_000, lines: [{ gst_percent: 0 }] });
  });

  it("carries no GST from a supplier invoicing in another currency", async () => {
    await registered("07AABCK1234M1Z5", "USD");
    await listed();
    const drafted = await firstOrder(await draft([{ consumable_code: "solvent", quantity: 3 }]));
    expect(drafted).toMatchObject({ gst: 0, lines: [{ gst_percent: 0 }] });
  });

  it("needs a second approver where the GST takes it over the amount ops set", async () => {
    await registered("07AABCK1234M1Z5");
    await listed();
    await job.opsPost("/api/settings/po_second_approval_above_rupees", { value: 2000 });
    const drafted = await firstOrder(await draft([{ consumable_code: "solvent", quantity: 3 }]));
    expect(drafted).toMatchObject({ needs_second_approval: true });
  });
});

describe("approving an order", () => {
  it("needs one approver for an order of Rs. 50,000 or less until ops set their own amount", async () => {
    const id = (await firstOrder(await draft([{ consumable_code: "solvent", quantity: 48 }])))?.id ?? "";
    const approved = await job.opsPost(`/api/purchase-orders/${id}/approve`);
    expect(await firstOrder(approved)).toMatchObject({ state: "approved", needs_second_approval: false });
  });

  it("needs two different approvers for an order above the amount ops set, never the same one twice", async () => {
    await job.opsPost("/api/settings/po_second_approval_above_rupees", { value: 1000 });
    const id = (await firstOrder(await draft([{ consumable_code: "solvent", quantity: 48 }])))?.id ?? "";
    const once = await job.opsPost(`/api/purchase-orders/${id}/approve`);
    expect(await firstOrder(once)).toMatchObject({ state: "drafted", approved_by: "ops@localhost" });
    const again = await job.opsPost(`/api/purchase-orders/${id}/approve`);
    expect((await fieldsOf(again)).code).toBe("same_approver");

    // Another manager approved first; this one gives the second approval.
    await env.DB.prepare("UPDATE purchase_orders SET approved_by = 'first@maneman.in' WHERE id = ?1").bind(id).run();
    const second = await job.opsPost(`/api/purchase-orders/${id}/approve`);
    expect(await firstOrder(second)).toMatchObject({ state: "approved", second_approved_by: "ops@localhost" });
  });

  // PO 717780 was drafted and approved by the same identity, and sent, with no one else looking.
  it("needs a second approver for an order its drafter approves, where ops set it so", async () => {
    const small = () => draft([{ consumable_code: "solvent", quantity: 24 }]);
    const alone = (await firstOrder(await small()))?.id ?? "";
    const once = await job.opsPost(`/api/purchase-orders/${alone}/approve`);
    expect(await firstOrder(once)).toMatchObject({ state: "approved", needs_second_approval: false });

    await job.opsPost("/api/settings/po_own_approval", { value: { drafter: "second" } });
    // One its drafter approved before the setting changed owes nothing more.
    const listed = await (await request(job.ops, "/api/purchase-orders")).json<Orders>();
    expect(listed.orders.find((each) => each.id === alone)).toMatchObject({
      state: "approved",
      needs_second_approval: false,
    });
    const id = (await firstOrder(await small()))?.id ?? "";
    const first = await job.opsPost(`/api/purchase-orders/${id}/approve`);
    expect(await firstOrder(first)).toMatchObject({ state: "drafted", needs_second_approval: true });
    expect((await fieldsOf(await job.opsPost(`/api/purchase-orders/${id}/approve`))).code).toBe("same_approver");
  });

  it("needs one approver for an order in rupees worth no more than the amount ops set", async () => {
    await job.opsPost("/api/settings/po_second_approval_above_rupees", { value: 5000 });
    const small = (await firstOrder(await draft([{ consumable_code: "solvent", quantity: 24 }])))?.id ?? "";
    const approved = await job.opsPost(`/api/purchase-orders/${small}/approve`);
    expect(await firstOrder(approved)).toMatchObject({ state: "approved", needs_second_approval: false });
  });

  it("needs two for an order in a currency with no rate set, whatever it is worth", () => {
    expect(needsSecondApproval({ currency: "USD", total: 100 }, 1_000_000)).toBe(true);
    expect(needsSecondApproval({ currency: "INR", total: 500_000 }, 5000)).toBe(false);
    expect(needsSecondApproval({ currency: "INR", total: 500_001 }, 5000)).toBe(true);
  });

  it("judges an order in another currency in rupees, at the rate ops set for it", () => {
    const rates = { default: 0, USD: 84 };
    // USD 140.00 at Rs. 84 is Rs. 11,760.
    expect(needsSecondApproval({ currency: "USD", total: 14_000 }, 50_000, rates)).toBe(false);
    expect(needsSecondApproval({ currency: "USD", total: 14_000 }, 10_000, rates)).toBe(true);
    expect(needsSecondApproval({ currency: "CNY", total: 14_000 }, 50_000, rates)).toBe(true);
  });

  // A yen total is whole yen: read as hundredths, a JPY 200,000 order came to Rs. 1,120 and went out on one approval.
  it("reads a total in its currency's own smallest unit", () => {
    const rates = { default: 0, JPY: 0.56 };
    expect(needsSecondApproval({ currency: "JPY", total: 200_000 }, 100_000, rates)).toBe(true);
    expect(needsSecondApproval({ currency: "JPY", total: 200_000 }, 120_000, rates)).toBe(false);
  });
});

describe("an approved order", () => {
  it("is marked sent, or cancelled with why, once", async () => {
    await job.opsPost("/api/settings/po_second_approval_above_rupees", { value: 100_000 });
    const id = (await firstOrder(await draft([{ consumable_code: "solvent", quantity: 24 }])))?.id ?? "";
    expect((await fieldsOf(await job.opsPost(`/api/purchase-orders/${id}/send`))).code).toBe("order_state");
    await job.opsPost(`/api/purchase-orders/${id}/approve`);
    expect(await firstOrder(await job.opsPost(`/api/purchase-orders/${id}/send`))).toMatchObject({ state: "sent" });
    const cancelled = await job.opsPost(`/api/purchase-orders/${id}/cancel`, { reason: "Supplier out of stock" });
    expect(await firstOrder(cancelled)).toMatchObject({ state: "cancelled", cancel_reason: "Supplier out of stock" });
    const again = await job.opsPost(`/api/purchase-orders/${id}/cancel`, { reason: "Twice" });
    expect((await fieldsOf(again)).code).toBe("order_state");
    expect((await job.opsPost("/api/purchase-orders/nothing/send")).status).toBe(404);
    const audited = await env.DB.prepare(
      "SELECT action FROM audit_log WHERE action LIKE 'purchase_order.%' ORDER BY rowid",
    ).all<{ action: string }>();
    expect(audited.results.map((row) => row.action)).toEqual([
      "purchase_order.draft",
      "purchase_order.approve",
      "purchase_order.send",
      "purchase_order.cancel",
    ]);
  });
});

describe("the list of orders", () => {
  it("says when there are more than it shows, the open ones always first", async () => {
    await draft([{ consumable_code: "solvent", quantity: 24 }]);
    const received = (from: number, to: number) =>
      env.DB.prepare(
        `WITH RECURSIVE each(n) AS (SELECT ?1 UNION ALL SELECT n + 1 FROM each WHERE n < ?2)
         INSERT INTO purchase_orders (id, number, supplier_id, currency, state, drafted_by, drafted_at, updated_at)
         SELECT 'many-' || n, 9000 + n, ?3, 'INR', 'received', 'ops@localhost', '2026-09-22T06:00:00.000Z',
           '2026-09-22T06:00:00.000Z' FROM each`,
      )
        .bind(from, to, supplier)
        .run();
    const read = async () => (await request(job.ops, "/api/purchase-orders")).json<Orders>();

    await received(1, ORDERS_SHOWN - 1);
    const whole = await read();
    expect(whole.orders).toHaveLength(ORDERS_SHOWN);
    expect(whole.more).toBe(false);

    await received(ORDERS_SHOWN, ORDERS_SHOWN);
    const cut = await read();
    expect(cut.orders).toHaveLength(ORDERS_SHOWN);
    expect(cut.more).toBe(true);
    expect(cut.orders[0]?.state).toBe("drafted");

    // The one left out is still read where a link names it, alone.
    const listed = new Set(cut.orders.map((order) => order.id));
    const all = await env.DB.prepare("SELECT id FROM purchase_orders").all<{ id: string }>();
    const left = all.results.map((each) => each.id).filter((id) => !listed.has(id));
    expect(left).toHaveLength(1);
    const one = await (await request(job.ops, `/api/purchase-orders?id=${left[0] ?? ""}`)).json<Orders>();
    expect(one.orders.map((order) => order.id)).toEqual(left);
    expect(one.more).toBe(false);
  });

  it("lists one supplier's orders alone where the supplier is named", async () => {
    const other = await job.opsPost("/api/suppliers", {
      name: "Hairline Supplies",
      gstin: null,
      country: "IN",
      currency: "INR",
      contact_name: null,
      contact_phone: null,
      contact_email: null,
      payment_terms_days: 30,
      warranty_days: 0,
    });
    const hairline =
      (await other.json<{ suppliers: { id: string; name: string }[] }>()).suppliers.find(
        (each) => each.name === "Hairline Supplies",
      )?.id ?? "";
    await job.opsPost(`/api/suppliers/${hairline}/items`, {
      consumable_code: "solvent",
      their_code: null,
      unit_price: 4000,
      pack_size: 1,
      minimum_order: 1,
      lead_time_days: 5,
    });
    await draft([{ consumable_code: "solvent", quantity: 24 }]);
    await draft([{ consumable_code: "solvent", quantity: 2 }], hairline);
    const read = async (path: string) => (await request(job.ops, path)).json<Orders>();

    expect((await read("/api/purchase-orders")).orders).toHaveLength(2);
    const theirs = await read(`/api/purchase-orders?supplier=${hairline}`);
    expect(theirs.orders.map((order) => order.supplier_id)).toEqual([hairline]);
    expect((await read("/api/purchase-orders?supplier=none-such")).orders).toEqual([]);
  });
});

describe("the letterhead a printed order carries", () => {
  const LETTERHEAD = { legal_name: "Mane Man Private Limited", gstin: null, deliver_to: "Sector 37" };

  it("is none until set, then is the one row each change replaces, the CIN and GSTIN taken in capitals", async () => {
    const read = async () =>
      (await (await request(job.ops, "/api/purchase-orders")).json<{ letterhead: unknown }>()).letterhead;
    expect(await read()).toBeNull();

    expect((await job.opsPost("/api/purchase-orders/letterhead", LETTERHEAD)).status).toBe(200);
    expect(await read()).toEqual({ ...LETTERHEAD, registered_office: null, cin: null });
    const again = {
      ...LETTERHEAD,
      registered_office: "Plot 12, Okhla Phase II\nNew Delhi 110020",
      cin: "u74999dl2026ptc123456",
      gstin: "06aabcm1234a1z5",
      deliver_to: "Warehouse 4, Sector 37\nGurgaon 122001",
    };
    expect((await job.opsPost("/api/purchase-orders/letterhead", again)).status).toBe(200);
    expect(await read()).toEqual({ ...again, cin: "U74999DL2026PTC123456", gstin: "06AABCM1234A1Z5" });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM po_letterhead").first("n")).toBe(1);
    const audited = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?1")
      .bind("purchase_order.letterhead_set")
      .first("n");
    expect(audited).toBe(2);
  });

  it("refuses a GSTIN or a CIN that is not one, and an empty address", async () => {
    const refused = await job.opsPost("/api/purchase-orders/letterhead", {
      ...LETTERHEAD,
      cin: "U123",
      gstin: "123",
      deliver_to: "",
    });
    expect(refused.status).toBe(400);
    expect((await fieldsOf(refused)).fields).toEqual(expect.arrayContaining(["cin", "gstin", "deliver_to"]));
  });
});

describe("an item with no price yet", () => {
  it("is refused on an order, its line named", async () => {
    await job.opsPost(`/api/suppliers/${supplier}/items/add`, { consumable_codes: ["tape_strips"] });
    const lines = [
      { consumable_code: "solvent", quantity: 24 },
      { consumable_code: "tape_strips", quantity: 5 },
    ];
    const refused = await fieldsOf(await draft(lines));
    expect(refused).toMatchObject({ code: "invalid_request", fields: ["lines.1.unit_price"] });
  });
});

describe("where an order is delivered", () => {
  const ROOM_ADDRESS = "Unit 4, Sector 44\nGurgaon 122003";
  let room: string;

  const ordered = (place: string) =>
    job.opsPost("/api/purchase-orders", {
      supplier_id: supplier,
      lines: [{ consumable_code: "solvent", quantity: 24 }],
      expected_on: null,
      note: null,
      delivery_place_id: place,
    });
  const addressed = (address: string | null) => job.opsPost(`/api/stock/places/${room}`, { delivery_address: address });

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
  });

  /** The database, with `first` run just before each batch: another login's write landing between read and write. */
  const racedBy = (first: () => Promise<unknown>) =>
    new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          await first();
          return db.batch(statements);
        };
      },
    });
  const WRITTEN = { actor: { kind: "staff", id: "ops@localhost" }, requestId: "race", now: new Date() } as const;
  const orderCount = async () => env.DB.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first<number>("n");

  it("takes no order to a place emptied of its address after it was read, and moves none to one closed so", async () => {
    await addressed(ROOM_ADDRESS);
    const emptied = racedBy(() =>
      env.DB.prepare("UPDATE stock_places SET delivery_address = NULL WHERE id = ?1").bind(room).run(),
    );
    const before = await orderCount();
    const line = { code: "solvent", quantity: 24 };
    const asked = { supplierId: supplier, lines: [line], expectedOn: null, note: null, deliveryPlaceId: room };
    expect(await draftOrder(emptied, asked, WRITTEN)).toEqual({
      ok: false,
      code: "invalid_request",
      fields: ["delivery_place_id"],
    });
    expect(await orderCount()).toBe(before);

    await addressed(ROOM_ADDRESS);
    const id = (await firstOrder(await draft([{ consumable_code: "solvent", quantity: 24 }])))?.id ?? "";
    const closed = racedBy(() => env.DB.prepare("UPDATE stock_places SET active = 0 WHERE id = ?1").bind(room).run());
    const move = { id, placeId: room, afterApproval: false };
    expect(await moveDelivery(closed, move, WRITTEN)).toEqual({
      ok: false,
      code: "invalid_request",
      fields: ["delivery_place_id"],
    });
    const stored = await env.DB.prepare("SELECT delivery_place_id FROM purchase_orders WHERE id = ?1").bind(id).first();
    expect(stored).toEqual({ delivery_place_id: "central" });
  });

  it("keeps a place's address when an order is drafted to it after the removal read none waiting", async () => {
    await addressed(ROOM_ADDRESS);
    const drafted = racedBy(() => ordered(room));
    expect(await changePlace(drafted, room, { deliveryAddress: null }, WRITTEN)).toEqual({
      ok: false,
      code: "invalid_request",
      fields: ["delivery_address"],
    });
    const kept = await env.DB.prepare("SELECT delivery_address, active FROM stock_places WHERE id = ?1")
      .bind(room)
      .first();
    expect(kept).toEqual({ delivery_address: ROOM_ADDRESS, active: 1 });
  });

  it("is the warehouse unless named, and a stockroom only once it has a delivery address", async () => {
    expect((await firstOrder(await draft([{ consumable_code: "solvent", quantity: 24 }])))?.delivery_place_id).toBe(
      "central",
    );
    expect((await fieldsOf(await ordered(room))).fields).toEqual(["delivery_place_id"]);
    expect((await fieldsOf(await ordered("nowhere"))).fields).toEqual(["delivery_place_id"]);

    expect((await addressed(ROOM_ADDRESS)).status).toBe(200);
    const drafted = await ordered(room);
    expect(drafted.status).toBe(200);
    const answer = await drafted.json<Orders>();
    expect(answer.orders.find((order) => order.delivery_place_id === room)).toBeDefined();
    expect(answer.delivery_places).toContainEqual(
      expect.objectContaining({ id: room, kind: "stockroom", delivery_address: ROOM_ADDRESS }),
    );
  });

  it("keeps a place an open order awaits open and addressed", async () => {
    await addressed(ROOM_ADDRESS);
    await ordered(room);
    expect((await addressed(null)).status).toBe(400);
    const closing = await job.opsPost(`/api/stock/places/${room}`, { active: false });
    expect((await fieldsOf(closing)).fields).toEqual(["active", "awaited"]);
  });

  it("keeps a place open when an order is drafted to it after the close read none waiting", async () => {
    await addressed(ROOM_ADDRESS);
    const drafted = racedBy(() => ordered(room));
    expect(await changePlace(drafted, room, { active: false }, WRITTEN)).toEqual({
      ok: false,
      code: "invalid_request",
      fields: ["active", "awaited"],
    });
    const kept = await env.DB.prepare("SELECT active FROM stock_places WHERE id = ?1").bind(room).first();
    expect(kept).toEqual({ active: 1 });
  });

  it("is kept open while a transfer is on its way there, one sent since the close read none included", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    const sent = () =>
      job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: room });
    const refused = { ok: false, code: "invalid_request", fields: ["active", "in_transit"] };
    expect(await changePlace(racedBy(sent), room, { active: false }, WRITTEN)).toEqual(refused);
    expect(await changePlace(env.DB, room, { active: false }, WRITTEN)).toEqual(refused);
    // Renamed or given its address, it stays as open as it was; sent back, nothing is coming and it closes.
    expect((await addressed(ROOM_ADDRESS)).status).toBe(200);
    expect((await addressed(null)).status).toBe(200);
    const transfer = await env.DB.prepare("SELECT id FROM stock_transfers WHERE to_place = ?1").bind(room).first("id");
    expect((await job.opsPost(`/api/stock/transfers/${String(transfer)}/send-back`, {})).status).toBe(200);
    expect(await changePlace(env.DB, room, { active: false }, WRITTEN)).toMatchObject({ ok: true });
  });

  it("changes before approval by whoever drafts, after it only by one who approves, and never once cancelled", async () => {
    await addressed(ROOM_ADDRESS);
    const id = (await firstOrder(await draft([{ consumable_code: "solvent", quantity: 24 }])))?.id ?? "";
    await listStaff("buyer@maneman.test", ["supply_chain:act:national"]);
    await listStaff("head@maneman.test", ["supply_chain:manage:national"]);
    await enforce();
    const buyer = opsAs(person("buyer@maneman.test"));
    const head = opsAs(person("head@maneman.test"));
    const placeOf = async (res: Response) =>
      (await res.json<Orders>()).orders.find((order) => order.id === id)?.delivery_place_id;

    expect(await placeOf(await post(buyer, `/api/purchase-orders/${id}/place`, { delivery_place_id: room }))).toBe(
      room,
    );
    expect((await post(head, `/api/purchase-orders/${id}/approve`, {})).status).toBe(200);
    const late = await post(buyer, `/api/purchase-orders/${id}/place`, { delivery_place_id: "central" });
    expect(late.status).toBe(403);
    expect((await fieldsOf(late)).code).toBe("not_permitted");
    expect(await placeOf(await post(head, `/api/purchase-orders/${id}/place`, { delivery_place_id: "central" }))).toBe(
      "central",
    );
    const moves = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'purchase_order.deliver_to'",
    ).first<number>("n");
    expect(moves).toBe(2);

    await post(head, `/api/purchase-orders/${id}/cancel`, { reason: "Ordered twice" });
    const cancelled = await post(head, `/api/purchase-orders/${id}/place`, { delivery_place_id: room });
    expect((await fieldsOf(cancelled)).code).toBe("order_state");
    // The order is past moving for one who may not approve it too, so that is what they are told.
    const past = await post(buyer, `/api/purchase-orders/${id}/place`, { delivery_place_id: room });
    expect([past.status, (await fieldsOf(past)).code]).toEqual([409, "order_state"]);
  });

  it("are shown to a city login only for its own places, the suppliers of those orders without their lists", async () => {
    await addressed(ROOM_ADDRESS);
    await draft([{ consumable_code: "solvent", quantity: 24 }]);
    await ordered(room);
    await listStaff("ops.gurgaon@maneman.test", ["supply_chain:view:city:Gurgaon"]);
    await enforce();
    const answer = await (
      await request(opsAs(person("ops.gurgaon@maneman.test")), "/api/purchase-orders")
    ).json<Orders>();
    expect(answer.orders.map((order) => order.delivery_place_id)).toEqual([room]);
    expect(answer.suppliers).toEqual([expect.objectContaining({ id: supplier, items: [] })]);
    expect(answer.delivery_places.map((place) => place.id)).toEqual([room]);
    // Our costs stay with those who read every place; a city login reads only its own orders' items, without them.
    expect(answer.consumables).toEqual([expect.objectContaining({ code: "solvent", sku_cost: null })]);
    const national = await (await request(job.ops, "/api/purchase-orders")).json<Orders>();
    expect(national.consumables.map((each) => [each.code, typeof each.sku_cost])).toEqual([
      ["solvent", "number"],
      ["tape_strips", "number"],
    ]);
  });

  it("carry each line's own code and pack size of the supplier's for the print, to a city login too", async () => {
    await addressed(ROOM_ADDRESS);
    await job.opsPost(`/api/suppliers/${supplier}/items`, {
      consumable_code: "solvent",
      their_code: "KS-SOL-500",
      unit_price: 4500,
      pack_size: 12,
      minimum_order: 24,
      lead_time_days: 7,
    });
    await ordered(room);
    await listStaff("ops.gurgaon@maneman.test", ["supply_chain:view:city:Gurgaon"]);
    await enforce();
    const asked = await request(opsAs(person("ops.gurgaon@maneman.test")), "/api/purchase-orders");
    const answer = await asked.json<Orders>();
    expect(answer.orders[0]?.lines).toEqual([
      expect.objectContaining({ consumable_code: "solvent", their_code: "KS-SOL-500", pack_size: 12 }),
    ]);
    expect(answer.suppliers).toEqual([expect.objectContaining({ id: supplier, items: [] })]);
  });

  it("name the places a login acts at, so one who views everywhere is offered Receive only at its own", async () => {
    await addressed(ROOM_ADDRESS);
    await listStaff("head@maneman.in", ["supply_chain:view:national", "supply_chain:act:city:Gurgaon"]);
    await enforce();
    const answer = await (
      await request(opsAs(person("head@maneman.in")), "/api/purchase-orders")
    ).json<Orders & { acts_at: string[] | null }>();
    expect(answer.acts_at).toEqual([room]);
    expect((await (await request(job.ops, "/api/purchase-orders")).json<{ acts_at: unknown }>()).acts_at).toBeNull();
  });
});
