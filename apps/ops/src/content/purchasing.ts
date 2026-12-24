// Operations · Purchasing (docs/decisions/0166-purchase-orders.md, 0169-supplier-claims.md). No design draws it;
// every word here is ours. Only the Purchasing page reads it, loaded when it opens.

import { amountOf, pluralOf, quantity } from "@maneman/web-kit/figures";
import { changed, FAILED, LATEST, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** "Rs. 650 a bottle"; a piece's, "Rs. 8,900 each". */
const priceOfOne = (price: string, sku: string) =>
  sku === "piece" ? `${price} each` : `${price} ${/^[aeiou]/.test(sku) ? "an" : "a"} ${sku}`;

/** "Quantity (bottles)"; of pieces, "Quantity". */
const inSku = (label: string, sku: string) => keptWhole(sku === "piece" ? label : `${label} (${pluralOf(sku)})`);

/** What anything on the page is refused for. */
const ERRORS = {
  supplier_id: changed("That supplier is retired or gone."),
  lines: "Each item once, at least its minimum.",
  rate_micro_rupees: "Give the rupee rate for this currency.",
  qc_failed_points: "Tick what they failed.",
  order_state: changed("That order has moved on."),
  same_approver: "You gave its first approval. Another Operations manager gives the second.",
  custom_order: "A client’s custom order is on this order. Cancel the custom order, which refunds them.",
  claim_state: changed("That claim has moved on."),
  return_settled: changed("That hair patch is settled already."),
  out_of_warranty: "Its warranty has ended. Write it off instead.",
  credit_amount: "Give the credit.",
  photo_id: "Add a photo of the hair patch.",
  photo_invalid_file: "That photo couldn’t be read. Try another.",
  busy: "Photos are paused. Try again later.",
  not_found: changed("That order is gone."),
  invalid_request: "Each line needs an item, a quantity of 1 or more and a price.",
  not_permitted: NOT_PERMITTED,
  offline: OFFLINE,
  unconfirmed: UNCONFIRMED,
  unknown: FAILED,
};

export const purchasing = {
  title: "Purchasing",
  orders: "Orders",
  /** The switch between the orders and the claims. */
  show: "Show",
  /** What waits on someone, over the lists. */
  figures: {
    to_approve: "To approve",
    to_send: "To send",
    late: "Late",
    claims: "Open claims",
    onTheirWay: (count: number) => keptWhole(`Of ${String(count)} on their way`),
    toSettle: (count: number) => keptWhole(`${String(count)} ${count === 1 ? "hair patch" : "hair patches"} to settle`),
  },
  // Open orders first, each group newest first, with the day it was drafted: the numbers are random to suppliers.
  columns: {
    order: "Order",
    drafted: "Drafted",
    supplier: "Supplier",
    place: "Delivered to",
    state: "Status",
    received: "Received",
    expected: "Expected",
    total: "Total",
  },
  /** "Drafted 19 Dec", beneath the order's number. */
  draftedOn: (day: string) => keptWhole(`Drafted ${day}`),
  /** "1 of 2 items": those received whole. */
  itemsIn: (whole: number, all: number) =>
    keptWhole(`${String(whole)}\u00a0of\u00a0${String(all)} ${all === 1 ? "item" : "items"}`),
  /** "Received 1 of 2 items", on a phone's line for an order. */
  receivedOf: (items: string) => `Received ${items}`,
  /** What an order past its expected day is, and how the list narrows to those. */
  late: "Late",
  notLate: "Not late",
  /** The total's name where some of the orders it is under are cancelled. */
  totalOn: "Total, less cancelled",
  find: "Find an order or supplier",
  none: "No orders yet.",
  /** "PO-0007" */
  number: (number: number) => keptWhole(`PO-${String(number).padStart(4, "0")}`),
  states: {
    drafted: "Awaiting approval",
    approved: "Approved",
    sent: "Sent",
    part_received: "Part received",
    received: "Received",
    closed: "Closed",
    cancelled: "Cancelled",
  },
  awaitingSecond: "Awaiting a second approver",
  /** "Custom order CU-0042 for Nitin Kumar": the client whose custom order it was drafted for (none once erased). */
  customFor: (order: number, client: string | null) => {
    const number = `CU-${String(order).padStart(4, "0")}`;
    return client === null ? `Custom order ${number}` : `Custom order ${number} for ${client}`;
  },
  open: (number: string) => keptWhole(`Open ${number}`),
  order: {
    lines: ["Item", "Quantity", "Price each", "Line total"],
    /** "Rs. 27,800 + Rs. 5,004 GST. Total Rs. 32,804", or the total alone where no GST is charged. */
    total: (before: string, gst: string | null, total: string) =>
      keptWhole(gst === null ? `Total ${total}` : `${before} + ${gst} GST. Total ${total}`),
    expected: (date: string) => keptWhole(`Expected\u00a0${date}`),
    approve: "Approve",
    secondApprove: "Give second approval",
    send: "Mark sent",
    /** What is asked before each, and the button that does it, with the sum or the order. */
    askApprove: (number: string) => keptWhole(`Approve ${number}?`),
    approveTotal: (total: string) => keptWhole(`Approve ${total}`),
    askSend: (number: string) => keptWhole(`Mark ${number} sent?`),
    sendNumber: (number: string) => keptWhole(`Mark ${number} sent`),
    print: "Print",
    cancel: "Cancel order",
    reason: "Reason",
    confirmCancel: "Cancel the order",
    approved: "Approved.",
    /** Approve gone after the first of two approvals: who gives the second. */
    yoursFirst: "You gave its first approval. Another Operations manager gives the second.",
    sent: "Marked sent.",
    cancelled: "Cancelled.",
    cancelledWhy: (reason: string) => keptWhole(`Cancelled: ${reason}`),
  },
  draft: {
    title: "New order",
    supplier: "Supplier",
    item: "Item",
    quantity: (sku: string) => inSku("Quantity", sku),
    addLine: "Add a line",
    remove: "Remove",
    removeLine: (name: string) => keptWhole(`Remove ${name}`),
    /** "At least 24, in packs of 12. Rs. 650 a bottle." */
    minimum: (minimum: number, pack: number, sku: string, price: string) => {
      const packs = pack > 1 ? `, in packs of ${quantity(pack)}` : "";
      const least = minimum > 1 || pack > 1 ? `At least ${quantity(minimum)}${packs}. ` : "";
      return keptWhole(`${least}${priceOfOne(price, sku)}.`);
    },
    /** A price far above what Items say one costs: most often a pack's price typed as one's. */
    farAbove: (price: string, sku: string, times: number, cost: string) =>
      keptWhole(
        `${priceOfOne(price, sku)} is ${String(times)} times what Items say one costs (${cost}). Check it’s the price of one.`,
      ),
    expected: "Expected on (optional)",
    note: "Note (optional)",
    send: "Draft order",
    drafted: "Drafted.",
    noItems: "This supplier lists nothing yet. Add its items in Suppliers.",
    /** A line's hint where the supplier's item has no price yet. */
    noPrice: "No price",
    deliveredTo: "Delivered to",
    /** A hub or stockroom with no delivery address yet, under Delivered to. */
    notSet: "Not set",
    unpriced: (item: string, supplier: string) =>
      keptWhole(`${item} has no price from ${supplier}. Set its price on the supplier first.`),
    /** Changing where an approved order goes, refused to one who may only draft. */
    approvedOnly: "Only an Operations manager can change where an approved order goes.",
    noAddress: (place: string) => keptWhole(`${place} has no delivery address. Set it in Stock, Places first.`),
  },
  /** The printed order (./OrderSheet.tsx): from us, to the supplier, and what to deliver where. */
  sheet: {
    title: "Purchase order",
    /** An order's link that names none this login can open, as a client's and a supplier's page say it. */
    missing: "No order at this link.",
    date: "Date",
    from: "From",
    supplier: "To",
    gstin: (gstin: string) => keptWhole(`GSTIN ${gstin}`),
    registeredOffice: "Registered office",
    cin: (cin: string) => keptWhole(`CIN ${cin}`),
    deliverTo: "Deliver to",
    /** "24 bottles (2 packs of 12)" */
    quantity: (quantity: number, sku: string, pack: number | null) =>
      pack === null || pack <= 1 || quantity % pack !== 0
        ? amountOf(quantity, sku)
        : `${amountOf(quantity, sku)} (${amountOf(quantity / pack, "pack")} of ${String(pack)})`,
    columns: ["Their code", "Item", "Quantity", "Price each", "Line total"],
    /** Before the line's total, on an order with GST: "18%". */
    gst: "GST",
    gstRate: (percent: number) => keptWhole(`${String(percent)}%`),
    payment: (days: number) => keptWhole(days === 0 ? "Payment: on delivery" : `Payment: ${String(days)} days`),
    approvedBy: (who: string) => keptWhole(`Approved by ${who}`),
  },
  /** What a printed order says of us, which a manager sets once. */
  letterhead: {
    title: "Letterhead",
    missing: "Set the letterhead to print orders.",
    /** The banner's way to the letterhead's drawer, and the page's action once it is set. */
    set: "Set it",
    legalName: "Legal name",
    registeredOffice: "Registered office",
    cin: "CIN",
    gstin: "GSTIN (optional)",
    deliverTo: "Deliver to",
    deliverHint: "The address, as it prints, a line at a time.",
    none: "None",
    save: "Save letterhead",
    saved: "Letterhead saved.",
    errors: {
      legal_name: "Give the legal name, 2 to 120 characters.",
      registered_office: "Give the address, 5 to 400 characters.",
      cin: "A CIN is 21 characters, like U74999DL2026PTC123456.",
      gstin: "A GSTIN is 15 characters, like 06AABCM1234A1Z5.",
      deliver_to: "Give the address, 5 to 400 characters.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  /**
   * What a hair system is checked against as it arrives, at Settings › Purchasing: each check added, renamed, switched
   * off, or deleted while no claim names it. A receipt and a claim name each by the name ops gave it.
   */
  points: {
    panel: "Checks on a hair patch that arrives",
    columns: { name: "Check", checked: "Checked" },
    name: "Name",
    checked: "Checked on arrival",
    yes: "Yes",
    no: "No",
    add: "Add a check",
    addButton: "Add",
    added: "Check added.",
    deleted: "Check deleted.",
    /** At a check's foot, where a claim names it. */
    inUse: "A claim names this check. Switch it off instead.",
    errors: {
      not_permitted: NOT_PERMITTED,
      name: "Up to 40 characters.",
      taken: "Another check has that name.",
      not_found: changed("That check is gone."),
      in_use: "A claim names this check. Switch it off instead.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  receive: {
    open: "Receive",
    title: "What arrived",
    received: (sku: string) => inSku("Accepted", sku),
    damaged: "Damaged",
    failed: "Failed check",
    /** Over the checks a hair system's failed pieces failed. */
    failedPoints: "What they failed",
    /** Under the checks while none is ticked. */
    tickOne: "Tick at least one.",
    lot: "Lot (optional)",
    expires: "Expires (optional)",
    invoice: "Supplier invoice (optional)",
    rate: (currency: string) => keptWhole(`Rupees to one ${currency}`),
    freight: "Freight, Rs.",
    // The IGST paid on an import is claimed back as input credit, so only customs duty goes into the stock's cost.
    duty: "Duty, without IGST, Rs.",
    clearing: "Clearing, Rs.",
    send: "Record receipt",
    sending: "Recording…",
    done: "Received. Print the labels on the Stock page.",
    close: "Close short",
    closed: "Closed short.",
    /** What a receipt is refused for, some of it in words of its own. */
    errors: {
      ...ERRORS,
      lines: "At least one, and no more than was ordered.",
      lot_code: "Up to 40 characters.",
      expires_on: "Give a date.",
      supplier_invoice: "That invoice has been received already.",
      /** What its pieces failed, refused though what is still ticked can be sent. */
      checks_changed: `The checks have changed. ${LATEST}`,
    },
  },
  receipts: {
    title: "Receipts",
    /** "21 Sep · INV-88" */
    line: (date: string, invoice: string | null) => keptWhole(invoice === null ? date : `${date} · ${invoice}`),
    /** "Solvent: 24 accepted, 2 damaged · Rs. 55 landed" */
    item: (line: { name: string; received: number; damaged: number; failed: number; landed: string | null }) =>
      keptWhole(
        [
          `${line.name}: ${String(line.received)} accepted`,
          line.damaged > 0 ? `${String(line.damaged)} damaged` : null,
          line.failed > 0 ? `${String(line.failed)} failed check` : null,
        ]
          .filter((part) => part !== null)
          .join(", ") + (line.landed === null ? "" : ` · ${line.landed} landed`),
      ),
  },
  claims: {
    title: "Claims",
    columns: ["Claim", "Supplier", "Item", "Reason", "Status", "In the books", "Drafted", "Value"] as const,
    /** The total's name where some of the claims it is under were rejected or withdrawn. */
    totalOn: "Total, less rejected and withdrawn",
    find: "Find a claim or item",
    none: "No claims.",
    /** As an order's link says it (sheet.missing). */
    missing: "No claim at this link.",
    /** "CL-0007" */
    number: (number: number) => keptWhole(`CL-${String(number).padStart(4, "0")}`),
    open: (number: string) => keptWhole(`Open ${number}`),
    reasons: { damaged: "Damaged", qc_failed: "Failed check", warranty: "Under warranty" },
    states: {
      drafted: "Drafted",
      sent: "Sent",
      accepted: "Accepted",
      rejected: "Rejected",
      withdrawn: "Withdrawn",
    },
    outcomes: { credit: "Credited", replacement: "Replaced" },
    /** "Solvent × 2", or a piece's own "Mane Man Essential 8x10", its code beneath. */
    item: (name: string, quantity: number, piece: string | null) =>
      keptWhole(piece === null ? `${name} × ${String(quantity)}` : name),
    from: (order: string) => keptWhole(`From ${order}`),
    note: "Note (optional)",
    /** Each step's own words, read in its drawer; `noted` on a claim from before they were kept apart. */
    sentWith: "Sent with",
    settledWith: "Settled with",
    withdrawnFor: "Withdrawn for",
    noted: "Note",
    send: "Mark sent",
    withdraw: "Withdraw",
    why: "Reason for withdrawing",
    confirmWithdraw: "Withdraw the claim",
    /** Only a supplier in rupees may charge GST. */
    credit: (currency: string) => keptWhole(`Credit${currency === "INR" ? " before GST" : ""}, ${currency}`),
    creditUpTo: (most: string) => keptWhole(`Enter an amount, up to ${most}.`),
    credited: "Record credit",
    replaced: "Replaced",
    rejected: "Rejected",
    sentSaid: "Marked sent.",
    withdrawnSaid: "Withdrawn.",
    settledSaid: "Settled.",
  },
  returns: {
    title: "Returned hair patches",
    columns: ["Hair patch", "Item", "Returned", "Handed in at", "Warranty"] as const,
    /** The column of a piece's buttons, named aloud only. */
    settle: "Settle",
    find: "Find a hair patch or item",
    noItem: "No item on record",
    claimLabel: (piece: string) => keptWhole(`Claim for ${piece}`),
    writeOffLabel: (piece: string) => keptWhole(`Write off ${piece}`),
    none: "Nothing to settle.",
    until: (date: string) => keptWhole(`Until ${date}`),
    ended: (date: string) => keptWhole(`Ended ${date}`),
    unknown: "No supplier on record",
    claim: "Claim",
    writeOff: "Write off",
    why: "Reason",
    confirmWriteOff: "Write it off",
    claimed: "Claim drafted. It’s in Claims.",
    writtenOff: "Written off.",
  },
  scorecard: {
    note: "The last twelve months.",
    columns: [
      "Supplier",
      "Orders",
      "On time, in full",
      "Lead time",
      "Failed check",
      "Damaged",
      "Claims won",
      "Credited",
    ] as const,
    percent: (value: number | null) => keptWhole(value === null ? "" : `${String(value)}%`),
    /** "13.5 days (promised 14)", or "12 days" where nothing was promised. */
    days: (actual: number | null, promised: number | null) => {
      if (actual === null) return "";
      const days = `${String(actual)} ${actual === 1 ? "day" : "days"}`;
      return promised === null ? days : `${days} (promised ${String(promised)})`;
    },
    claims: (accepted: number, settled: number) =>
      keptWhole(settled === 0 ? "" : `${String(accepted)} of ${String(settled)}`),
  },
  photo: {
    writeOff: "Photo of the hair patch",
    claim: "Photo for the supplier (optional)",
    alt: "The photo",
    remove: "Remove photo",
    storing: "Storing the photo…",
    photo: "Photo",
    view: "View photo",
  },
  errors: ERRORS,
};
