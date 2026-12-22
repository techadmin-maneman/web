// What the Zoho contract probe takes as the invoices a Books payment paid (scripts/lib/books-invoices-paid.ts).

import { describe, expect, it } from "vitest";
import { invoicePaidBy, isOnAnInvoice } from "../../../scripts/lib/books-invoices-paid.ts";
import listed from "../../fixtures/vendors/books/payments-by-reference.json" with { type: "json" };

describe("a payment on an invoice", () => {
  it("is one with some of it neither unused nor refunded", () => {
    expect(isOnAnInvoice({ amount: 300, unused_amount: 0 })).toBe(true);
    expect(isOnAnInvoice({ amount: 300, unused_amount: 299.99, bcy_refunded_amount: 0 })).toBe(true);
    expect(isOnAnInvoice({ amount: 300, unused_amount: 300 })).toBe(false);
    expect(isOnAnInvoice({ amount: 300, unused_amount: 100, bcy_refunded_amount: 200 })).toBe(false);
  });

  it("is not the refunded payment Books itself listed", () => {
    expect(listed.customerpayments.map(isOnAnInvoice)).toEqual([false]);
  });
});

describe("the invoice it paid", () => {
  it("is the first the adapter's own list names", () => {
    expect(invoicePaidBy({ payment: { invoices: [{ invoice_id: "inv-1", amount_applied: 300 }] } })).toBe("inv-1");
  });

  it("fails where Books names the list otherwise, leaves it empty or leaves it out", () => {
    const otherwise = { payment: { payment_id: "bp-1", applied_invoices: [{ invoice_id: "inv-1" }] } };
    expect(() => invoicePaidBy(otherwise)).toThrow(/names none under payment\.invoices; its lists: applied_invoices$/);
    expect(() => invoicePaidBy({ payment: { invoices: [] } })).toThrow(/names none under payment\.invoices/);
    expect(() => invoicePaidBy({})).toThrow(/its lists: none$/);
  });
});
