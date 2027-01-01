// What the tables of refunds are for, in a line each (./schema-purposes.ts holds the rest).

export const REFUND_PURPOSES = {
  refunds: "The mirror of Razorpay's refunds, and where each stands in Books (ADR 0044).",
  refund_asks:
    "Each refund asked for, by its drawer's key or by what the system owes it for, kept before Razorpay is asked (ADR 0100).",
  refunds_owed:
    "What the system owes back for an add-on taken off, a cancelled fit's advance or a visit closed with its work not done, once each, until it is sent or left to Finance (ADR 0100).",
  dropped_orders:
    "The Checkout orders let go before they were paid, and a payment made on one since, given back once (ADR 0100).",
} as const;
