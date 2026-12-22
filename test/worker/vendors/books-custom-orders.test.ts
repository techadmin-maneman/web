// A custom order on its fit's invoice in Books (docs/decisions/0428-where-books-stands-and-why.md): its own line at its
// order price, and its payment and the visit's each set against that invoice in full. Every figure here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import type { GstRegistration } from "../../../src/config/gst.ts";
import { ordersLeftOff } from "../../../src/domain/books/books-custom-orders.ts";
import { raiseBooksInvoices } from "../../../src/domain/books/books-invoices.ts";
import type { Pass } from "../../../src/domain/books/books-pass.ts";
import { syncBooks } from "../../../src/domain/books/books-sync.ts";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubBooks, type StubBooks } from "../../../src/providers/books/stub.ts";
import { addOnsSet, DYE, SCALP } from "../booking/add-on-fixtures.ts";
import {
  aCustomOrder,
  aFittedPiece,
  aGenericFirstFit,
  anAdvance,
  aPayment,
  aPaymentLink,
  aPerson,
  aVisit,
} from "../fixtures/index.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222222";
const AFTER = new Date("2026-09-23T08:00:00.000Z");
const GST: GstRegistration = { gstin: "06AAACM0000A1Z5", stateCode: "HR" };

let told: string[];

function depsOf(books: StubBooks) {
  const alert = (message: string) => {
    told.push(message);
    return Promise.resolve();
  };
  return {
    books,
    alertOnce: createAlertOnce({ db: env.DB, alert, now: () => AFTER, environment: "local", log: createLogger() }),
    resolveAlert: createResolveAlert({ db: env.DB, now: () => AFTER }),
  };
}

const shared = () => ({ db: env.DB, now: AFTER, log: createLogger(), budget: createCallBudget(Infinity) });
const invoicePass = (books: StubBooks, gst: GstRegistration = GST) =>
  raiseBooksInvoices({ ...shared(), deps: depsOf(books), options: { labelAsTest: false, gst } });
const syncPass = (books: StubBooks) => {
  const accounts = { refundAccountId: null, settlementAccounts: null, billAccounts: null };
  return syncBooks({ ...shared(), deps: depsOf(books), options: { ...accounts, labelAsTest: false, gst: GST } });
};

/** A move of the order's piece, written after the last. */
const pieceMoved = (state: string, visit: string) =>
  env.DB.prepare(
    `INSERT INTO stock_unit_events (unit_id, at, state, appointment_id, actor)
     SELECT id, ?1, ?2, ?3, 'test' FROM stock_units WHERE custom_order_id IS NOT NULL`,
  )
    .bind(AFTER.toISOString(), state, visit)
    .run();

/** The fit whose invoice the order is kept as carried on. */
const invoicedFit = () => env.DB.prepare("SELECT invoiced_fit_id FROM custom_orders").first<string>("invoiced_fit_id");

/** Books holding, as the visit's, an invoice ops made and sent there, of the total given. */
async function sentByHand(total: number): Promise<StubBooks> {
  await env.DB.prepare("UPDATE appointments SET books_invoice_id = 'inv-hand' WHERE id = ?1").bind(VISIT).run();
  const made = { id: "inv-hand", number: "INV-000077", date: "2026-09-23", total, balance: total };
  return { ...createStubBooks(), invoice: () => Promise.resolve({ ...made, status: "sent", reference: null }) };
}

/** The fit invoiced without the order, and its own payment set against that. */
async function fitInvoicedAlone(): Promise<void> {
  const at = AFTER.toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE appointments SET books_invoice_id = 'inv-1', invoice_issued_at = ?1").bind(at),
    env.DB.prepare("UPDATE payments SET books_applied_at = ?1, books_payment_id = 'bp-1' WHERE id = 'visit-paid'").bind(
      at,
    ),
  ]);
}

const erased = () => erasePerson({ env, personId: PERSON, now: AFTER, log: createLogger() });

const amountsApplied = (books: StubBooks) => books.made.applied.map((set) => set.amount).toSorted((a, b) => a - b);

/** The fit, Rs. 30,000 paid on it and Rs. 35,000 for the custom order fitted at it. */
beforeEach(async () => {
  told = [];
  await aGenericFirstFit();
  await env.DB.batch([
    env.DB.prepare("UPDATE services SET books_item_id = 'item-fit' WHERE kind = 'first_fit' AND tier = 'standard'"),
    env.DB.prepare(
      `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, amount_paise, valid_from)
       SELECT DISTINCT item, tier, 2372881, 18, 2800000, '2026-09-23' FROM price_book WHERE item = 'hair_system'`,
    ),
  ]);
  await aPerson({ id: PERSON, books_customer_id: "customer-1" });
  await aVisit({
    ...{ id: VISIT, person_id: PERSON, type: "first_fit", tier: "standard", status: "completed" },
    ...{ window_start: "2026-09-23T04:30:00.000Z", window_end: "2026-09-23T06:30:00.000Z" },
  });
  await aPayment({ id: "visit-paid", person_id: PERSON, appointment_id: VISIT, amount: 3_000_000, kind: "visit" });
  const paid = { id: "order-paid", razorpay_payment_id: "manual:ORDER1", amount: 3_500_000 };
  await aPayment({ ...paid, person_id: PERSON });
  const order = await aCustomOrder({
    ...{
      person_id: PERSON,
      number: 42,
      product: "standard",
      amount: 3_500_000,
      razorpay_payment_id: paid.razorpay_payment_id,
    },
  });
  await aFittedPiece(order.id ?? "", VISIT);
});

describe("a custom order on its fit's invoice", () => {
  it("is its own line at 18%, and its payment and the visit's are each applied in full, ops told nothing", async () => {
    const books = createStubBooks();
    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    expect(books.made.invoices[0]?.addOns).toEqual([
      {
        name: "First fit, Custom Order CU-0042",
        ...{ description: "", rate: 3_500_000, goods: true, gstCode: "67042090" },
        tax: { percent: 18, intraState: true },
      },
    ]);
    await syncPass(books);
    expect(amountsApplied(books)).toEqual([3_000_000, 3_500_000]);
    expect(await invoicedFit()).toBe(VISIT);
    expect(told).toEqual([]);
  });

  it("shares it with an advance, the balance and two add-ons, one on its own link, each payment applied in full", async () => {
    await addOnsSet(AFTER);
    await anAdvance({ person_id: PERSON, fit_id: VISIT }, { id: "advance-paid" });
    const addOn = env.DB.prepare(
      `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
         gst_percent, agreed_at) VALUES (?1, ?2, ?3, ?4, 30, ?5, ?6, 5, ?3)`,
    );
    const at = AFTER.toISOString();
    await env.DB.batch([
      addOn.bind(VISIT, DYE.code, at, "booking", DYE.price.amount, DYE.price.amount_ex_gst),
      addOn.bind(VISIT, SCALP.code, at, "visit", SCALP.price.amount, SCALP.price.amount_ex_gst),
    ]);
    const onLink = { id: "add-on-paid", razorpay_payment_id: "pay_addon1", amount: SCALP.price.amount };
    await aPayment({ ...onLink, person_id: PERSON, appointment_id: VISIT, kind: "visit" });
    await aPaymentLink({
      ...{ add_on_appointment_id: VISIT, add_on: SCALP.code, tier: "standard", amount: SCALP.price.amount },
      ...{ gst_percent: 5, razorpay_payment_id: "pay_addon1", paid_at: at },
    });

    const books = createStubBooks();
    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    // The fit's own line: the Rs. 30,000 balance and the Rs. 6,000 advance, less Dye booked with it.
    expect(books.made.invoices[0]?.line.rate).toBe(3_520_000);
    expect(books.made.invoices[0]?.addOns?.map((line) => line.rate)).toEqual([80_000, 50_000, 3_500_000]);
    await syncPass(books);
    expect(amountsApplied(books)).toEqual([50_000, 600_000, 3_000_000, 3_500_000]);
    const { results } = await env.DB.prepare(
      "SELECT id FROM payments WHERE books_applied_at IS NULL OR books_unapplied_at IS NOT NULL",
    ).all();
    expect(results).toEqual([]);
    expect(told).toEqual([]);
  });

  it("has its payment, recorded long before the fit, set against the invoice once that is sent", async () => {
    await env.DB.prepare(
      "UPDATE payments SET books_payment_id = 'bp-early', books_customer_id = 'customer-early' WHERE id = 'order-paid'",
    ).run();
    const books = createStubBooks();
    await invoicePass(books);
    expect(books.made.invoices[0]?.customerId).toBe("customer-early");
    await syncPass(books);
    expect(books.made.applied).toContainEqual(expect.objectContaining({ paymentId: "bp-early", amount: 3_500_000 }));
  });

  it.each(["a-later-visit", VISIT])("keeps its line once its piece is taken off (%s)", async (visit) => {
    await pieceMoved("returned", visit);
    const books = createStubBooks();
    await invoicePass(books);
    expect(books.made.invoices[0]?.addOns).toHaveLength(1);
  });

  it("is taxed at nothing while GST is off", async () => {
    const books = createStubBooks();
    await invoicePass(books, { gstin: null, stateCode: null });
    expect(books.made.invoices[0]?.addOns).toMatchObject([{ rate: 3_500_000, tax: null }]);
  });

  it.each([
    ["was refunded", () => env.DB.prepare("UPDATE custom_orders SET refunded_at = ?1").bind(AFTER.toISOString()).run()],
    ["was free", () => env.DB.prepare("UPDATE custom_orders SET amount = 0, razorpay_payment_id = NULL").run()],
    ["had its piece put back in the kit", () => pieceMoved("held", VISIT)],
  ])("has no line where it %s, and the fit is invoiced alone", async (_, change) => {
    await change();
    const books = createStubBooks();
    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    expect(books.made.invoices[0]).not.toHaveProperty("addOns");
    expect(await invoicedFit()).toBeNull();
  });

  it("has no line on a second fit's invoice once its own fit's carries it", async () => {
    await aVisit({ id: "first-fit", person_id: PERSON, type: "first_fit", tier: "standard", status: "cancelled" });
    await env.DB.prepare("UPDATE custom_orders SET invoiced_fit_id = 'first-fit'").run();
    const books = createStubBooks();
    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    expect(books.made.invoices[0]).not.toHaveProperty("addOns");
    expect(await invoicedFit()).toBe("first-fit");
  });

  it("holds a draft without its line, and tells ops what the visit was sold for with it", async () => {
    const stub = createStubBooks();
    const books = { ...stub, createInvoice: stub.createInvoice.bind(stub) };
    books.createInvoice = ({ addOns: _, ...invoice }) => stub.createInvoice(invoice);
    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 0 });
    expect(told[0]).toContain("Rs. 65,000, what the visit was sold for with custom order CU-0042");
    const two = { invoice: "INV-1", visit: VISIT, total: 1, soldFor: 2, orders: ["CU-0042", "CU-0043"] };
    expect(ALERT_WORDS.invoice_draft({ ...two, held: "price_differs" })).toContain(
      "sold for with custom orders CU-0042 and CU-0043: it totals",
    );
    expect(await invoicedFit()).toBeNull();
  });

  it("counts an invoice ops sent by hand as carrying it only where its total holds the order", async () => {
    const both = await sentByHand(6_500_000);
    expect(await invoicePass(both)).toEqual({ raised: 0, issued: 1 });
    expect(await invoicedFit()).toBe(VISIT);
    await syncPass(both);
    expect(amountsApplied(both)).toEqual([3_000_000, 3_500_000]);
  });

  it("counts an invoice ops sent by hand for the visit alone as sent without it", async () => {
    await invoicePass(await sentByHand(3_000_000));
    expect(await invoicedFit()).toBeNull();
  });

  it("has its line where its piece was put back in the kit there, then fitted after all", async () => {
    await pieceMoved("held", VISIT);
    await pieceMoved("fitted", VISIT);
    const books = createStubBooks();
    await invoicePass(books);
    expect(books.made.invoices[0]?.addOns).toHaveLength(1);
  });

  it.each([
    ["was only taken to", () => pieceMoved("held", VISIT)],
    ["never saw", () => Promise.resolve()],
  ])("has no line on the invoice of a visit its piece %s, being fitted at another", async (_, change) => {
    await env.DB.prepare("UPDATE stock_unit_events SET appointment_id = 'another-visit'").run();
    await change();
    const books = createStubBooks();
    await invoicePass(books);
    expect(books.made.invoices[0]).not.toHaveProperty("addOns");
  });

  it("shares the invoice with a second order fitted at the visit, each its own line and applied in full", async () => {
    await aPayment({
      ...{ id: "second-paid", person_id: PERSON, razorpay_payment_id: "manual:ORDER2", amount: 4_000_000 },
    });
    const second = await aCustomOrder({
      ...{ person_id: PERSON, number: 43, product: "standard", amount: 4_000_000 },
      razorpay_payment_id: "manual:ORDER2",
    });
    await aFittedPiece(second.id ?? "", VISIT);
    const books = createStubBooks();
    expect(await invoicePass(books)).toEqual({ raised: 1, issued: 1 });
    expect(books.made.invoices[0]?.addOns?.map((line) => [line.name, line.rate])).toEqual([
      ["First fit, Custom Order CU-0042", 3_500_000],
      ["First fit, Custom Order CU-0043", 4_000_000],
    ]);
    await syncPass(books);
    expect(amountsApplied(books)).toEqual([3_000_000, 3_500_000, 4_000_000]);
    expect(told).toEqual([]);
  });

  it("goes uninvoiced with its fit where the client is erased first, and ops are told nothing", async () => {
    await erased();
    const books = createStubBooks();
    expect(await invoicePass(books)).toEqual({ raised: 0, issued: 0 });
    await syncPass(books);
    expect(books.made.applied).toEqual([]);
    expect(told).toEqual([]);
  });

  it("has its payment, already in Books, set against an invoice sent before the client was erased", async () => {
    await env.DB.prepare(
      "UPDATE payments SET books_payment_id = 'bp-' || id, books_customer_id = 'customer-1' WHERE person_id = ?1",
    )
      .bind(PERSON)
      .run();
    const books = createStubBooks();
    await invoicePass(books);
    await erased();
    await syncPass(books);
    expect(amountsApplied(books)).toEqual([3_000_000, 3_500_000]);
    expect(told).toEqual([]);
  });

  it.each([
    ["the fit is not invoiced yet", () => env.DB.prepare("UPDATE appointments SET invoice_issued_at = NULL").run()],
    ["its piece is not fitted yet", () => env.DB.prepare("DELETE FROM stock_unit_events").run()],
    ["it was refunded", () => env.DB.prepare("UPDATE payments SET status = 'refunded' WHERE id = 'order-paid'").run()],
    [
      "its payment was dealt with",
      () => env.DB.prepare("UPDATE payments SET books_applied_at = ?1").bind(AFTER.toISOString()).run(),
    ],
    ["Books has no record of it yet", () => env.DB.prepare("UPDATE payments SET books_payment_id = NULL").run()],
    ["its line was carried", () => env.DB.prepare("UPDATE custom_orders SET invoiced_fit_id = ?1").bind(VISIT).run()],
  ])("is not among those left off where %s", async (_, change) => {
    await fitInvoicedAlone();
    await env.DB.prepare("UPDATE payments SET books_payment_id = 'bp-2' WHERE id = 'order-paid'").run();
    const pass = { db: env.DB, recheck: AFTER.toISOString() } as Pass;
    expect(await ordersLeftOff(pass)).toMatchObject([{ id: "order-paid", number: "CU-0042" }]);
    await change();
    expect(await ordersLeftOff(pass)).toEqual([]);
  });

  it("is told to ops, once, where the fit's invoice was sent without it", async () => {
    await fitInvoicedAlone();
    const books = createStubBooks();
    await syncPass(books);
    await syncPass(books);
    expect(books.made.applied).toEqual([]);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(
      /^Invoice custom order CU-0042 in Books by hand, and set its payment order-paid against it/,
    );
    // The Ledger reads it as recorded and not applied, not as synced.
    const left = await env.DB.prepare("SELECT books_unapplied_at AS at FROM payments WHERE id = 'order-paid'").first();
    expect(left).toEqual({ at: AFTER.toISOString() });
  });
});
