// A visit's payment settled in Books by itself once an add-on paid with it is taken off
// (docs/decisions/0431-add-ons.md): what is left of it goes against the visit's invoice, which leaves the add-on out.
// A service visit at Rs. 2,100, with dye at Rs. 800 and scalp care at Rs. 500 booked with it. Every figure is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { raiseBooksInvoices } from "../../../src/domain/books/books-invoices.ts";
import { settledByHand } from "../../../src/domain/books/books-pass.ts";
import { syncBooks } from "../../../src/domain/books/books-sync.ts";
import { tellOlderAddOnRefunds } from "../../../src/domain/money/older-add-on-refunds.ts";
import { recordRefund } from "../../../src/domain/money/payments.ts";
import { leftClosedStatement } from "../../../src/domain/money/payment-refunds.ts";
import { askRefund, refundReceipt } from "../../../src/domain/money/refunds.ts";
import { createAlertOnce, createResolveAlert } from "../../../src/domain/platform/alerts.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubBooks, type StubBooks } from "../../../src/providers/books/stub.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { owePartOfVisit } from "../../../src/domain/money/add-on-refunds.ts";
import { addOnsSet, DYE, SCALP } from "../booking/add-on-fixtures.ts";
import { NOW } from "../basics.ts";
import { aPayment, aPerson, aRefund, aVisit } from "../fixtures/index.ts";
import { openAlerts, optionsFor, PAYMENT, PERSON, VISIT } from "./books-sync-fixtures.ts";

const VISIT_PRICE = 210_000;
const HOUR = 3_600_000;
/** After the visit, once its invoice may be raised. */
const AFTER = new Date("2026-09-23T08:00:00.000Z");

let books: StubBooks;
let payments: ReturnType<typeof createStubPayments>;
let told: string[];
/** The hour the next pass runs at, two after the last, so what waited an hour is looked at again. */
let hour: number;

/** The hourly sync, then the visit's invoice raised and sent where it is due. */
async function pass() {
  hour += 2;
  const now = new Date(AFTER.getTime() + hour * HOUR);
  const alert = (message: string) => {
    told.push(message);
    return Promise.resolve();
  };
  const deps = {
    books,
    alertOnce: createAlertOnce({ db: env.DB, alert, now: () => now, environment: "local", log: createLogger() }),
    resolveAlert: createResolveAlert({ db: env.DB, now: () => now }),
  };
  const run = { db: env.DB, deps, now, log: createLogger(), budget: createCallBudget(Infinity) };
  await syncBooks({ ...run, options: optionsFor() });
  await raiseBooksInvoices({ ...run, options: optionsFor() });
}

async function takenOff(addOn: typeof DYE) {
  const at = NOW.toISOString();
  await env.DB.prepare(
    `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
       gst_percent, agreed_at, removed_at)
     VALUES (?1, ?2, ?3, 'booking', 30, ?4, ?5, 5, ?3, ?3)`,
  )
    .bind(VISIT, addOn.code, at, addOn.price.amount, addOn.price.amount_ex_gst)
    .run();
}

const paid = (amount: number, more: Partial<Parameters<typeof aPayment>[0]> = {}) =>
  aPayment({
    ...{ id: PAYMENT, person_id: PERSON, appointment_id: VISIT, amount, kind: "visit" },
    ...{ razorpay_payment_id: "pay_dye", captured_at: NOW.toISOString(), ...more },
  });

/** Razorpay's word of a refund, `minutes` after the payment. */
const heard = (id: string, amount: number, status: string, minutes: number, receipt: string | null = null) => {
  const at = Math.floor(NOW.getTime() / 1000) + minutes * 60;
  const refund = { id, payment_id: "pay_dye", amount, status, created_at: at, receipt };
  return recordRefund(env.DB, refund, new Date(at * 1000));
};

/** A refund made here, as the take-off or the console's drawer asks for it, and what Razorpay then says of it. */
async function refunded(what: "add_on" | "goodwill", amount: number, minutes: number, status = "processed") {
  const receipt = refundReceipt(
    what === "add_on" ? { kind: "add_on", key: `key${String(minutes)}` } : { kind: "payment_part", key: "drawer" },
  );
  const now = new Date(NOW.getTime() + minutes * 60_000);
  const made = await askRefund(payments, "pay_dye", { amount, receipt, notes: {} }, { record: { db: env.DB, now } });
  const id = made.kind === "refunded" ? made.refundId : null;
  if (id !== null && status !== "created") await heard(id, amount, status, minutes);
  return id ?? "";
}

const left = () =>
  env.DB.prepare("SELECT amount - refunded_amount AS left FROM payments WHERE id = ?1").bind(PAYMENT).first("left");
const applied = () => books.made.applied.map((each) => each.amount);
/** What the invoice still owes, and what of the payment is set against nothing in Books. */
async function leftOver() {
  const [invoice] = books.made.invoices;
  const raised = invoice === undefined ? null : await books.findInvoice(invoice.reference);
  const out = [...books.made.refunds, ...books.made.applied].reduce((sum, each) => sum + each.amount, 0);
  const taken = books.made.payments.reduce((sum, each) => sum + each.amount, 0);
  return { owed: raised?.balance, unset: taken - out };
}

beforeEach(async () => {
  books = createStubBooks();
  payments = createStubPayments();
  told = [];
  hour = 0;
  await addOnsSet(NOW);
  await aPerson({ id: PERSON, books_customer_id: "books-customer-9" });
  await env.DB.prepare(
    "UPDATE services SET books_item_id = 'item-service' WHERE kind = 'service' AND tier = 'standard'",
  ).run();
  await aVisit({
    ...{ id: VISIT, person_id: PERSON, type: "service", tier: "standard", status: "completed" },
    ...{ window_start: "2026-09-20T04:30:00.000Z", window_end: "2026-09-20T06:30:00.000Z" },
  });
});

describe("a visit's payment an add-on taken off gave part of back", () => {
  it("is set against the visit's invoice once, with nothing left over and nobody told", async () => {
    await takenOff(DYE);
    await paid(VISIT_PRICE + DYE.price.amount);
    await refunded("add_on", DYE.price.amount, 1);
    for (let run = 0; run < 4; run += 1) await pass();

    expect(applied()).toEqual([VISIT_PRICE]);
    expect(await leftOver()).toEqual({ owed: 0, unset: 0 });
    expect(told).toEqual([]);
  });

  it("is so with two taken off, once both refunds are in Books", async () => {
    await takenOff(DYE);
    await takenOff(SCALP);
    await paid(VISIT_PRICE + DYE.price.amount + SCALP.price.amount);
    await refunded("add_on", DYE.price.amount, 1);
    const second = await refunded("add_on", SCALP.price.amount, 2, "created");
    for (let run = 0; run < 3; run += 1) await pass();
    // The invoice is in and one refund still on its way: nothing is set, and nobody is told to refund what is left.
    expect(books.made.invoices).toHaveLength(1);
    expect(applied()).toEqual([]);
    expect(told).toEqual([]);

    await heard(second, SCALP.price.amount, "processed", 3);
    for (let run = 0; run < 2; run += 1) await pass();
    expect(applied()).toEqual([VISIT_PRICE]);
    expect(await leftOver()).toEqual({ owed: 0, unset: 0 });
    expect(told).toEqual([]);
  });

  it("waits while the add-on's refund is owed and not yet sent, with nobody told to refund it", async () => {
    await takenOff(DYE);
    await paid(VISIT_PRICE + DYE.price.amount);
    const { amount } = DYE.price;
    const part = { receipt: "ao-waits", appointmentId: VISIT, code: DYE.code, amount };
    await owePartOfVisit(env.DB, part, NOW.toISOString()).run();
    for (let run = 0; run < 3; run += 1) await pass();
    expect(books.made.invoices).toHaveLength(1);
    expect(applied()).toEqual([]);
    expect(told).toEqual([]);

    await env.DB.prepare("UPDATE refunds_owed SET settled_at = ?1").bind(NOW.toISOString()).run();
    await refunded("add_on", amount, 1);
    for (let run = 0; run < 3; run += 1) await pass();
    expect(applied()).toEqual([VISIT_PRICE]);
    expect(await leftOver()).toEqual({ owed: 0, unset: 0 });
    expect(told).toEqual([]);
  });

  it("gives back a discount code's share of the add-on, and sets what is left", async () => {
    // 10% off before GST, off the visit and the add-on both; the refund is the add-on's sum as it was paid.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
           once_per_client, created_by, created_at)
         VALUES ('code-1', 'TENPC', 'percent', 10, 0, 1, 0, 1, 'ops@localhost', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
         VALUES ('use-1', 'code-1', ?1, ?2, 'client', ?1, ?3)`,
      ).bind(PERSON, VISIT, NOW.toISOString()),
    ]);
    await takenOff(DYE);
    await paid(261_000);
    // Made before a refund kept what it was for, so told by its sum: Rs. 720, not dye's Rs. 800.
    await aRefund({ id: "older", payment_id: PAYMENT, amount: 72_000, status: "processed" });
    await env.DB.prepare("UPDATE payments SET status = 'partially_refunded', refunded_amount = 72000").run();
    for (let run = 0; run < 3; run += 1) await pass();

    expect(applied()).toEqual([189_000]);
    expect(await leftOver()).toEqual({ owed: 0, unset: 0 });
  });

  it("is settled by hand where another part went back too, even of the add-on's own sum", async () => {
    await takenOff(DYE);
    await paid(VISIT_PRICE + DYE.price.amount);
    await refunded("add_on", DYE.price.amount, 1);
    await refunded("goodwill", DYE.price.amount, 2);
    for (let run = 0; run < 3; run += 1) await pass();
    expect(applied()).toEqual([]);
    expect(told).toEqual([expect.stringMatching(/^Settle payment .* in Books by hand/) as string]);
  });

  it("is settled by hand where the only part back was goodwill, though of an add-on's sum", async () => {
    await paid(VISIT_PRICE + DYE.price.amount);
    await refunded("goodwill", DYE.price.amount, 1);
    for (let run = 0; run < 3; run += 1) await pass();
    expect(applied()).toEqual([]);
    expect(told).toEqual([expect.stringMatching(/^Settle payment .* in Books by hand/) as string]);
  });

  it("waits while a refund that failed has some still to send, and is set once ops have sent all of it", async () => {
    await takenOff(DYE);
    await paid(VISIT_PRICE + DYE.price.amount);
    await refunded("add_on", DYE.price.amount, 1, "failed");
    for (let run = 0; run < 3; run += 1) await pass();
    expect(applied()).toEqual([]);
    // Sent again in two parts from Razorpay's dashboard, which carry no receipt of ours.
    await heard("rfnd_again1", 50_000, "processed", 10);
    for (let run = 0; run < 2; run += 1) await pass();
    expect(applied()).toEqual([]);
    expect(told).toEqual([]);

    await heard("rfnd_again2", 30_000, "processed", 20);
    for (let run = 0; run < 2; run += 1) await pass();
    expect(applied()).toEqual([VISIT_PRICE]);
    expect(await leftOver()).toEqual({ owed: 0, unset: 0 });
    expect(told).toEqual([]);
  });

  it("waits for one add-on's failed refund though another's, for more, was sent after it", async () => {
    await takenOff(DYE);
    await takenOff(SCALP);
    await paid(VISIT_PRICE + DYE.price.amount + SCALP.price.amount);
    await refunded("add_on", SCALP.price.amount, 1, "failed");
    await refunded("add_on", DYE.price.amount, 2);
    for (let run = 0; run < 3; run += 1) await pass();
    expect(books.made.invoices).toHaveLength(1);
    expect(applied()).toEqual([]);
    expect(told).toEqual([]);

    await refunded("goodwill", SCALP.price.amount, 10);
    for (let run = 0; run < 2; run += 1) await pass();
    expect(applied()).toEqual([VISIT_PRICE]);
    expect(await leftOver()).toEqual({ owed: 0, unset: 0 });
  });

  it("is set for the invoice where Finance closed a failed refund for less, and Finance is told of the rest", async () => {
    await takenOff(DYE);
    await paid(VISIT_PRICE + DYE.price.amount);
    await refunded("add_on", DYE.price.amount, 1, "failed");
    await heard("rfnd_less", 50_000, "processed", 10);
    await env.DB.prepare(
      `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
       VALUES ('closing-1', 'payment_to_refund', ?1, 'Agreed for less', 'finance@localhost', ?2)`,
    )
      .bind(PAYMENT, NOW.toISOString())
      .run();
    await leftClosedStatement(env.DB, PAYMENT, "closing-1").run();
    for (let run = 0; run < 3; run += 1) await pass();

    expect(applied()).toEqual([VISIT_PRICE]);
    expect(await leftOver()).toEqual({ owed: 0, unset: 30_000 });
    expect(told).toEqual([expect.stringContaining("Refund Rs. 300 of payment") as string]);
  });

  it("knows the refund by its receipt where Razorpay's word came first, or its answer never did", async () => {
    await takenOff(DYE);
    await paid(VISIT_PRICE + DYE.price.amount);
    await heard("rfnd_first", DYE.price.amount, "processed", 1, refundReceipt({ kind: "add_on", key: "unheard" }));
    const marked = () => env.DB.prepare("SELECT gave_back FROM refunds").first("gave_back");
    expect(await marked()).toBe("add_on");

    await env.DB.prepare("DELETE FROM refunds").run();
    const early = { ...payments, refund: () => Promise.resolve({ id: "rfnd_early" }) };
    await heard("rfnd_early", DYE.price.amount, "processed", 1);
    expect(await marked()).toBe("other");
    const asked = { amount: DYE.price.amount, receipt: refundReceipt({ kind: "add_on", key: "early" }), notes: {} };
    await askRefund(early, "pay_dye", asked, { record: { db: env.DB, now: NOW } });
    expect(await marked()).toBe("add_on");
  });
});

describe("a payment already waiting on ops to settle it", () => {
  /** Refunded before a refund kept what it was for, and told to ops. */
  async function waiting() {
    await takenOff(DYE);
    await paid(VISIT_PRICE + DYE.price.amount, {
      ...{ status: "partially_refunded", refunded_amount: DYE.price.amount, books_payment_id: "bp-1" },
    });
    await aRefund({
      ...{ id: "older", payment_id: PAYMENT, amount: DYE.price.amount, status: "processed" },
      ...{ books_refund_id: "br-1" },
    });
    await env.DB.prepare(
      `INSERT INTO alerts (id, key, message, first_seen_at, last_seen_at, count)
       VALUES ('alert-1', 'books_unapplied:' || ?1, 'Settle payment ' || ?1 || ' in Books by hand: ', ?2, ?2, 1)`,
    )
      .bind(PAYMENT, NOW.toISOString())
      .run();
  }

  it("is settled the same way, and its alert closed", async () => {
    await waiting();
    for (let run = 0; run < 2; run += 1) await pass();
    expect(applied()).toEqual([VISIT_PRICE]);
    expect(await openAlerts()).toEqual({ n: 0 });
  });

  it("is left alone once Finance marked it settled", async () => {
    await waiting();
    await settledByHand(env.DB, `books_unapplied:${PAYMENT}`, NOW)?.run();
    for (let run = 0; run < 3; run += 1) await pass();
    expect(applied()).toEqual([]);
    expect(await env.DB.prepare("SELECT gave_back FROM refunds").first("gave_back")).toBeNull();
  });

  it("is left alone once settled by hand, though its refund says it was for an add-on", async () => {
    await waiting();
    await env.DB.batch([
      env.DB.prepare("UPDATE refunds SET gave_back = 'add_on'"),
      env.DB.prepare("UPDATE payments SET books_settled_at = ?1").bind(NOW.toISOString()),
    ]);
    for (let run = 0; run < 3; run += 1) await pass();
    expect(applied()).toEqual([]);
  });

  it("tells one add-on's refund once, so another of the same sum is not one", async () => {
    await waiting();
    await aRefund({
      ...{ id: "same-sum", payment_id: PAYMENT, amount: DYE.price.amount, status: "processed" },
      ...{ created_at: AFTER.toISOString() },
    });
    await tellOlderAddOnRefunds(env.DB, 10);
    const marks = await env.DB.prepare("SELECT id, gave_back FROM refunds ORDER BY created_at").all();
    expect(marks.results).toEqual([
      { id: "older", gave_back: "add_on" },
      { id: "same-sum", gave_back: "other" },
    ]);
    expect(await left()).toBe(VISIT_PRICE);
  });
});
