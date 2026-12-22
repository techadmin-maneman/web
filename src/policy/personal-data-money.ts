// What a client paid and was asked to pay, as ./personal-data.ts answers for it: what their data export leaves out of
// each record, and what an erasure does to it.

import type { PersonalTable } from "./personal-data.ts";

export const MONEY_TABLES: Readonly<Record<string, PersonalTable>> = {
  payments: {
    leftOut: [
      "id",
      "reference_year",
      "reference_number",
      "person_id",
      "appointment_id",
      "razorpay_order_id",
      "razorpay_payment_id",
      "currency",
      "vpa_hash",
      "updated_at",
      "books_payment_id",
      "books_checked_at",
      "books_applied_at",
      "books_unapplied_at",
      "books_settled_at",
      "books_kept_invoice_id",
      "books_customer_id",
      "books_refused",
      "advance_link_id",
    ],
    whyLeftOut:
      "Our, Razorpay's and Books' keys, the currency (always rupees), a one-way hash of the UPI ID, which reads as nothing, and the words Books refused a payment with, which are about our books.",
    erasure: { why: "Kept for eight years, as the law asks of payments and invoices." },
  },
  advance_links: {
    leftOut: [
      "id",
      "person_id",
      "appointment_id",
      "tier",
      "amount_ex_gst",
      "gst_percent",
      "razorpay_link_id",
      "razorpay_payment_id",
      "refused_at",
      "asked_at",
      "fit_id",
      "sent_by",
      "updated_at",
    ],
    whyLeftOut:
      "Our and Razorpay's keys, the visit it was sent from and the fit it was taken off, the price code, which the hair patch's name says, its price before GST, when Razorpay would not make it or was last asked for it, and who sent it, which are our own record.",
    erasure: {
      blanks: ["short_url"],
      why: "The payment link's address goes, and one still open is cancelled at Razorpay; the advance stays with the payment it took.",
    },
  },
  pay_links: {
    leftOut: ["id", "person_id", "subject_kind", "subject_id"],
    whyLeftOut:
      "The token, which opens the link from our address and so is a key, not about them; and our keys for what it pays for, which `what` says in words.",
    erasure: { deletes: true, why: "The tokens go: a link of theirs no longer opens from our address." },
  },
};
