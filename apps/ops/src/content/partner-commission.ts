// The Partner commission page's words (Finance; docs/decisions/0124-partner-statements.md). The page imports them
// itself, so they stay out of the console's first load.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const partnerCommission = {
  /** The payout refused, with the most one payment may be. */
  amountUpTo: (most: string) => keptWhole(`Enter whole rupees, up to ${most}.`),
  title: "Partner commission",
  /** The panel's own title, which the page's would repeat, as Technician pay's "Pay for the month" is. */
  monthTitle: "Commission for the month",
  find: "Find a partner",
  month: "Month",
  soFar: (month: string) => keptWhole(`${month}, so far`),
  none: "Nothing this month.",
  download: "Download month",
  downloadName: (month: string) => `partner-commission-${month}.csv`,
  columns: {
    partner: "Partner",
    fitted: "Fits",
    earned: "Earned",
    takenBack: "Taken back",
    due: "Due",
    paid: "Paid",
    reference: "Reference",
    owed: "Owed",
    actions: "Actions",
  },
  paid: (amount: string, day: string) => keptWhole(`${amount} · ${day}`),
  statement: "Statement",
  statementLabel: (name: string) => keptWhole(`Download the statement for ${name}`),
  statementName: (code: string, month: string) => keptWhole(`statement-${code}-${month}.csv`),
  record: "Record payment",
  recordLabel: (name: string) => keptWhole(`Record the payment to ${name}`),
  deletePayment: "Delete payment",
  deletePaymentLabel: (name: string) => keptWhole(`Delete the payment to ${name}`),
  /** What the delete asks about: "the payment to Looks Salon for September 2026". */
  paymentTo: (name: string, month: string) => keptWhole(`the payment to ${name} for ${month}`),
  form: {
    title: (name: string, month: string) => keptWhole(`Payment to ${name}, ${month}`),
    amount: "Paid, Rs.",
    paidOn: "Paid on",
    reference: "Reference",
    add: "Record",
  },
  /** Said beneath the boxes before a payment is recorded. */
  check: {
    short: (due: string) => keptWhole(`Less than the ${due} due.`),
  },
  done: { recorded: "Payment recorded.", deleted: "Payment deleted." },
  /** The statement a partner is sent: days and amounts, never a client. */
  statementFile: {
    partner: "Partner",
    month: "Month",
    head: ["Day", "Line", "Commission (Rs.)"],
    fitted: "Friend fitted",
    takenBack: "Taken back: first fit refunded",
    due: "Due for the month",
    paid: (day: string, reference: string) => keptWhole(`Paid ${day}, reference ${reference}`),
  },
  /** The month's file, a row each partner, for the payout tool. */
  monthFile: [
    "Partner",
    "Code",
    "Fits",
    "Earned (Rs.)",
    "Taken back (Rs.)",
    "Due (Rs.)",
    "Paid (Rs.)",
    "Paid on",
    "Reference",
    "Owed (Rs.)",
  ],
  errors: {
    month: "Only a month that has ended.",
    paid_on: "A day from the month’s first to today.",
    amount: "Enter whole rupees.",
    reference: "The payout’s reference, in letters and digits.",
    taken: changed("Already recorded for this month."),
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
