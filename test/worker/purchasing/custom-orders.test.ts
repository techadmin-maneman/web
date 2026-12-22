// Custom orders (src/routes/ops/custom-orders.ts, src/domain/purchasing/custom-orders.ts,
// src/domain/money/custom-order-links.ts, src/domain/purchasing/custom-order-po.ts; docs/decisions/0174-custom-orders.md).
// NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: a custom order is raised to the client's profile and its whole price asked by a payment link; once
// Razorpay says it is paid, the payment is the client's, the order paid, and a purchase order of its own drafted to
// its supplier with the stock code made to its spec, however often Razorpay says so; one not yet paid may be
// cancelled, its link with it; and a profile missing part of the spec, or a retired supplier, is refused.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createStubPayments, type StubPayments } from "../../../src/providers/payments/stub.ts";
import { ProviderError } from "../../../src/providers/provider-error.ts";
import { catchUpWithRazorpay } from "../../../src/domain/money/razorpay-catch-up.ts";
import { exitStatement } from "../../../src/domain/ops/task-exits.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { indiaDate } from "../../../src/lib/india-time.ts";
import { createLogger } from "../../../src/log.ts";
import { draftCustomOrderPo } from "../../../src/domain/purchasing/custom-order-po.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { servedPincode } from "../app/client-profile-fixtures.ts";
import { asClient, signedIn } from "../clients.ts";
import { aHold } from "../fixtures/index.ts";
import { A_NUMBER, captureLogs, deliverRazorpay, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, JOB, PERSON, working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

interface Orders {
  orders: {
    id: string;
    number: number;
    status: string;
    short_url: string | null;
    po_number: number | null;
    piece_at?: string | null;
  }[];
  suppliers: { id: string; name: string }[];
  profile_ready: boolean;
}

let job: Working;
let payments: StubPayments;
let supplier: string;

const orders = async () => (await request(job.ops, `/api/clients/${PERSON}/custom-orders`)).json<Orders>();
const codeOf = async (res: Response) => (await res.json<{ error: { code: string; fields?: string[] } }>()).error;

const raise = (over: Record<string, unknown> = {}) =>
  job.opsPost(`/api/clients/${PERSON}/custom-orders`, {
    supplier_id: supplier,
    supplier_price: 15_000,
    amount: 4_500_000,
    promised_on: "2026-10-20",
    note: null,
    ...over,
  });

/** Razorpay's word that the order's link was paid. */
function linkPaid(link: { id: string; reference_id: string }) {
  return {
    entity: "event",
    event: "payment_link.paid",
    contains: ["payment_link", "order", "payment"],
    payload: {
      payment_link: { entity: { ...link, status: "paid", amount: 4_500_000, amount_paid: 4_500_000 } },
      payment: {
        entity: {
          id: "pay_custom_1",
          entity: "payment",
          amount: 4_500_000,
          currency: "INR",
          status: "captured",
          order_id: "order_custom_1",
          method: "upi",
          contact: "+919810000001",
          notes: [],
          created_at: 1790067435,
        },
      },
    },
  };
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  payments = createStubPayments();
  job = await working("first_fit", { payments });
  await env.DB.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
  const added = await job.opsPost("/api/suppliers", {
    name: "Lumina Hair Co",
    gstin: null,
    country: "CN",
    currency: "USD",
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 30,
    warranty_days: 90,
  });
  supplier = (await added.json<{ suppliers: { id: string }[] }>()).suppliers[0]?.id ?? "";
  await env.DB.prepare(
    `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
       grey_percent, density_percent)
     VALUES ('hp-1', ?1, 'ops@localhost', ?2, 'essential', 7.5, 9, '1B', 30, 120)`,
  )
    .bind(PERSON, NOW.toISOString())
    .run();
});

describe("a custom order", () => {
  it("is raised to the client's profile, and its whole price asked by a link texted to them", async () => {
    expect((await orders()).profile_ready).toBe(true);
    const raised = await raise();
    expect(raised.status).toBe(200);
    const [order] = (await raised.json<Orders>()).orders;
    expect(order).toMatchObject({ number: A_NUMBER, status: "awaiting_payment" });
    // Which the console of the build before still reads.
    expect(order).toHaveProperty("wave", null);
    expect(order?.short_url).toMatch(/^https:\/\/rzp\.io\//);
    expect(payments.made.links).toEqual([
      expect.objectContaining({
        amount: 4_500_000,
        reference: order?.id,
        notes: { custom_order_id: order?.id, person_id: PERSON },
      }),
    ]);
    // On WhatsApp too, under a token of ours (docs/decisions/0300-payment-links-on-whatsapp.md).
    const whatsApp = await env.DB.prepare(
      `SELECT l.amount, l.what, m.kind FROM pay_links l JOIN outbound_messages m ON m.subject_id = l.id
       WHERE l.subject_kind = 'custom_order' AND l.subject_id = ?1`,
    )
      .bind(order?.id ?? "")
      .all<{ amount: number; what: string; kind: string }>();
    expect(whatsApp.results.map((row) => [row.amount, row.kind])).toEqual([[4_500_000, "payment_link"]]);
    expect(whatsApp.results[0]?.what).toMatch(/^custom hair patch, order /);
  });

  // Razorpay made and texted the link: a message we could not queue beside it is ours, and fails nothing.
  it("stands sent, and tells ops of no failure, where its WhatsApp message could not be queued", async () => {
    const logs = captureLogs();
    await env.DB.exec(
      "CREATE TRIGGER no_pay_links BEFORE INSERT ON pay_links BEGIN SELECT RAISE(ABORT, 'pay_links down'); END",
    );
    try {
      const raised = await raise();
      expect(raised.status).toBe(200);
      const [order] = (await raised.json<Orders>()).orders;
      expect(order?.short_url).toMatch(/^https:\/\/rzp\.io\//);
      const sentAt = await env.DB.prepare("SELECT link_sent_at FROM custom_orders WHERE id = ?1")
        .bind(order?.id ?? "")
        .first<string | null>("link_sent_at");
      expect(sentAt).not.toBeNull();
      const alerts = await env.DB.prepare("SELECT COUNT(*) AS n FROM alerts WHERE resolved_at IS NULL").first<number>(
        "n",
      );
      expect(alerts).toBe(0);
      expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "pay_link_not_queued" }));
    } finally {
      await env.DB.exec("DROP TRIGGER no_pay_links");
    }
  });

  // Razorpay made and texted the link, and its answer never came: the next ask is refused for the same reference, and
  // the link found under it is kept, and sent on WhatsApp too (docs/decisions/0300-payment-links-on-whatsapp.md).
  it("keeps the link a try whose answer never came made, and sends it on WhatsApp", async () => {
    const stub = { ...payments };
    let answerLost = true;
    Object.assign(payments, {
      createPaymentLink: async (link: Parameters<StubPayments["createPaymentLink"]>[0]) => {
        const made = await stub.createPaymentLink(link);
        if (!answerLost) return made;
        answerLost = false;
        throw new ProviderError(400, "BAD_REQUEST_ERROR", "reference_id already exists");
      },
    });
    const [order] = (await (await raise()).json<Orders>()).orders;
    expect(order?.short_url).toMatch(/^https:\/\/rzp\.io\//);
    const sent = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM pay_links l JOIN outbound_messages m ON m.subject_id = l.id
       WHERE l.subject_kind = 'custom_order' AND l.subject_id = ?1`,
    )
      .bind(order?.id ?? "")
      .first<number>("n");
    expect(sent).toBe(1);
  });

  it("once paid, is the client's payment and a purchase order of its own, however often Razorpay says so", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const link = {
      id: (await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders").first<string>("razorpay_link_id")) ?? "",
      reference_id: order?.id ?? "",
    };
    for (const eventId of ["evt_custom_1", "evt_custom_2"]) {
      const delivered = await deliverRazorpay(linkPaid(link), { eventId, deps: job.deps });
      expect(delivered.status).toBe(200);
    }

    expect((await orders()).orders[0]).toMatchObject({ status: "paid", po_number: A_NUMBER });
    const payment = await env.DB.prepare("SELECT person_id, amount, status FROM payments").all();
    expect(payment.results).toEqual([{ person_id: PERSON, amount: 4_500_000, status: "captured" }]);
    const lines = await env.DB.prepare(
      `SELECT o.state, o.currency, o.expected_on, l.quantity, l.unit_price, l.custom_order_id, h.density_percent
       FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id JOIN hair_systems h ON h.code = l.consumable_code`,
    ).all();
    expect(lines.results).toEqual([
      {
        state: "drafted",
        currency: "USD",
        expected_on: "2026-10-20",
        quantity: 1,
        unit_price: 15_000,
        custom_order_id: order?.id,
        density_percent: 120,
      },
    ]);
  });

  it("not yet paid, is cancelled with its link; a profile missing part of the spec, or a retired supplier, is refused", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const cancelled = await job.opsPost(`/api/custom-orders/${order?.id ?? ""}/cancel`);
    expect((await cancelled.json<Orders>()).orders[0]?.status).toBe("cancelled");
    expect(payments.made.cancelledLinks).toHaveLength(1);
    expect((await job.opsPost(`/api/custom-orders/${order?.id ?? ""}/cancel`)).status).toBe(409);

    await job.opsPost(`/api/suppliers/${supplier}/retire`);
    expect((await codeOf(await raise())).fields).toEqual(["supplier_id"]);
    await env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product)
       VALUES ('hp-2', ?1, 'ops@localhost', ?2, 'essential')`,
    )
      .bind(PERSON, new Date(NOW.getTime() + 1000).toISOString())
      .run();
    expect((await codeOf(await raise())).fields).toEqual(["profile"]);
    // Said before the form, so nobody fills it in to be refused.
    expect((await orders()).profile_ready).toBe(false);
  });
});

describe("a custom order's money, wherever it goes", () => {
  const linkOf = async (orderId: string) => ({
    id: (await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders").first<string>("razorpay_link_id")) ?? "",
    reference_id: orderId,
  });
  const alertKeys = async () =>
    (
      await env.DB.prepare("SELECT key FROM alerts WHERE resolved_at IS NULL ORDER BY key").all<{ key: string }>()
    ).results.map((row) => row.key);

  it("whose link could not be made, stops asking ops to send it once it is cancelled", async () => {
    const make = payments.createPaymentLink.bind(payments);
    Object.assign(payments, { createPaymentLink: () => Promise.reject(new Error("amount exceeds maximum")) });
    const [order] = (await (await raise()).json<Orders>()).orders;
    const id = order?.id ?? "";
    expect(await alertKeys()).toContain(`custom_order_link:${id}`);

    Object.assign(payments, { createPaymentLink: make });
    await job.opsPost(`/api/custom-orders/${id}/cancel`);
    expect(await alertKeys()).not.toContain(`custom_order_link:${id}`);
  });

  it("paid on its link after it was cancelled, is ops' to give back, and orders nothing", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const id = order?.id ?? "";
    await job.opsPost(`/api/custom-orders/${id}/cancel`);
    expect((await deliverRazorpay(linkPaid(await linkOf(id)), { deps: job.deps })).status).toBe(200);

    expect((await orders()).orders[0]?.status).toBe("cancelled");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first<number>("n")).toBe(0);
    expect(await alertKeys()).toContain("custom_order_payment_stranded:pay_custom_1");
  });

  it("paid, is ordered at the highest GST its supplier lists, and none from one who charges none", async () => {
    const at = NOW.toISOString();
    for (const name of ["Solvent", "Tape"]) await job.opsPost("/api/consumables", { name, unit: "ml", sku_cost: 50 });
    const listing = env.DB.prepare(
      `INSERT INTO supplier_items (supplier_id, consumable_code, unit_price, pack_size, minimum_order, lead_time_days,
         gst_percent, updated_at) VALUES (?1, ?2, 100, 1, 1, 7, ?3, ?4)`,
    );
    await env.DB.batch([listing.bind(supplier, "solvent", 18, at), listing.bind(supplier, "tape", 5, at)]);
    const ordered = async (gstin: string | null) => {
      await env.DB.prepare("UPDATE suppliers SET country = 'IN', currency = 'INR', gstin = ?1").bind(gstin).run();
      const [order] = (await (await raise()).json<Orders>()).orders;
      const id = order?.id ?? "";
      await env.DB.prepare("UPDATE custom_orders SET state = 'paid', paid_at = ?2 WHERE id = ?1").bind(id, at).run();
      await draftCustomOrderPo(env.DB, id, {
        actor: { kind: "system", id: "custom-order" },
        requestId: "gst",
        now: NOW,
      });
      return env.DB.prepare("SELECT gst_percent FROM po_lines WHERE custom_order_id = ?1")
        .bind(id)
        .first<number>("gst_percent");
    };
    expect(await ordered("07AABCK1234M1Z5")).toBe(18);
    expect(await ordered(null)).toBe(0);
  });

  it("paid, is drafted once however many tries race to draft it, its new stock code added once", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const id = order?.id ?? "";
    await env.DB.prepare("UPDATE custom_orders SET state = 'paid', paid_at = ?2 WHERE id = ?1")
      .bind(id, NOW.toISOString())
      .run();
    const written = { actor: { kind: "system", id: "custom-order" }, requestId: "race", now: NOW } as const;
    const count = (table: "hair_systems" | "consumables") =>
      env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n");
    const before = { hairSystems: await count("hair_systems"), consumables: await count("consumables") };
    const drafted = await Promise.all([
      draftCustomOrderPo(env.DB, id, written),
      draftCustomOrderPo(env.DB, id, written),
    ]);
    expect(drafted).toEqual([true, true]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first<number>("n")).toBe(1);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM po_lines").first<number>("n")).toBe(1);
    expect({ hairSystems: await count("hair_systems"), consumables: await count("consumables") }).toEqual({
      hairSystems: (before.hairSystems ?? 0) + 1,
      consumables: (before.consumables ?? 0) + 1,
    });
  });

  it("paid, drafts nothing where it is cancelled while its stock code is found", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const id = order?.id ?? "";
    await env.DB.prepare("UPDATE custom_orders SET state = 'paid', paid_at = ?2 WHERE id = ?1")
      .bind(id, NOW.toISOString())
      .run();
    // Ops cancel it the moment before the draft's writes land.
    const cancelledFirst: D1Database = Object.assign(Object.create(env.DB) as D1Database, {
      batch: async (statements: D1PreparedStatement[]) => {
        await env.DB.prepare("UPDATE custom_orders SET state = 'cancelled' WHERE id = ?1").bind(id).run();
        return env.DB.batch(statements);
      },
    });
    const written = { actor: { kind: "system", id: "custom-order" }, requestId: "cancelled", now: NOW } as const;
    expect(await draftCustomOrderPo(cancelledFirst, id, written)).toBe(false);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first<number>("n")).toBe(0);
    expect(await env.DB.prepare("SELECT po_id FROM custom_orders WHERE id = ?1").bind(id).first("po_id")).toBeNull();
  });

  it("paid, tells ops to order its piece by hand where its purchase order could not be drafted", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    // Its hair system is no longer sold, so no stock code can be made to its spec.
    await env.DB.prepare("DELETE FROM services WHERE kind = 'first_fit' AND tier = 'essential'").run();
    const linkId =
      (await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders").first<string>("razorpay_link_id")) ?? "";
    await deliverRazorpay(linkPaid({ id: linkId, reference_id: order?.id ?? "" }), { deps: job.deps });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first<number>("n")).toBe(0);
    const number = `CU-${String(order?.number ?? 0).padStart(4, "0")}`;
    expect(job.deps.alerts).toContainEqual(expect.stringContaining(`custom order ${number}`));
  });

  it("is never stranded by cancelling its purchase order alone", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    await deliverRazorpay(linkPaid(await linkOf(order?.id ?? "")), { deps: job.deps });
    const po = (await env.DB.prepare("SELECT id FROM purchase_orders").first<string>("id")) ?? "";
    const cancelled = await job.opsPost(`/api/purchase-orders/${po}/cancel`, { reason: "Supplier closed" });
    expect(cancelled.status).toBe(409);
    expect((await codeOf(cancelled)).code).toBe("custom_order");
    expect(await env.DB.prepare("SELECT state FROM purchase_orders").first<string>("state")).toBe("drafted");
  });

  it("has its purchase order received at a stockroom, its client named only to who may see them", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    await deliverRazorpay(linkPaid(await linkOf(order?.id ?? "")), { deps: job.deps });
    const po = await env.DB.prepare(
      "SELECT o.id, l.id AS line FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id",
    ).first<{ id: string; line: string }>();
    const path = `/api/purchase-orders/${po?.id ?? ""}`;
    const place = { kind: "stockroom", name: "Gurgaon stockroom", parent_id: "central", city: "Gurgaon" };
    const added = await job.opsPost("/api/stock/places", place);
    const { places } = await added.json<{ places: { id: string; name: string }[] }>();
    const room = places.find((each) => each.name === place.name)?.id ?? "";
    await job.opsPost(`/api/stock/places/${room}`, { delivery_address: "Unit 4, Sector 44\nGurgaon 122003" });
    expect((await job.opsPost(`${path}/place`, { delivery_place_id: room })).status).toBe(200);
    await env.DB.prepare("UPDATE purchase_orders SET state = 'sent'").run();

    // The client's own address is in Gurgaon.
    await servedPincode("122018", "Gurgaon");
    const STOCK = "stock.gurgaon@maneman.test";
    const BOTH = "ops.gurgaon@maneman.test";
    const ELSEWHERE = "head@maneman.test";
    await listStaff(STOCK, ["supply_chain:act:city:Gurgaon"]);
    await listStaff(BOTH, ["supply_chain:act:city:Gurgaon", "clients_care:view:city:Gurgaon"]);
    await listStaff(ELSEWHERE, ["supply_chain:view:national", "clients_care:view:city:Mumbai"]);
    await enforce();
    const client = await env.DB.prepare("SELECT name FROM people WHERE id = ?1").bind(PERSON).first<string>("name");
    const named = { id: order?.id, number: order?.number, person_id: PERSON, person_name: client };
    const unnamed = { ...named, person_id: null, person_name: null };
    const readBy = async (email: string) => {
      const said = await (await request(opsAs(person(email)), "/api/purchase-orders")).text();
      return { said, order: (JSON.parse(said) as { orders: { custom_order: unknown }[] }).orders[0]?.custom_order };
    };
    expect((await readBy(BOTH)).order).toEqual(named);
    for (const email of [STOCK, ELSEWHERE]) {
      const { said, order: read } = await readBy(email);
      expect(read).toEqual(unnamed);
      expect(said).not.toContain(PERSON);
      expect(said).not.toContain(client);
    }
    // Asked for alone, as a link names it, it keeps to the same reach.
    const MUMBAI = "stock.mumbai@maneman.test";
    await listStaff(MUMBAI, ["supply_chain:view:city:Mumbai"]);
    const alone = async (email: string) =>
      (
        await (
          await request(opsAs(person(email)), `/api/purchase-orders?id=${po?.id ?? ""}`)
        ).json<{
          orders: { custom_order: unknown }[];
        }>()
      ).orders.map((each) => each.custom_order);
    expect(await alone(STOCK)).toEqual([unnamed]);
    expect(await alone(MUMBAI)).toEqual([]);

    const line = { po_line_id: po?.line, received: 1, damaged: 0, qc_failed: 0, lot_code: null, expires_on: null };
    const costs = { rupee_rate: 8325, freight_paise: 0, duty_paise: 0, clearing_paise: 0 };
    const receipt = { lines: [line], supplier_invoice: null, ...costs, note: null };
    const received = await post(opsAs(person(STOCK)), `${path}/receipts`, receipt);
    expect(received.status).toBe(200);
    expect(await received.text()).not.toContain(PERSON);
    const units = await env.DB.prepare("SELECT place, custom_order_id FROM stock_units").all();
    expect(units.results).toEqual([{ place: room, custom_order_id: order?.id }]);
  });

  it("paid while Razorpay's word never came, is found by the hourly catch-up and its order drafted", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const link = await linkOf(order?.id ?? "");
    const payment = linkPaid(link).payload.payment.entity;
    payments.linksNow.set(link.id, {
      id: link.id,
      status: "paid",
      reference_id: link.reference_id,
      order_id: "order_custom_1",
    });
    payments.paymentsOn.set("order_custom_1", [payment]);
    const told: string[] = [];
    const deps = {
      payments,
      alertOnce: (alert: { message: string }) => {
        told.push(alert.message);
        return Promise.resolve();
      },
      resolveAlert: () => Promise.resolve(),
      log: createLogger(),
      hashSalt: "salt",
      book: () => Promise.resolve(),
    };
    const found = await catchUpWithRazorpay(
      env.DB,
      deps,
      createCallBudget(10),
      new Date(NOW.getTime() + 2 * 3_600_000),
    );
    expect(found).toBe(1);
    expect((await orders()).orders[0]).toMatchObject({ status: "paid", po_number: A_NUMBER });
    expect(told).toHaveLength(1);
  });
});

describe("a custom order's piece", () => {
  const OTHER = "66666666-6666-4666-8666-666666666661";

  it("arrives reserved to its client: held for them alone, and never offered at another client's fit", async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810066661', 'Asha Verma')",
      ).bind(OTHER, NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
           grey_percent, density_percent)
         VALUES ('hp-other', ?1, 'ops@localhost', ?2, 'essential', 7.5, 9, '1B', 30, 120)`,
      ).bind(OTHER, NOW.toISOString()),
    ]);
    const raised = await job.opsPost(`/api/clients/${OTHER}/custom-orders`, {
      supplier_id: supplier,
      supplier_price: 15_000,
      amount: 4_500_000,
      promised_on: null,
      note: null,
    });
    const order = (await raised.json<Orders>()).orders[0]?.id ?? "";
    const linkId =
      (await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders WHERE id = ?1")
        .bind(order)
        .first<string>("razorpay_link_id")) ?? "";
    await deliverRazorpay(linkPaid({ id: linkId, reference_id: order }), { deps: job.deps });
    const po = await env.DB.prepare(
      "SELECT o.id, l.id AS line, l.consumable_code AS code FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id",
    ).first<{ id: string; line: string; code: string }>();
    await env.DB.prepare("UPDATE purchase_orders SET state = 'sent' WHERE id = ?1")
      .bind(po?.id ?? "")
      .run();
    const received = await job.opsPost(`/api/purchase-orders/${po?.id ?? ""}/receipts`, {
      lines: [{ po_line_id: po?.line ?? "", received: 1, damaged: 0, qc_failed: 0, lot_code: null, expires_on: null }],
      supplier_invoice: null,
      rupee_rate: 8325,
      freight_paise: 0,
      duty_paise: 0,
      clearing_paise: 0,
      note: null,
    });
    expect(received.status).toBe(200);
    const unit = await env.DB.prepare("SELECT code, custom_order_id FROM stock_units").first<{
      code: string;
      custom_order_id: string;
    }>();
    expect(unit?.custom_order_id).toBe(order);
    expect(
      (await (await request(job.ops, `/api/clients/${OTHER}/custom-orders`)).json<Orders>()).orders[0]?.status,
    ).toBe("arrived");

    // Their own reserved piece is held for them, where it waits; no one else's match counts it.
    const matched = await (
      await request(job.ops, `/api/clients/${OTHER}/stock-match`)
    ).json<{ held: { place_id: string; pieces: number; reserved: number }[] }>();
    expect(matched.held).toEqual([expect.objectContaining({ place_id: "central", pieces: 1, reserved: 1 })]);
    // It is shown arrived, and where its piece is; Stock counts it reserved.
    const arrived = (await (await request(job.ops, `/api/clients/${OTHER}/custom-orders`)).json<Orders>()).orders[0];
    expect(arrived).toMatchObject({ status: "arrived", piece_at: "National warehouse" });
    const stock = await (
      await request(job.ops, "/api/stock")
    ).json<{ holdings: { consumable_code: string; place_id: string; quantity: number; reserved: number }[] }>();
    const central = stock.holdings.find((each) => each.consumable_code === po?.code && each.place_id === "central");
    expect(central).toMatchObject({ quantity: 1, reserved: 1 });
    await job.opsPost("/api/stock/transfers", {
      consumable_code: po?.code ?? "",
      quantity: 1,
      from: "central",
      to: IMRAN,
    });
    const card = await (
      await job.get(`/api/tech/jobs/${JOB}`)
    ).json<{
      kit_hair_systems: { code: string; held: number; units: { code: string }[] }[];
    }>();
    const listed = card.kit_hair_systems.find((each) => each.code === po?.code);
    expect(listed?.units.map((each) => each.code) ?? []).not.toContain(unit?.code);
    expect(listed?.held ?? 0).toBe(0);
  });
});

describe("a paid custom order's refund", () => {
  /** A custom order raised and paid; its purchase order drafted. */
  async function paidOrder(): Promise<string> {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const linkId =
      (await env.DB.prepare("SELECT razorpay_link_id FROM custom_orders").first<string>("razorpay_link_id")) ?? "";
    await deliverRazorpay(linkPaid({ id: linkId, reference_id: order?.id ?? "" }), { deps: job.deps });
    return order?.id ?? "";
  }
  const refund = (id: string, reason: string) => job.opsPost(`/api/custom-orders/${id}/refund`, { reason });

  /** The board's tasks of one group, by their ids. */
  const tasksOf = async (group: string) => {
    const board = await (
      await request(job.ops, "/api/tasks")
    ).json<{ groups: { group: string; tasks: { id: string; facts: Record<string, unknown> }[] }[] }>();
    return board.groups.find((each) => each.group === group)?.tasks ?? [];
  };

  it("waits on ops as a task until its purchase order is sent, then its piece until a fit is booked", async () => {
    const id = await paidOrder();
    const po = await env.DB.prepare(
      "SELECT o.id, o.number, l.id AS line FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id",
    ).first<{ id: string; number: number; line: string }>();
    const [toSend] = await tasksOf("custom_order_to_send");
    expect(toSend?.id).toBe(id);
    expect(toSend?.facts).toMatchObject({ purchase_order: po?.number, purchase_order_id: po?.id, approved: false });
    // Purchasing says whose custom order the purchase order is.
    const book = await (
      await request(job.ops, "/api/purchase-orders")
    ).json<{ orders: { id: string; custom_order: { id: string; person_id: string; person_name: string | null } }[] }>();
    const forClient = book.orders.find((each) => each.id === po?.id)?.custom_order;
    expect(forClient).toMatchObject({ id, person_id: PERSON });
    expect(forClient?.person_name).not.toBeNull();

    // The supplier's currency has no rate set, so the order needs a second approver: one approval leaves it drafted.
    expect((await job.opsPost(`/api/purchase-orders/${po?.id ?? ""}/approve`, {})).status).toBe(200);
    expect((await tasksOf("custom_order_to_send"))[0]?.facts).toMatchObject({ approved: false });
    await env.DB.prepare(
      "UPDATE purchase_orders SET second_approved_by = 'second@maneman.in', state = 'approved' WHERE id = ?1",
    )
      .bind(po?.id ?? "")
      .run();
    expect((await tasksOf("custom_order_to_send"))[0]?.facts).toMatchObject({ approved: true });
    expect((await job.opsPost(`/api/purchase-orders/${po?.id ?? ""}/send`, {})).status).toBe(200);
    expect(await tasksOf("custom_order_to_send")).toEqual([]);
    expect(await tasksOf("custom_piece_to_fit")).toEqual([]);

    // The fixture's first fit is behind them: nothing is booked to fit the piece at once it arrives.
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    const received = await job.opsPost(`/api/purchase-orders/${po?.id ?? ""}/receipts`, {
      lines: [{ po_line_id: po?.line ?? "", received: 1, damaged: 0, qc_failed: 0, lot_code: null, expires_on: null }],
      supplier_invoice: null,
      rupee_rate: 8325,
      freight_paise: 0,
      duty_paise: 0,
      clearing_paise: 0,
      note: null,
    });
    expect(received.status).toBe(200);
    const [toFit] = await tasksOf("custom_piece_to_fit");
    expect(toFit?.id).toBe(id);
    expect(toFit?.facts).toMatchObject({ held_at: "National warehouse" });

    // A first fit booked for the client is where it goes: the task leaves, and stays away while the fit is under way.
    await env.DB.prepare("UPDATE appointments SET status = 'scheduled' WHERE id = ?1").bind(JOB).run();
    expect(await tasksOf("custom_piece_to_fit")).toEqual([]);
    for (const status of ["dispatched", "in_progress"]) {
      await env.DB.prepare("UPDATE appointments SET status = ?2 WHERE id = ?1").bind(JOB, status).run();
      expect(await tasksOf("custom_piece_to_fit"), status).toEqual([]);
    }
    // Nor while a fit is paid for and waits to be booked.
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(JOB).run();
    await aHold({
      id: "hold-paid",
      person_id: PERSON,
      technician_id: IMRAN,
      type: "first_fit",
      date: "2026-09-25",
      confirmed_at: NOW.toISOString(),
    });
    expect(await tasksOf("custom_piece_to_fit")).toEqual([]);
    await env.DB.prepare("UPDATE slot_holds SET state = 'released' WHERE id = 'hold-paid'").run();
    expect((await tasksOf("custom_piece_to_fit"))[0]?.facts).toMatchObject({ fit: "first_fit" });

    // Moved to a kit, it is named by its technician; a client fitted before is fitted it at a replacement.
    const code = await env.DB.prepare("SELECT consumable_code FROM stock_units").first<string>("consumable_code");
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: IMRAN });
    await env.DB.prepare(
      `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, synced_at)
       VALUES ('pc-1', 'pc-1', ?1, 'MM-1', ?2, ?2)`,
    )
      .bind(PERSON, NOW.toISOString())
      .run();
    expect((await tasksOf("custom_piece_to_fit"))[0]?.facts).toMatchObject({
      held_at: "Imran Qureshi",
      fit: "replacement",
    });
    expect((await orders()).orders[0]).toMatchObject({ piece_at: "Imran Qureshi" });
    // They paid for it, so it stays though they ask us not to contact them, and says so.
    expect((await tasksOf("custom_piece_to_fit"))[0]?.facts).toMatchObject({ no_contact: false });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES (?1, 1, ?2)").bind(
        PERSON,
        NOW.toISOString(),
      ),
      env.DB.prepare("UPDATE people SET contactable = 0 WHERE id = ?1").bind(PERSON),
    ]);
    expect((await tasksOf("custom_piece_to_fit"))[0]?.facts).toMatchObject({ no_contact: true });

    // Fitted, the piece is no longer held, and the task goes.
    await env.DB.prepare("UPDATE stock_units SET state = 'fitted'").run();
    expect(await tasksOf("custom_piece_to_fit")).toEqual([]);
  });

  /** A paid order for a client in Gurgaon, and logins that may and may not see them. */
  async function seenByRoles() {
    const id = await paidOrder();
    await servedPincode("122018", "Gurgaon");
    const STOCK = "stock.gurgaon@maneman.test";
    const BOTH = "ops.gurgaon@maneman.test";
    const ELSEWHERE = "head@maneman.test";
    await listStaff(STOCK, ["supply_chain:act:city:Gurgaon", "dispatch:view:city:Gurgaon"]);
    await listStaff(BOTH, ["supply_chain:act:city:Gurgaon", "clients_care:view:city:Gurgaon"]);
    await listStaff(ELSEWHERE, ["supply_chain:view:national", "clients_care:view:city:Mumbai"]);
    await enforce();
    const client = await env.DB.prepare("SELECT name, mobile_e164 AS mobile FROM people WHERE id = ?1")
      .bind(PERSON)
      .first<{ name: string; mobile: string }>();
    const number = await env.DB.prepare("SELECT number FROM custom_orders").first<number>("number");
    const readBy = async (email: string, path: string) => {
      const answer = await request(opsAs(person(email)), path);
      expect(answer.status).toBe(200);
      return answer.text();
    };
    const expectKept = (said: string) => {
      for (const theirs of [PERSON, client?.name, client?.mobile]) expect(said).not.toContain(theirs);
    };
    return { id, STOCK, BOTH, ELSEWHERE, named: { id: PERSON, name: client?.name }, number, readBy, expectKept };
  }

  it("names its client on the board only to who may see them, and goes by its number for the rest", async () => {
    const { id, STOCK, BOTH, ELSEWHERE, named, number, readBy, expectKept } = await seenByRoles();
    const boardOf = (said: string) =>
      (JSON.parse(said) as { groups: { group: string; tasks: unknown[] }[] }).groups.find(
        (each) => each.group === "custom_order_to_send",
      )?.tasks ?? [];

    expect(boardOf(await readBy(BOTH, "/api/tasks"))).toMatchObject([{ id, person: named, facts: { order: number } }]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, "/api/tasks");
      expect(boardOf(said)).toMatchObject([{ id, person: null, facts: { order: number } }]);
      expectKept(said);
    }
    // Asked for by the client's ID, it is not said to be theirs.
    expect(boardOf(await readBy(BOTH, `/api/tasks?person=${PERSON}`))).toHaveLength(1);
    expect(boardOf(await readBy(STOCK, `/api/tasks?person=${PERSON}`))).toEqual([]);
  });

  it("names its client in Done only to who may see them, by its exit or an older span", async () => {
    const { id, STOCK, BOTH, ELSEWHERE, named, number, readBy, expectKept } = await seenByRoles();
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS, { person: PERSON });
    const sent = tasks.filter((task) => task.id === id);
    await exitStatement(env.DB, sent, { how: "other", by: null, at: NOW }).run();
    await env.DB.prepare(
      `INSERT INTO task_spans (id, task_group, subject_id, episode, city, person_id, opened_at, closed_at)
       VALUES ('s-1', 'custom_piece_to_fit', ?1, '', 'Gurgaon', ?2, ?3, ?3)`,
    )
      .bind(id, PERSON, NOW.toISOString())
      .run();
    const day = indiaDate(NOW);
    const done = (group: string) => `/api/tasks/done?from=${day}&to=${day}&group=${group}`;
    const doneOf = (said: string) => (JSON.parse(said) as { tasks: unknown[] }).tasks;

    const exit = done("custom_order_to_send");
    expect(doneOf(await readBy(BOTH, exit))).toMatchObject([{ person: named, facts: { order: number } }]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, exit);
      expect(doneOf(said)).toMatchObject([{ person: null, erased: false, facts: { order: number } }]);
      expectKept(said);
    }
    const span = await readBy(STOCK, done("custom_piece_to_fit"));
    expect(doneOf(span)).toMatchObject([{ person: null, erased: false }]);
    expectKept(span);
  });

  it("leaves the board, and its purchase order stops naming the client, once the client is erased", async () => {
    const id = await paidOrder();
    expect((await tasksOf("custom_order_to_send"))[0]?.id).toBe(id);
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(PERSON, NOW.toISOString()).run();
    expect(await tasksOf("custom_order_to_send")).toEqual([]);
    const book = await (
      await request(job.ops, "/api/purchase-orders")
    ).json<{ orders: { custom_order: { person_name: string | null } | null }[] }>();
    expect(book.orders[0]?.custom_order).toMatchObject({ person_name: null });
  });

  it("is whole before its order goes out, and cancels the draft with it, once", async () => {
    const id = await paidOrder();
    const refunded = await refund(id, "not_ordered");
    expect((await refunded.json<Orders>()).orders[0]?.status).toBe("refunded");
    expect(payments.made.refunds).toEqual([{ paymentId: "pay_custom_1", amount: 4_500_000 }]);
    expect(await env.DB.prepare("SELECT state FROM purchase_orders").first<string>("state")).toBe("cancelled");
    expect(await tasksOf("custom_order_to_send")).toEqual([]);
    expect([(await refund(id, "not_ordered")).status, payments.made.refunds.length]).toEqual([409, 1]);
    // Claimed before Razorpay was asked, so a press whose answer is lost asks again as for one that may be made.
    expect(await env.DB.prepare("SELECT refund_asked_at FROM custom_orders").first<string>("refund_asked_at")).toBe(
      NOW.toISOString(),
    );
  });

  it("is due once the order has gone only when the supplier is late past the grace, or the piece failed its check", async () => {
    const id = await paidOrder();
    const po = await env.DB.prepare(
      "SELECT o.id, l.id AS line FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id",
    ).first<{ id: string; line: string }>();
    await env.DB.prepare("UPDATE purchase_orders SET state = 'sent' WHERE id = ?1")
      .bind(po?.id ?? "")
      .run();
    const refused = await refund(id, "not_ordered");
    expect([refused.status, (await codeOf(refused)).code]).toEqual([409, "refund_not_due"]);
    expect((await refund(id, "late")).status).toBe(409);

    await env.DB.prepare("UPDATE custom_orders SET promised_on = '2026-09-10' WHERE id = ?1").bind(id).run();
    expect((await refund(id, "late")).status).toBe(200);
    expect(payments.made.refunds).toHaveLength(1);
  });

  it("is due when its piece failed its check on arrival", async () => {
    const id = await paidOrder();
    const po = await env.DB.prepare(
      "SELECT o.id, l.id AS line FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id",
    ).first<{ id: string; line: string }>();
    await env.DB.prepare("UPDATE purchase_orders SET state = 'sent' WHERE id = ?1")
      .bind(po?.id ?? "")
      .run();
    expect((await refund(id, "failed_check")).status).toBe(409);
    await job.opsPost(`/api/purchase-orders/${po?.id ?? ""}/receipts`, {
      lines: [
        {
          po_line_id: po?.line ?? "",
          received: 0,
          damaged: 0,
          qc_failed: 1,
          qc_failed_points: ["base_size"],
          lot_code: null,
          expires_on: null,
        },
      ],
      supplier_invoice: null,
      rupee_rate: 8325,
      freight_paise: 0,
      duty_paise: 0,
      clearing_paise: 0,
      note: null,
    });
    expect((await refund(id, "failed_check")).status).toBe(200);
  });
});

describe("a client's custom orders, on their Home", () => {
  it("lists each still in hand with where it stands, the link to pay while unpaid, never the supplier's price", async () => {
    const [order] = (await (await raise()).json<Orders>()).orders;
    const cookie = await signedIn(PERSON);
    const mine = await (await asClient(cookie, "/api/me/custom-orders")).json<{ orders: Record<string, unknown>[] }>();
    expect(mine.orders).toEqual([
      {
        number: order?.number,
        status: "awaiting_payment",
        promised_on: "2026-10-20",
        // Late, and refundable in full, past the custom-order grace ops set: seven days until they set another.
        refundable_after: "2026-10-27",
        amount: 4_500_000,
        pay_url: expect.stringMatching(/^https:\/\/rzp\.io\//) as string,
      },
    ]);
    await job.opsPost(`/api/custom-orders/${order?.id ?? ""}/cancel`);
    expect((await (await asClient(cookie, "/api/me/custom-orders")).json<{ orders: unknown[] }>()).orders).toEqual([]);
  });
});
