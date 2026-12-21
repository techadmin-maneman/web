// The readable copy's parts for what a client paid, got back and was given (./my-data.ts).

import { money, text, time, words, type Part } from "./my-data-fields.ts";

export const MONEY_PARTS = {
  payments: {
    title: "Payments",
    fields: {
      reference: text("Reference"),
      kind: words("For"),
      amount: money("Amount"),
      amount_ex_gst: money("Before GST"),
      gst_percent: text("GST, %"),
      method: words("Paid by"),
      card_network: words("Card"),
      status: words("Status"),
      refunded_amount: money("Refunded"),
      created_at: time("Started"),
      captured_at: time("Paid"),
    },
  },
  advance_links: {
    title: "Advances on a fit",
    fields: {
      product_name: text("Hair patch"),
      price: money("Fit price"),
      share_percent: text("Share, %"),
      amount: money("Advance"),
      short_url: text("Payment link"),
      sent_at: time("Link sent"),
      closes_at: time("Open until"),
      paid_at: time("Paid"),
      created_at: time("Asked for"),
    },
  },
  refunds: {
    title: "Refunds",
    fields: {
      payment: text("Of payment"),
      amount: money("Amount"),
      status: words("Status"),
      created_at: time("Asked for"),
      processed_at: time("Sent"),
    },
  },
  discount_codes: {
    title: "Discount codes",
    fields: {
      code: text("Code"),
      amount_off: money("Took off, before GST"),
      given_by: words("Entered by"),
      created_at: time("Entered"),
      removed_at: time("Taken off"),
      removed_by: words("Taken off by"),
    },
  },
  credits: {
    title: "Visit credits",
    fields: {
      kind: words("Entry"),
      visits: text("Visits"),
      expires_at: time("Expires"),
      created_at: time("When"),
    },
  },
  no_show_disputes: {
    title: "Charges you disputed",
    fields: {
      visit: time("Visit"),
      reason: text("Your reason"),
      created_at: time("Disputed"),
      ruling: words("Our ruling"),
      ruled_at: time("Ruled"),
    },
  },
} satisfies Readonly<Record<string, Part>>;
