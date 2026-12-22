// A custom order on its fit's invoice in Books (docs/decisions/0428-where-books-stands-and-why.md): its own line at its
// order price, and its payment and the visit's each set against that invoice in full. Every figure here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { GstRegistration } from "../../../src/config/gst.ts";
import { raiseBooksInvoices } from "../../../src/domain/books/books-invoices.ts";
import { syncBooks } from "../../../src/domain/books/books-sync.ts";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubBooks, type StubBooks } from "../../../src/providers/books/stub.ts";
import { aCustomOrder, aFittedPiece, aGenericFirstFit, aPayment, aPerson, aVisit } from "../fixtures/index.ts";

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
const invoicePass = (books: StubBooks) =>
  raiseBooksInvoices({ ...shared(), deps: depsOf(books), options: { labelAsTest: false, gst: GST } });
const syncPass = (books: StubBooks) => {
  const accounts = { refundAccountId: null, settlementAccounts: null, billAccounts: null };
  return syncBooks({ ...shared(), deps: depsOf(books), options: { ...accounts, labelAsTest: false, gst: GST } });
};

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
    expect(books.made.applied.map((set) => set.amount).toSorted((a, b) => a - b)).toEqual([3_000_000, 3_500_000]);
    expect(told).toEqual([]);
  });

  it("is told to ops, once, where the fit's invoice was sent without it", async () => {
    await env.DB.prepare("UPDATE appointments SET books_invoice_id = 'inv-1', invoice_issued_at = ?1")
      .bind(AFTER.toISOString())
      .run();
    await env.DB.prepare("UPDATE payments SET books_applied_at = ?1, books_payment_id = 'bp-1' WHERE id = 'visit-paid'")
      .bind(AFTER.toISOString())
      .run();
    const books = createStubBooks();
    await syncPass(books);
    await syncPass(books);
    expect(books.made.applied).toEqual([]);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/^Invoice custom order CU-0042 in Books by hand, and set payment order-paid against it/);
  });
});
