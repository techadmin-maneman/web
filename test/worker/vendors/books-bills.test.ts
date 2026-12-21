// Receipts as bills in Zoho Books (src/domain/books/books-bills.ts; docs/decisions/0168-bills-in-books.md). NOW is
// Monday 21 September 2026, 12 noon in India.
//
// What these hold: each supplier with a receipt becomes a vendor once, and each receipt a bill once, of what the
// supplier invoiced at the price ordered, a hair system's lines on the cost of goods sold, a consumable's on raw
// materials and consumables and a tool's on fixed assets, and so is a credit; a bill whose answer never came is found by
// its reference, not made twice; Books' refusal reaches ops; and without the accounts no bill is made.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { NO_GST, type GstRegistration } from "../../../src/config/gst.ts";
import { syncBooks } from "../../../src/domain/books/books-sync.ts";
import { RECHECK_AFTER_MS } from "../../../src/domain/books/vendor-pass.ts";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubBooks, type StubBooks } from "../../../src/providers/books/stub.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { working, type Working } from "../job-fixtures.ts";
import { optionsFor } from "./books-sync-fixtures.ts";

const ACCOUNTS = { hairSystems: "acc-cogs", consumables: "acc-raw", tools: "acc-tools" };

let job: Working;
let told: string[];
let hair: string;

function pass(books: StubBooks, now = NOW, accounts: typeof ACCOUNTS | null = ACCOUNTS, gst = NO_GST) {
  const alert = (message: string) => {
    told.push(message);
    return Promise.resolve();
  };
  const deps = {
    books,
    alertOnce: createAlertOnce({ db: env.DB, alert, now: () => now, environment: "local", log: createLogger() }),
    resolveAlert: createResolveAlert({ db: env.DB, now: () => now }),
  };
  return syncBooks({
    db: env.DB,
    deps,
    options: optionsFor({ refundAccountId: null, billAccounts: accounts, gst }),
    now,
    log: createLogger(),
    budget: createCallBudget(Infinity),
  });
}

interface Arriving {
  readonly code: string;
  readonly price: number;
  readonly received: number;
  readonly failed?: number;
  readonly failedPoints?: readonly string[];
}

/** An order to a supplier in USD, sent and then received with an invoice number: all of it, but for what failed its check. */
async function received(name: string, invoice: string, items: readonly Arriving[]): Promise<void> {
  const added = await job.opsPost("/api/suppliers", {
    name,
    gstin: null,
    country: "CN",
    currency: "USD",
    contact_name: null,
    contact_phone: null,
    contact_email: "orders@lumina.example",
    payment_terms_days: 30,
    warranty_days: 90,
  });
  const { suppliers } = await added.json<{ suppliers: { id: string; name: string }[] }>();
  const supplier = suppliers.find((each) => each.name === name)?.id ?? "";
  for (const item of items) {
    await job.opsPost(`/api/suppliers/${supplier}/items`, {
      consumable_code: item.code,
      their_code: null,
      unit_price: item.price,
      pack_size: 1,
      minimum_order: 1,
      lead_time_days: 14,
    });
  }
  const drafted = await job.opsPost("/api/purchase-orders", {
    supplier_id: supplier,
    lines: items.map((item) => ({ consumable_code: item.code, quantity: item.received + (item.failed ?? 0) })),
    expected_on: null,
    note: null,
  });
  const { orders } = await drafted.json<{
    orders: { id: string; supplier_id: string; lines: { id: string; consumable_code: string }[] }[];
  }>();
  const order = orders.find((each) => each.supplier_id === supplier);
  const id = order?.id ?? "";
  await env.DB.prepare(
    "UPDATE purchase_orders SET state = 'sent', approved_by = 'a@maneman.in', second_approved_by = 'b@maneman.in' WHERE id = ?1",
  )
    .bind(id)
    .run();
  const answer = await job.opsPost(`/api/purchase-orders/${id}/receipts`, {
    lines: items.map((item) => ({
      po_line_id: order?.lines.find((line) => line.consumable_code === item.code)?.id ?? "",
      received: item.received,
      damaged: 0,
      qc_failed: item.failed ?? 0,
      ...(item.failedPoints === undefined ? {} : { qc_failed_points: item.failedPoints }),
      lot_code: null,
      expires_on: null,
    })),
    supplier_invoice: invoice,
    rupee_rate: 8325,
    freight_paise: 0,
    duty_paise: 0,
    clearing_paise: 0,
    note: null,
  });
  expect(answer.status).toBe(200);
}

beforeEach(async () => {
  await markDatabase();
  told = [];
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  await env.DB.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
  const added = await job.opsPost("/api/hair-systems", {
    product: "essential",
    base_width_in: 8,
    base_length_in: 10,
    colour: "1B",
    grey_percent: 20,
    density_percent: 100,
    unit_cost: 1_200_000,
  });
  hair = (await added.json<{ code: string }>()).code;
  await received("Lumina Hair Co", "LUM-2209", [
    { code: hair, price: 12_000, received: 1, failed: 1, failedPoints: ["density"] },
    { code: "solvent", price: 250, received: 10 },
  ]);
});

/** Where Books stands with each receipt's bill, as ops read it, and what Books said refusing it. */
const receiptsInBooks = async () =>
  (
    await (
      await job.opsGet("/api/purchase-orders")
    ).json<{
      orders: { receipts: { books: string; books_refused: string | null }[] }[];
    }>()
  ).orders.flatMap((order) => order.receipts.map((receipt) => [receipt.books, receipt.books_refused]));

/** Where Books stands with the claim's vendor credit, as ops read it, and what Books said refusing it. */
const claimInBooks = async (claim: string) => {
  const { claims } = await (
    await job.opsGet("/api/supplier-claims")
  ).json<{
    claims: { id: string; books: string; books_refused: string | null }[];
  }>();
  const found = claims.find((each) => each.id === claim);
  return [found?.books, found?.books_refused];
};

/** The order's number as ops and Books read it. */
const orderNumber = async () =>
  `PO-${String(await env.DB.prepare("SELECT number FROM purchase_orders").first<number>("number"))}`;

describe("a receipt in Books", () => {
  it("becomes one bill of its supplier's vendor, each line on its account, however often the sync runs", async () => {
    const books = createStubBooks();
    expect(await pass(books)).toMatchObject({ vendors: 1, bills: 1 });
    expect(books.made.vendors).toEqual([
      {
        name: "Staging test: Lumina Hair Co",
        gstin: null,
        currency: "USD",
        inIndia: false,
        gstOn: false,
        email: "orders@lumina.example",
        phone: null,
        paymentTermsDays: 30,
      },
    ]);
    const [bill] = books.made.bills;
    const po = await orderNumber();
    expect(bill).toMatchObject({
      billNumber: "LUM-2209",
      date: "2026-09-21",
      dueDate: "2026-10-21",
      exchangeRate: 83.25,
      currency: "USD",
    });
    expect(bill?.lines).toEqual([
      {
        description: `Staging test: Mane Man Essential · 10 × 8 in · #1B · 20% grey · 100% density (${po})`,
        accountId: "acc-cogs",
        unitPrice: 12_000,
        quantity: 2,
        tax: null,
      },
      { description: `Staging test: Solvent (${po})`, accountId: "acc-raw", unitPrice: 250, quantity: 10, tax: null },
    ]);
    expect(bill?.supply).toBeNull();

    expect(await pass(books, new Date(NOW.getTime() + RECHECK_AFTER_MS + 1000))).toMatchObject({
      vendors: 0,
      bills: 0,
    });
    expect(books.made.bills).toHaveLength(1);
  });

  it("carries a registered supplier's GST, within our state or across one, and so does its credit", async () => {
    const ours: GstRegistration = { gstin: "07AABCM1234A1Z5", stateCode: "DL" };
    for (const [gstin, source, intraState] of [
      ["07AABCK1234M1Z5", "DL", true],
      ["06AABCK1234M1Z5", "HR", false],
    ] as const) {
      await env.DB.batch([
        env.DB.prepare("UPDATE suppliers SET gstin = ?1, country = 'IN', currency = 'INR'").bind(gstin),
        env.DB.prepare("UPDATE purchase_orders SET currency = 'INR'"),
        env.DB.prepare("UPDATE po_lines SET gst_percent = 18 WHERE consumable_code = 'solvent'"),
        env.DB.prepare("UPDATE receipts SET books_bill_id = NULL, books_checked_at = NULL"),
      ]);
      const books = createStubBooks();
      await pass(books, NOW, ACCOUNTS, ours);
      expect(books.made.bills[0]?.supply).toEqual({ gstin, source, destination: "DL" });
      expect(books.made.bills[0]?.lines.map((line) => line.tax)).toEqual([
        { percent: 0, intraState },
        { percent: 18, intraState },
      ]);
    }
    await env.DB.prepare(
      `UPDATE supplier_claims SET state = 'accepted', outcome = 'credit', credit_amount = 12000, decided_at = ?1`,
    )
      .bind(NOW.toISOString())
      .run();
    await env.DB.prepare("UPDATE po_lines SET gst_percent = 5").run();
    const books = createStubBooks();
    await pass(books, NOW, ACCOUNTS, ours);
    expect(books.made.credits[0]).toMatchObject({
      supply: { gstin: "06AABCK1234M1Z5", source: "HR", destination: "DL" },
      lines: [{ unitPrice: 12_000, tax: { percent: 5, intraState: false } }],
    });
  });

  it("is found by its reference, not made twice, when Books' answer never came", async () => {
    const books = createStubBooks();
    books.loseAnswer("createBill");
    expect(await pass(books)).toMatchObject({ bills: 0 });
    expect(await pass(books, new Date(NOW.getTime() + RECHECK_AFTER_MS + 1000))).toMatchObject({ bills: 1 });
    expect(books.made.bills).toHaveLength(1);
  });

  it("tells ops when Books refuses it, and waits for the accounts before making any", async () => {
    const idle = createStubBooks();
    expect(await pass(idle, NOW, null)).toMatchObject({ vendors: 0, bills: 0 });
    expect(idle.made.vendors).toEqual([]);

    const books = createStubBooks();
    books.refuseNext("createBill", "57");
    await pass(books);
    expect(told).toEqual([expect.stringContaining(`Books refused the bill of ${await orderNumber()}'s receipt`)]);
    expect(await receiptsInBooks()).toEqual([["refused", "the stub Books refused createBill"]]);

    expect(await pass(books, new Date(NOW.getTime() + RECHECK_AFTER_MS + 1000))).toMatchObject({ bills: 1 });
    expect(await receiptsInBooks()).toEqual([["applied", null]]);
  });

  it("waits on a vendor the sync could not make, and a credit waits for its receipt's bill", async () => {
    const claim = await env.DB.prepare("SELECT id FROM supplier_claims WHERE reason = 'qc_failed'").first<string>("id");
    await job.opsPost(`/api/supplier-claims/${claim ?? ""}/send`, { note: null, photo_id: null });
    await job.opsPost(`/api/supplier-claims/${claim ?? ""}/decide`, {
      outcome: "credit",
      credit_amount: 12_000,
      note: null,
    });
    const books = createStubBooks();
    books.refuseNext("upsertVendor");
    await pass(books);
    expect(await receiptsInBooks()).toEqual([["vendor", null]]);
    expect(await claimInBooks(claim ?? "")).toEqual(["bill", null]);
    // Ops hear of the vendor Books refused, not of the receipt and the claim waiting on it.
    expect(told).toEqual([expect.stringContaining("Books refused supplier")]);
  });

  it("keeps Books' refusal of a vendor credit on its claim until the credit is made", async () => {
    expect(await receiptsInBooks()).toEqual([["next_sync", null]]);
    const books = createStubBooks();
    await pass(books);
    const claim = await env.DB.prepare("SELECT id FROM supplier_claims WHERE reason = 'qc_failed'").first<string>("id");
    expect(await claimInBooks(claim ?? "")).toEqual(["none", null]);
    await job.opsPost(`/api/supplier-claims/${claim ?? ""}/send`, { note: null, photo_id: null });
    await job.opsPost(`/api/supplier-claims/${claim ?? ""}/decide`, {
      outcome: "credit",
      credit_amount: 12_000,
      note: null,
    });
    expect(await claimInBooks(claim ?? "")).toEqual(["next_sync", null]);

    books.refuseNext("createVendorCredit");
    const later = new Date(NOW.getTime() + RECHECK_AFTER_MS + 1000);
    expect(await pass(books, later)).toMatchObject({ credits: 0 });
    expect(await claimInBooks(claim ?? "")).toEqual(["refused", "the stub Books refused createVendorCredit"]);
    expect(told).toEqual([expect.stringContaining("Books refused the credit of claim")]);

    expect(await pass(books, new Date(later.getTime() + RECHECK_AFTER_MS + 1000))).toMatchObject({ credits: 1 });
    expect(await claimInBooks(claim ?? "")).toEqual(["applied", null]);
  });

  it("is followed by a vendor credit beside it for a claim the supplier credited, once", async () => {
    const books = createStubBooks();
    await pass(books);
    const { id: claim, number } = (await env.DB.prepare(
      "SELECT id, number FROM supplier_claims WHERE reason = 'qc_failed'",
    ).first<{ id: string; number: number }>()) ?? { id: "", number: 0 };
    await job.opsPost(`/api/supplier-claims/${claim}/send`, { note: null, photo_id: null });
    await job.opsPost(`/api/supplier-claims/${claim}/decide`, {
      outcome: "credit",
      credit_amount: 12_000,
      note: null,
    });

    const later = new Date(NOW.getTime() + RECHECK_AFTER_MS + 1000);
    expect(await pass(books, later)).toMatchObject({ credits: 1 });
    expect(books.made.credits).toEqual([
      {
        vendorId: expect.stringMatching(/^stub-vendor-/) as string,
        reference: claim,
        creditNumber: expect.stringMatching(/CL-\d{4,}$/) as string,
        date: "2026-09-21",
        exchangeRate: 83.25,
        currency: "USD",
        lines: [
          {
            description: `Staging test: Mane Man Essential · 10 × 8 in · #1B · 20% grey · 100% density (CL-${String(number)}, ${await orderNumber()})`,
            accountId: "acc-cogs",
            unitPrice: 12_000,
            quantity: 1,
            tax: null,
          },
        ],
        supply: null,
      },
    ]);
    expect(await pass(books, new Date(later.getTime() + RECHECK_AFTER_MS + 1000))).toMatchObject({ credits: 0 });
  });

  it("posts a tool to fixed assets, and so its credit", async () => {
    await job.opsPost("/api/consumables", { name: "Clipper", tool: true, sku_cost: 650_000 });
    await received("Sharp Tools Co", "ST-31", [{ code: "clipper", price: 4_000, received: 2, failed: 1 }]);
    const books = createStubBooks();
    expect(await pass(books)).toMatchObject({ bills: 2 });
    const bill = books.made.bills.find((each) => each.billNumber === "ST-31");
    expect(bill?.lines).toMatchObject([{ accountId: "acc-tools", unitPrice: 4_000, quantity: 3 }]);

    const claim = await env.DB.prepare(
      "SELECT id FROM supplier_claims WHERE consumable_code = 'clipper'",
    ).first<string>("id");
    await job.opsPost(`/api/supplier-claims/${claim ?? ""}/send`, { note: null, photo_id: null });
    const credit = { outcome: "credit", credit_amount: 4_000, note: null };
    await job.opsPost(`/api/supplier-claims/${claim ?? ""}/decide`, credit);
    const later = new Date(NOW.getTime() + RECHECK_AFTER_MS + 1000);
    expect(await pass(books, later)).toMatchObject({ credits: 1 });
    expect(books.made.credits).toMatchObject([
      { reference: claim, lines: [{ accountId: "acc-tools", unitPrice: 4_000 }] },
    ]);
  });
});
