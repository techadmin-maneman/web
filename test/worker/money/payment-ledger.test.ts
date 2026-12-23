// Finance's Payments ledger (src/routes/ops/payments.ts): every payment over a period, newest first, with where Books
// stands with it, and the payment links still unpaid; each kept to the caller's cities. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { captureLogs, markDatabase, NOW, request } from "../helpers.ts";
import {
  aCustomOrder,
  aFittedPiece,
  anAdvance,
  aNoShow,
  aPayment,
  aPaymentLink,
  aPerson,
  aRefund,
  aTechnician,
  aVisit,
} from "../fixtures/index.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

interface Ledger {
  from: string;
  to: string;
  payments: {
    reference: string | null;
    person: { name: string } | null;
    kind: string;
    books: string;
    books_refused: string | null;
    amount: number;
  }[];
  unpaid_links: { person: { name: string } | null; amount: number }[];
}

const ledger = async (as: string, query = "") =>
  (await request(opsAs(person(as)), `/api/payments/ledger${query}`)).json<Ledger>();

const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  const rohit = crypto.randomUUID();
  const meera = crypto.randomUUID();
  await aPerson({ id: rohit, name: "Rohit Malhotra" });
  await aPerson({ id: meera, name: "Meera Iyer" });
  const gurgaon = crypto.randomUUID();
  const delhi = crypto.randomUUID();
  await aVisit({ id: gurgaon, person_id: rohit, service_city: "Gurgaon" });
  await aVisit({ id: delhi, person_id: meera, service_city: "Delhi", service_pincode: "110017" });
  await aPayment({
    person_id: rohit,
    appointment_id: gurgaon,
    reference: "MM-R-1",
    created_at: daysAgo(2),
    books_applied_at: daysAgo(1),
  });
  await aPayment({ person_id: meera, appointment_id: delhi, reference: "MM-R-2", created_at: daysAgo(1) });
  await aPayment({ person_id: rohit, appointment_id: gurgaon, reference: "MM-R-0", created_at: daysAgo(60) });
  await aPaymentLink({ appointment_id: gurgaon, amount: 2_500_000 });
});

describe("the Payments ledger", () => {
  it("lists the last thirty days' payments, newest first, with where Books stands with each", async () => {
    const { payments, unpaid_links: links } = await ledger("owner@maneman.in");
    expect(payments.map((each) => [each.reference, each.person?.name, each.books])).toEqual([
      ["MM-R-2", "Meera Iyer", "next_sync"],
      ["MM-R-1", "Rohit Malhotra", "applied"],
    ]);
    expect(links).toEqual([
      expect.objectContaining({
        person: { id: expect.any(String) as string, name: "Rohit Malhotra" },
        amount: 2_500_000,
      }),
    ]);
  });

  it("reads the period asked for, and refuses one that ends before it begins", async () => {
    const all = await ledger("owner@maneman.in", "?from=2026-07-01&to=2026-09-21");
    expect(all.payments.map((each) => each.reference)).toEqual(["MM-R-2", "MM-R-1", "MM-R-0"]);
    const backwards = await request(
      opsAs(person("owner@maneman.in")),
      "/api/payments/ledger?from=2026-09-21&to=2026-09-01",
    );
    expect(backwards.status).toBe(400);
  });

  it("keeps a city's Finance to their own city's payments and links", async () => {
    await listStaff("finance.gurgaon@maneman.in", ["finance:view:city:Gurgaon"]);
    await listStaff("owner@maneman.in", ["admin:manage:national"]);
    await enforce();
    const { payments, unpaid_links: links } = await ledger("finance.gurgaon@maneman.in");
    expect(payments.map((each) => each.reference)).toEqual(["MM-R-1"]);
    expect(links).toHaveLength(1);
  });
});

/** A client with a customer in Books, whose payment Books recorded, against a visit invoiced or not. */
async function recorded(
  reference: string,
  invoice: string | null,
  row: { amount?: number; refunded_amount?: number; status?: string; kind?: string } = {},
) {
  const client = crypto.randomUUID();
  await aPerson({ id: client, name: `Client ${reference}`, books_customer_id: `cust-${reference}` });
  const visit = crypto.randomUUID();
  await aVisit({ id: visit, person_id: client, books_invoice_id: invoice });
  await aPayment({ person_id: client, appointment_id: visit, reference, books_payment_id: `bp-${reference}`, ...row });
}

/** A custom order paid in Books' view, its piece fitted on a visit (its invoice carrying it, or none), or not yet. */
async function customOrderPaid(reference: string, fitted: { invoice: string | null } | null) {
  const client = crypto.randomUUID();
  await aPerson({ id: client, name: `Client ${reference}`, books_customer_id: `cust-${reference}` });
  const razorpay = `manual:${reference}`;
  await aPayment({ person_id: client, reference, razorpay_payment_id: razorpay, books_payment_id: `bp-${reference}` });
  const order = await aCustomOrder({ person_id: client, razorpay_payment_id: razorpay });
  if (fitted === null) return;
  const visit = crypto.randomUUID();
  await aVisit({ id: visit, person_id: client, books_invoice_id: fitted.invoice });
  await aFittedPiece(order.id ?? "", visit);
  if (fitted.invoice === null) return;
  await env.DB.prepare("UPDATE custom_orders SET invoiced_fit_id = ?1 WHERE id = ?2").bind(visit, order.id).run();
}

const booksOf = async (reference: string) => {
  const { payments } = await ledger("owner@maneman.in", "?from=2026-07-01&to=2026-09-21");
  const found = payments.find((each) => each.reference === reference);
  return found === undefined ? undefined : { kind: found.kind, books: found.books, said: found.books_refused };
};

describe("why a payment is not yet in Books", () => {
  it("waits for its visit's invoice, then for the next sync", async () => {
    await recorded("MM-R-11", null);
    await recorded("MM-R-12", "inv-12");
    expect(await booksOf("MM-R-11")).toEqual({ kind: "visit", books: "invoice", said: null });
    expect(await booksOf("MM-R-12")).toEqual({ kind: "visit", books: "next_sync", said: null });
  });

  it("is a custom order's, waiting for its fit's invoice, then for the next sync", async () => {
    await customOrderPaid("MM-R-21", null);
    await customOrderPaid("MM-R-22", { invoice: null });
    await customOrderPaid("MM-R-23", { invoice: "inv-23" });
    expect(await booksOf("MM-R-21")).toEqual({ kind: "custom_order", books: "invoice", said: null });
    expect(await booksOf("MM-R-22")).toEqual({ kind: "custom_order", books: "invoice", said: null });
    expect(await booksOf("MM-R-23")).toEqual({ kind: "custom_order", books: "next_sync", said: null });
  });

  it("has no Books customer once the sync tried to make one and could not; before then, it is the next sync's", async () => {
    const tried = crypto.randomUUID();
    await aPerson({ id: tried, name: "Arjun Nair", books_checked_at: NOW.toISOString() });
    await aPayment({ person_id: tried, reference: "MM-R-31" });
    const fresh = crypto.randomUUID();
    await aPerson({ id: fresh, name: "Kabir Sethi" });
    await aPayment({ person_id: fresh, reference: "MM-R-32" });
    expect(await booksOf("MM-R-31")).toMatchObject({ books: "customer" });
    expect(await booksOf("MM-R-32")).toMatchObject({ books: "next_sync" });
  });

  it("has no Books customer, and never will, for a payment with no client or an erased one", async () => {
    await aPayment({ person_id: null, reference: "MM-R-33" });
    const erased = crypto.randomUUID();
    await aPerson({ id: erased, name: "Erased", erased_at: NOW.toISOString() });
    await aPayment({ person_id: erased, reference: "MM-R-34" });
    expect(await booksOf("MM-R-33")).toMatchObject({ books: "customer" });
    expect(await booksOf("MM-R-34")).toMatchObject({ books: "customer" });
  });

  it("is settled by hand once refunded in part with nothing kept, as the sync sets only a whole payment", async () => {
    const part = { amount: 200_000, refunded_amount: 50_000, status: "partially_refunded" };
    await recorded("MM-R-35", "inv-35", part);
    await recorded("MM-R-36", null, part);
    await customOrderPaid("MM-R-37", null);
    await env.DB.prepare(
      "UPDATE payments SET status = 'partially_refunded', refunded_amount = 50_000 WHERE reference = 'MM-R-37'",
    ).run();
    expect(await booksOf("MM-R-35")).toMatchObject({ books: "by_hand" });
    expect(await booksOf("MM-R-36")).toMatchObject({ books: "by_hand" });
    expect(await booksOf("MM-R-37")).toMatchObject({ books: "by_hand" });
  });

  it("settles by hand an add-on's own link payment refunded in part on a visit charged as a no-show (docs/decisions/0431-add-ons.md)", async () => {
    const part = { amount: 200_000, refunded_amount: 50_000, status: "partially_refunded" };
    await recorded("MM-R-40", "inv-40", part);
    const visit = await env.DB.prepare(
      "SELECT appointment_id, person_id FROM payments WHERE reference = 'MM-R-40'",
    ).first<{
      appointment_id: string;
      person_id: string;
    }>();
    const at = NOW.toISOString();
    const technician = await aTechnician();
    const onVisit = { id: visit?.appointment_id ?? "", technicianId: technician.id ?? "" };
    await aNoShow(onVisit, { decision: "charged", kept_amount: 150_000 });
    await aPayment({
      ...{ person_id: visit?.person_id, appointment_id: visit?.appointment_id, reference: "MM-R-41" },
      ...{ razorpay_payment_id: "pay_dye_r41", books_payment_id: "bp-MM-R-41", ...part, amount: 80_000 },
    });
    await aPaymentLink({
      ...{ add_on_appointment_id: visit?.appointment_id ?? "", add_on: "dye", amount: 80_000 },
      ...{ razorpay_payment_id: "pay_dye_r41", paid_at: at },
    });

    expect(await booksOf("MM-R-40")).toMatchObject({ books: "next_sync" });
    expect(await booksOf("MM-R-41")).toMatchObject({ books: "by_hand" });
  });

  it("leaves a visit's payment that only an add-on taken off gave part of back to the next sync, and by hand with any other part back (docs/decisions/0431-add-ons.md)", async () => {
    await recorded("MM-R-42", "inv-42", { amount: 280_000, refunded_amount: 80_000, status: "partially_refunded" });
    await env.DB.prepare(
      `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
         gst_percent, agreed_at, removed_at)
       SELECT appointment_id, 'dye', ?1, 'booking', 30, 80000, 76190, 5, ?1, ?1 FROM payments WHERE reference = 'MM-R-42'`,
    )
      .bind(NOW.toISOString())
      .run();
    const paymentId =
      (await env.DB.prepare("SELECT id FROM payments WHERE reference = 'MM-R-42'").first<string>("id")) ?? "";
    await aRefund({ payment_id: paymentId, amount: 80_000, status: "processed", gave_back: "add_on" });
    expect(await booksOf("MM-R-42")).toMatchObject({ books: "next_sync" });
    await aRefund({ payment_id: paymentId, amount: 10_000, status: "processed", gave_back: "other" });
    await env.DB.prepare("UPDATE payments SET refunded_amount = 90000 WHERE id = ?1").bind(paymentId).run();
    expect(await booksOf("MM-R-42")).toMatchObject({ books: "by_hand" });
  });

  it("waits for the next sync, not the visit's invoice, with a charge kept, which the sync invoices on its own", async () => {
    // A visit cancelled late has no invoice of its own, nor does a late fee need one.
    await recorded("MM-R-38", null, { amount: 200_000, refunded_amount: 50_000, status: "partially_refunded" });
    await recorded("MM-R-39", null, { kind: "late_fee" });
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, kept_amount,
         payment_id, created_at)
       SELECT ?1, appointment_id, person_id, 'cancelled', 'late', ?2, 50000, 150000, id, ?2
       FROM payments WHERE reference = 'MM-R-38'`,
    )
      .bind(crypto.randomUUID(), NOW.toISOString())
      .run();
    expect(await booksOf("MM-R-38")).toMatchObject({ books: "next_sync" });
    expect(await booksOf("MM-R-39")).toMatchObject({ kind: "late_fee", books: "next_sync" });
  });

  it("quotes what Books said when it refused, until the payment is refunded in full", async () => {
    await recorded("MM-R-41", "inv-41");
    await recorded("MM-R-42", "inv-42", { amount: 200_000, refunded_amount: 200_000 });
    await env.DB.prepare(
      `UPDATE payments SET books_refused = 'Amount exceeds balance.', books_applied_at = ?1
       WHERE reference IN ('MM-R-41', 'MM-R-42')`,
    )
      .bind(NOW.toISOString())
      .run();
    expect(await booksOf("MM-R-41")).toEqual({ kind: "visit", books: "refused", said: "Amount exceeds balance." });
    expect(await booksOf("MM-R-42")).toEqual({ kind: "visit", books: "applied", said: null });
  });

  it("is the next sync's with an advance on a fit, then done once Books has it, unless Books refused it", async () => {
    const client = crypto.randomUUID();
    await aPerson({ id: client, name: "Sanjay Kapoor", books_customer_id: "cust-61" });
    await anAdvance({ person_id: client }, { reference: "MM-R-61" });
    expect(await booksOf("MM-R-61")).toEqual({ kind: "advance", books: "next_sync", said: null });
    const now = (set: string) => env.DB.prepare(`UPDATE payments SET ${set} WHERE reference = 'MM-R-61'`).run();
    await now("books_payment_id = 'bp-61'");
    expect(await booksOf("MM-R-61")).toEqual({ kind: "advance", books: "applied", said: null });
    await now("books_refused = 'Invoice is void.'");
    expect(await booksOf("MM-R-61")).toEqual({ kind: "advance", books: "refused", said: "Invoice is void." });
  });

  it("is the next sync's with an advance once its fit is invoiced, until Books sets it against that invoice", async () => {
    const client = crypto.randomUUID();
    await aPerson({ id: client, name: "Sanjay Kapoor", books_customer_id: "cust-62" });
    const fit = crypto.randomUUID();
    await aVisit({ id: fit, person_id: client });
    await anAdvance({ person_id: client, fit_id: fit }, { reference: "MM-R-62", books_payment_id: "bp-62" });
    expect(await booksOf("MM-R-62")).toEqual({ kind: "advance", books: "applied", said: null });
    await env.DB.prepare("UPDATE appointments SET books_invoice_id = 'inv-62' WHERE id = ?1").bind(fit).run();
    expect(await booksOf("MM-R-62")).toEqual({ kind: "advance", books: "next_sync", said: null });
    await env.DB.prepare("UPDATE payments SET books_applied_at = ?1 WHERE reference = 'MM-R-62'")
      .bind(NOW.toISOString())
      .run();
    expect(await booksOf("MM-R-62")).toEqual({ kind: "advance", books: "applied", said: null });
  });

  it("has no Books customer with an advance once the sync tried to make one and could not; before then, it is the next sync's", async () => {
    const client = crypto.randomUUID();
    await aPerson({ id: client, name: "Sanjay Kapoor" });
    await anAdvance({ person_id: client }, { reference: "MM-R-68" });
    expect(await booksOf("MM-R-68")).toEqual({ kind: "advance", books: "next_sync", said: null });
    await env.DB.prepare("UPDATE people SET books_checked_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), client).run();
    expect(await booksOf("MM-R-68")).toEqual({ kind: "advance", books: "customer", said: null });
  });

  it("is recorded and not applied with a second payment of one advance's link, which no invoice will take", async () => {
    const client = crypto.randomUUID();
    await aPerson({ id: client, name: "Sanjay Kapoor", books_customer_id: "cust-65" });
    const { payment } = await anAdvance({ person_id: client }, { reference: "MM-R-65", books_payment_id: "bp-65" });
    await aPayment({
      ...{ person_id: client, reference: "MM-R-66", books_payment_id: "bp-66", razorpay_payment_id: "pay_again66" },
      ...{ kind: "advance", advance_link_id: payment.advance_link_id ?? "" },
    });
    expect(await booksOf("MM-R-65")).toEqual({ kind: "advance", books: "applied", said: null });
    expect(await booksOf("MM-R-66")).toEqual({ kind: "advance", books: "not_applied", said: null });
  });

  it("is settled by hand once part of a payment with nothing to be set against is refunded", async () => {
    await recorded("MM-R-67", "inv-67", { amount: 200_000, refunded_amount: 50_000, status: "partially_refunded" });
    await env.DB.prepare(
      "UPDATE payments SET books_applied_at = ?1, books_unapplied_at = ?1 WHERE reference = 'MM-R-67'",
    )
      .bind(NOW.toISOString())
      .run();
    expect(await booksOf("MM-R-67")).toEqual({ kind: "visit", books: "by_hand", said: null });
  });

  it("is synced once ops settle by hand one refunded in part, or record one with no client", async () => {
    const settled = (reference: string) =>
      env.DB.prepare("UPDATE payments SET books_settled_at = ?2 WHERE reference = ?1")
        .bind(reference, NOW.toISOString())
        .run();
    await recorded("MM-R-73", null, { amount: 200_000, refunded_amount: 50_000, status: "partially_refunded" });
    await aPayment({ person_id: null, reference: "MM-R-74" });
    expect(await booksOf("MM-R-73")).toMatchObject({ books: "by_hand" });
    expect(await booksOf("MM-R-74")).toMatchObject({ books: "customer" });
    await settled("MM-R-73");
    await settled("MM-R-74");
    expect(await booksOf("MM-R-73")).toMatchObject({ books: "applied", said: null });
    expect(await booksOf("MM-R-74")).toMatchObject({ books: "applied", said: null });
  });

  it("quotes the latest refund Books refused of a payment refunded in full, never of one refunded in part", async () => {
    await recorded("MM-R-62", null, { amount: 200_000, refunded_amount: 200_000, status: "refunded" });
    await recorded("MM-R-63", null, { amount: 200_000, refunded_amount: 50_000, status: "partially_refunded" });
    for (const reference of ["MM-R-62", "MM-R-63"]) {
      const paid = await env.DB.prepare("SELECT id FROM payments WHERE reference = ?1").bind(reference).first("id");
      const refund = { payment_id: String(paid), status: "processed" };
      await aRefund({ ...refund, created_at: daysAgo(1), books_refused: "Amount exceeds balance." });
      await aRefund({ ...refund, created_at: daysAgo(2), books_refused: "Account is inactive." });
    }
    expect(await booksOf("MM-R-62")).toEqual({ kind: "visit", books: "refused", said: "Amount exceeds balance." });
    expect(await booksOf("MM-R-63")).toEqual({ kind: "visit", books: "by_hand", said: null });
  });

  it("is recorded and not applied once Books has nothing to set it against, until it is refunded in full", async () => {
    await recorded("MM-R-64", "inv-64");
    const now = (set: string) => env.DB.prepare(`UPDATE payments SET ${set} WHERE reference = 'MM-R-64'`).run();
    await now(`books_applied_at = '${NOW.toISOString()}', books_unapplied_at = '${NOW.toISOString()}'`);
    expect(await booksOf("MM-R-64")).toEqual({ kind: "visit", books: "not_applied", said: null });
    await now("refunded_amount = amount, status = 'refunded'");
    expect(await booksOf("MM-R-64")).toEqual({ kind: "visit", books: "applied", said: null });
  });

  it("is done with a payment refunded in full, and has nothing for one never taken", async () => {
    await recorded("MM-R-51", null, { amount: 200_000, refunded_amount: 200_000 });
    const client = crypto.randomUUID();
    await aPerson({ id: client, name: "Sanjay Kapoor" });
    await aPayment({ person_id: client, reference: "MM-R-52", status: "failed", captured_at: null });
    expect(await booksOf("MM-R-51")).toMatchObject({ books: "applied" });
    expect(await booksOf("MM-R-52")).toMatchObject({ books: "none" });
  });
});
