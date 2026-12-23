import { keptWhole } from "@maneman/web-kit/kept-whole";
import { tables } from "./common.ts";
// Money › Payments, the ledger: every payment over a period and the links still unpaid, in the redesign's words where
// it draws them.

export const ledger = {
  title: "Payments",
  /** No payment came in the dates shown, before any search. */
  noneInRange: "No payments between these dates.",
  /** The period the payments are read for, said aloud. */
  between: "Payments between",
  narrow: "Filter payments",
  /** The ledger's search box, as the redesign words it. */
  find: "Client or reference",
  export: "Download CSV",
  /** The file's name: "payments-2026-09-01-to-2026-09-30.csv". */
  fileName: (from: string, to: string) => `payments-${from}-to-${to}.csv`,
  /** Beside the title: the days listed, one day said once. */
  counted: (from: string, to: string) => (from === to ? from : `${from} to ${to}`),
  failed: "Couldn’t load the payments.",
  payments: {
    title: "Payments",
    columns: ["Date", "Reference", "Client", "For", "Method", "Amount", "Refunded", "Status", "In the books"] as const,
    /** The last row: the payments taken, so one that failed or is still processing is not in it. */
    total: "Total paid",
    /** The last column, named aloud only: a refund given from the row. */
    refund: "Refund",
    /** The status of a payment with a refund on its way, over how much. */
    refundProcessing: "Refund processing",
    more: (cap: number) => keptWhole(`Showing the latest ${String(cap)}. Choose fewer days to see the rest.`),
  },
  kinds: { visit: "Visit", late_fee: "Late fee", custom_order: "Custom order", advance: "Advance" } as Readonly<
    Record<string, string | undefined>
  >,
  methods: {
    upi: "UPI",
    card: "Card",
    netbanking: "Net banking",
    wallet: "Wallet",
    emi: "EMI",
    paylater: "Pay later",
    bank_transfer: "Bank transfer",
    cash: "Cash",
  } as Readonly<Record<string, string | undefined>>,
  statuses: {
    authorized: "Processing",
    captured: "Paid",
    failed: "Failed",
    refunded: "Refunded",
    partially_refunded: "Partly refunded",
  } as Readonly<Record<string, string | undefined>>,
  links: {
    title: "Payment links not paid",
    columns: ["Made", "Reference", "Client", "Amount", "State"],
    total: tables.total,
    none: "Every link is paid.",
    states: { sent: "Sent", unsent: "Not sent", refused: "Refused by Razorpay", closed: "Closed unpaid" },
  },
};
