// A client's custom orders, on their Pieces tab (docs/decisions/0174-custom-orders.md). Only that panel reads it,
// loaded when the tab opens.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const customOrders = {
  title: "Custom orders",
  none: "None yet.",
  columns: ["Order", "Made to", "Price", "Status"],
  /** The actions' column, read aloud. */
  actions: "Actions",
  /** "CU-0007" */
  number: (number: number) => keptWhole(`CU-${String(number).padStart(4, "0")}`),
  /** Length by width: "10×8 in, 1B, 20% grey, 100% density" */
  spec: (order: {
    base_width_in: number;
    base_length_in: number;
    colour: string;
    grey_percent: number;
    density_percent: number;
  }) =>
    `${String(order.base_length_in)}×${String(order.base_width_in)} in, ${order.colour}, ${String(order.grey_percent)}% grey, ${String(order.density_percent)}% density`,
  statuses: {
    awaiting_payment: "Awaiting payment",
    paid: "Paid, being ordered",
    ordered: "Ordered",
    arrived: "Arrived",
    refunded: "Refunded in full",
    cancelled: "Cancelled",
  },
  link: "Payment link",
  /** "PO-0042": its purchase order, linked to Purchasing, while it is being ordered. */
  purchaseOrder: (number: number) => keptWhole(`PO-${String(number).padStart(4, "0")}`),
  /** "At National warehouse": where its piece waits for the fit, once it has arrived. */
  pieceAt: (place: string) => keptWhole(`At ${place}`),
  sendAgain: "Send link again",
  /** Asked before an order with its link out is cancelled: the link stops working. */
  cancelOrder: "Cancel order",
  cancelAsk: "Cancel this order? Its payment link stops working.",
  /** Asked before a free order is cancelled while its purchase order is a draft: the draft goes with it. */
  cancelFreeAsk: "Cancel this order? Its draft purchase order is cancelled too.",
  cancelYes: "Cancel the order",
  cancelling: "Cancelling…",
  cancelled: "Cancelled.",
  refund: "Refund in full",
  /** A paid order's row action, and the drawer it opens: "Refund CU-0007". */
  refundOpen: "Refund",
  refundLabel: (number: string) => keptWhole(`Refund ${number}`),
  refunded: "Refunded in full.",
  refundWhy: "Why",
  reasons: {
    not_ordered: "Not yet ordered",
    late: "Supplier late past the grace",
    failed_check: "Failed its check",
  },
  sent: "Link sent.",
  /** A supplier no longer offered, as an order's review names them. */
  theSupplier: "the supplier",
  /** The price of an order free with the client's paid first fit. */
  free: "Free",
  /** A paid order being ordered, by how it was paid: free with their fit, or by hand. */
  paidThus: {
    free: "Free with their fit, being ordered",
    upi: "Paid by UPI, being ordered",
    bank_transfer: "Paid by bank transfer, being ordered",
    cash: "Paid in cash, being ordered",
  } as Readonly<Record<string, string | undefined>>,
  /** An order paid by hand, refunded: ops paid it back from the bank. */
  refundedByBank: "Refunded in full by bank transfer",
  /** A payment made outside Razorpay, recorded on an unpaid order: in a drawer from its row. */
  pay: {
    open: "Record payment",
    title: (number: string) => keptWhole(`Record payment for ${number}`),
    amount: "Amount, Rs.",
    how: "How it came",
    choose: "Choose",
    ways: { upi: "UPI", bank_transfer: "Bank transfer", cash: "Cash" },
    reference: "Reference",
    referenceHint: "The UPI or bank reference, or the receipt book’s number for cash",
    paidOn: "Paid on",
    review: "Review",
    /** "Rs. 45,000 paid by UPI on Wed 22 Sep, reference 435218907761." */
    paid: (amount: string, how: string, day: string, reference: string) =>
      keptWhole(`${amount} ${how} on ${day}, reference ${reference}.`),
    paidHow: { upi: "paid by UPI", bank_transfer: "paid by bank transfer", cash: "paid in cash" } as Readonly<
      Record<string, string | undefined>
    >,
    receipt: "Their receipt goes to them on WhatsApp.",
    /** "PO to Lumina Hair Co is drafted, for one hair patch at USD 150." */
    poDrafted: (supplier: string, price: string) =>
      keptWhole(`PO to ${supplier} is drafted, for one hair patch at ${price}.`),
    /** A payment by hand is the order's whole price, and no other: "Only the order’s price, Rs. 45,000." */
    onlyPrice: (price: string) => keptWhole(`Only the order’s price, ${price}.`),
    recorded: "Payment recorded. Their receipt is on its way.",
  },
  /** A refund paid back from the bank, recorded on an order paid by hand: the Refund drawer's boxes for it. */
  handRefund: {
    /** "Paid by UPI, so it can’t go back through Razorpay. Pay Rs. 45,000 back from the bank, then record it here." */
    note: (how: string, amount: string) =>
      keptWhole(`${how}, so it can’t go back through Razorpay. Pay ${amount} back from the bank, then record it here.`),
    paidThus: { upi: "Paid by UPI", bank_transfer: "Paid by bank transfer", cash: "Paid in cash" } as Readonly<
      Record<string, string | undefined>
    >,
    reference: "Bank reference",
    paidBackOn: "Paid back on",
    /** "Rs. 45,000 paid back on Fri 24 Sep, bank reference HDFCN27092291553." */
    paidBack: (amount: string, day: string, reference: string) =>
      keptWhole(`${amount} paid back on ${day}, bank reference ${reference}.`),
    /** "PO-0042 to Lumina Hair Co is cancelled." */
    poCancelled: (po: string, supplier: string) => keptWhole(`${po} to ${supplier} is cancelled.`),
    told: "They’re told on WhatsApp that it’s on its way back.",
    onlyOnceSent: "Record it only once the money has left the bank.",
    recorded: "Refund recorded. They’re told on WhatsApp.",
  },
  raise: {
    open: "Raise a custom order",
    title: "New custom order",
    madeTo: "Made to their profile",
    supplier: "Supplier",
    supplierPrice: (currency: string) => keptWhole(`Supplier’s price, ${currency}`),
    amount: "Price to the client, Rs.",
    promised: "Promised by (optional)",
    note: "Note (optional)",
    send: "Raise and send the link",
    raised: "Raised. The payment link is on its way to them.",
    /** For a client whose first fit is paid: what they pay, in the price's place. */
    priceLabel: "Price to the client",
    /** "Free: their first fit was paid on Sun 12 Sep" */
    freeWith: (day: string) => keptWhole(`Free: their first fit was paid on ${day}`),
    sendFree: "Raise and draft the order",
    raising: "Raising…",
    raisedFree: "Raised. Its purchase order is drafted.",
  },
  errors: {
    profile: "Complete their hair profile first.",
    supplier_id: "That supplier is retired. Choose another.",
    order_state: changed("That order has moved on."),
    refund_not_due: "That reason doesn’t hold for this order yet.",
    refund_asked: changed("A refund of this payment may be on its way. Try again in a few minutes."),
    amount: "At least Rs. 1. Rs. 0 is only for a client whose first fit is paid.",
    fit_unpaid: "Their first fit no longer counts as paid. Set a price.",
    reference: "Letters and digits only, 4 to 60.",
    reference_used: "That reference is recorded already.",
    paid_on: "A day from when it was raised to today.",
    refunded_on: "A day from when it was paid to today.",
    unavailable: "Refund failed. Refund it in Razorpay.",
    not_found: "That client is outside your places.",
    invalid_request: "Check the order.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
