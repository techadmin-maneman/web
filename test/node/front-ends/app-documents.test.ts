// What the client app says of a document it cannot open yet, and of a refund still on its way, against the time
// that has passed. "Usually ready within the hour" of a visit done sixty days ago, and "5 to 7 working
// days" of a refund begun eighteen days ago, were both untrue.

import { describe, expect, it } from "vitest";
import type { Entry, EntryDetail, VisitDetail } from "../../../apps/app/src/api.ts";
import { documentsOf, missingInvoice, refundIsLate } from "../../../apps/app/src/payments/entry.ts";
import { invoiceState } from "../../../apps/app/src/lib/visit.ts";

const HOUR = 60 * 60 * 1000;

const visit = (overrides: Partial<VisitDetail>): VisitDetail =>
  ({
    status: "completed",
    ends_at: "2030-09-19T08:00:00.000Z",
    document_id: null,
    invoice_expected: true,
    invoice_held: null,
    ...overrides,
  }) as VisitDetail;

describe("a visit’s invoice", () => {
  const ended = Date.parse("2030-09-19T08:00:00.000Z");

  it("opens once Books has issued it, and is never promised for a free visit", () => {
    expect(invoiceState(visit({ document_id: "d" }), ended)).toBe("open");
    expect(invoiceState(visit({ invoice_expected: false }), ended)).toBe("free");
  });

  // "Usually ready within the hour" was said for a whole day after the visit.
  it("is coming within the hour, then on its way with a way to ask for it, and late after a day", () => {
    expect(invoiceState(visit({}), ended + HOUR / 2)).toBe("generating");
    expect(invoiceState(visit({}), ended + 2 * HOUR)).toBe("delayed");
    expect(invoiceState(visit({}), ended + 23 * HOUR)).toBe("delayed");
    expect(invoiceState(visit({}), ended + 25 * HOUR)).toBe("late");
  });

  it("is not spoken of at all for a visit FSM did not complete", () => {
    expect(invoiceState(visit({ status: "terminated" }), ended)).toBe("none");
  });

  // "Still generating" was said of an invoice held back on purpose (ADR 0070), however long it had been held.
  it("says an invoice held back is being checked, or waits on a ruling for a credit visit, however long it has been", () => {
    expect(invoiceState(visit({ invoice_held: "checking" }), ended + 2 * HOUR)).toBe("checking");
    expect(invoiceState(visit({ invoice_held: "credit" }), ended + 48 * HOUR)).toBe("credit");
    expect(invoiceState(visit({ invoice_held: "credit", document_id: "d" }), ended)).toBe("open");
  });
});

const payment = (overrides: Record<string, unknown>) =>
  ({
    kind: "payment",
    date: "2030-09-10",
    status: "captured",
    visit: { id: "v", date: "2030-09-19", type: "service" },
    booking: null,
    purpose: "visit",
    charge: null,
    no_show: null,
    documents: { invoice: null, invoice_comes: null, fitted_on: null, receipt: null },
    ...overrides,
  }) as unknown as Extract<EntryDetail, { kind: "payment" }>;

/** A first fit paid for a week ahead, not yet a visit: being booked, or refunded before it became one. */
const booked = (underWay: boolean) =>
  payment({ visit: null, booking: { type: "first_fit", date: "2030-09-19", under_way: underWay } });

/** A custom order's payment, which names no visit, with no invoice yet. */
const ordered = (invoiceComes: "after_visit" | "never" | null, fittedOn: string | null = null) =>
  payment({
    visit: null,
    documents: { invoice: null, invoice_comes: invoiceComes, fitted_on: fittedOn, receipt: null },
  });

describe("a payment’s invoice not yet raised", () => {
  it("is raised once the visit is done, which it is not yet", () => {
    expect(missingInvoice(payment({}), "2030-09-12")).toBe("invoiceAfterVisit");
  });

  // A prepaid first fit a week away said "The invoice is taking longer than it should".
  it("comes after the visit for a booking still being made, which has no visit yet", () => {
    expect(missingInvoice(booked(true), "2030-09-12")).toBe("invoiceAfterVisit");
  });

  // A custom order's payment names no visit, and said its invoice was late from the minute it was paid.
  it("comes after the visit for a custom order until its fit, and is late where that was invoiced without it", () => {
    expect(missingInvoice(ordered("after_visit"), "2030-11-30")).toBe("invoiceAfterVisit");
    expect(missingInvoice(ordered(null), "2030-11-30")).toBe("invoiceLate");
  });

  // A fit invoiced late, or held as a draft, went on saying the invoice comes after a visit that was over.
  it("says of a custom order, once its fit is done, what it says of any visit", () => {
    expect(missingInvoice(ordered(null, "2030-09-19"), "2030-09-19")).toBe("invoice");
    expect(missingInvoice(ordered(null, "2030-09-19"), "2030-09-20")).toBe("invoice");
    expect(missingInvoice(ordered(null, "2030-09-19"), "2030-09-21")).toBe("invoiceLate");
    expect(documentsOf(ordered(null, "2030-09-19"))).toEqual(["invoice", "receipt"]);
  });

  it("is still generating on the visit’s day and the day after, and late after that", () => {
    expect(missingInvoice(payment({}), "2030-09-19")).toBe("invoice");
    expect(missingInvoice(payment({}), "2030-09-20")).toBe("invoice");
    expect(missingInvoice(payment({}), "2030-09-21")).toBe("invoiceLate");
  });
});

describe("a payment’s documents", () => {
  it("are the visit’s invoice and the receipt for a visit paid for", () => {
    expect(documentsOf(payment({}))).toEqual(["invoice", "receipt"]);
  });

  // A charge was kept for a visit that never happened, and a late fee is not the visit: the visit's invoice is
  // neither's, and one will never come for a cancelled visit.
  it("are the receipt alone for a charge, a late fee or an advance on a fit", () => {
    const charge = { change: "cancelled", at: "", visit_started_at: "", amount: 1 };
    expect(documentsOf(payment({ charge }))).toEqual(["receipt"]);
    expect(documentsOf(payment({ purpose: "late_fee" }))).toEqual(["receipt"]);
    expect(documentsOf(payment({ purpose: "advance" }))).toEqual(["receipt"]);
  });

  // A payment refunded in full offered "Tax invoice", which said it was taking longer than it should.
  it("are the receipt alone for a payment refunded in full, or a booking refunded before it became a visit", () => {
    expect(documentsOf(payment({ status: "refunded" }))).toEqual(["receipt"]);
    expect(documentsOf(booked(false))).toEqual(["receipt"]);
    expect(documentsOf(payment({ status: "partially_refunded" }))).toEqual(["invoice", "receipt"]);
    expect(documentsOf(booked(true))).toEqual(["invoice", "receipt"]);
  });

  it("are the receipt alone for a custom order from the moment it is refunded, before Razorpay confirms it", () => {
    expect(documentsOf(ordered("never"))).toEqual(["receipt"]);
    expect(documentsOf(ordered("after_visit"))).toEqual(["invoice", "receipt"]);
  });

  it("keep an invoice already issued when the payment is later refunded in full under the guarantee", () => {
    const invoiced = { invoice: "v", invoice_comes: null, fitted_on: null, receipt: "p" };
    expect(documentsOf(payment({ status: "refunded", documents: invoiced }))).toEqual(["invoice", "receipt"]);
    expect(documentsOf(payment({ purpose: "late_fee", documents: invoiced }))).toEqual(["receipt"]);
  });
});

describe("a refund still processing", () => {
  const refund = (date: string) => ({ kind: "refund", status: "created", date }) as unknown as Entry;

  it("is on time for Razorpay’s 5 to 7 working days, which are ten days at most", () => {
    expect(refundIsLate(refund("2030-09-10"), "2030-09-20")).toBe(false);
  });

  it("is late after that, and the client is told", () => {
    expect(refundIsLate(refund("2030-09-02"), "2030-09-20")).toBe(true);
  });

  it("is never late once processed", () => {
    expect(refundIsLate({ ...refund("2030-09-02"), status: "processed" } as Entry, "2030-09-20")).toBe(false);
  });
});
