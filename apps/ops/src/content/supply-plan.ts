// Operations · Supply plan (docs/decisions/0180-supply-plan.md). No design draws it; every word here is ours. Only the
// Supply plan page reads it, loaded when it opens.

import { amountOf, pluralOf } from "@maneman/web-kit/figures";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const supplyPlan = {
  title: "Supply plan",
  transfers: "Transfers",
  orders: "Orders",
  /** The panel that says so when no line waits on a decision. */
  toApprove: "To approve",
  /** Beside the title: the lines still to approve. */
  linesToApprove: (count: number) => keptWhole(`${String(count)} to approve`),
  none: "Nothing to approve.",
  /** Items whose supplier's lead time, and a period, run past the forecast, which the plan cannot see beyond. */
  pastHorizon: (items: readonly { readonly name: string; readonly days: number }[], forecastDays: number) =>
    keptWhole(
      `The ${String(forecastDays)}-day forecast is too short for ` +
        `${items.map((item) => `${item.name} (${String(item.days)} days)`).join(", ")}. Raise “Forecast ahead by” ` +
        "in Settings, Supply plan.",
    ),
  transferColumns: ["Item", "From", "To", "For", "Quantity", "Status"],
  orderColumns: ["Item", "Supplier", "For", "Quantity", "Status"],
  /** The column of quantities, set right as figures are. */
  quantityColumn: "Quantity",
  find: "Find an item, place or supplier",
  openLine: (name: string) => keptWhole(`Decide ${name}`),
  /** "Needs 150 ml for visits and 100 ml in hand; holds 90 ml": the need, rounded up, the spare, and what it holds. */
  why: (line: { need: number; safety: number; usable: number; unit: string }) =>
    keptWhole(
      `Needs ${amountOf(Math.ceil(line.need), line.unit)} for visits and ${amountOf(Math.ceil(line.safety), line.unit)} in hand; holds ${amountOf(line.usable, line.unit)}`,
    ),
  everyCity: "All cities",
  quantity: (name: string, sku: string) => keptWhole(`Quantity of ${name} (${pluralOf(sku)})`),
  approve: "Approve",
  /** The lines that go to one place, or come from one supplier, together. */
  group: {
    title: (where: string, count: number) => keptWhole(count === 1 ? where : `${where} · ${String(count)} lines`),
    approveAll: (count: number) => keptWhole(`Approve all ${String(count)}`),
    check: (count: number, where: string) =>
      keptWhole(`Approve ${String(count)} lines for ${where} at the quantities proposed?`),
    approved: (count: number) => keptWhole(`${String(count)} lines approved.`),
  },
  reject: "Reject",
  why_label: "Reason",
  confirmReject: "Reject it",
  draft: "Draft again",
  drafted: "Drafted again from the latest forecast.",
  approvedSaid: "Approved. Its order is drafted in Purchasing, to approve there.",
  rejectedSaid: "Rejected.",
  states: { proposed: "To decide", approved: "Approved", rejected: "Rejected" },
  /** An order line approved: the purchase order it drafted, which Purchasing approves. */
  draftedAs: (number: string) => keptWhole(`Drafted as ${number}, to approve in Purchasing`),
  /** "PO-0007" */
  order: (number: number) => keptWhole(`PO-${String(number).padStart(4, "0")}`),
  forecast: {
    title: "Forecast",
    city: "City",
    none: "No forecast yet.",
    empty: (city: string) => keptWhole(`Nothing expected in ${city}.`),
    /** "Run 21 Sep 2026. Expected use in each 7-day period, the high case beneath." */
    note: (days: number, ranOn: string) =>
      keptWhole(`Run ${ranOn}. Expected use in each ${String(days)}-day period, the high case beneath.`),
    /** Every period of the latest run is over: the hourly job runs the next. */
    stale: (ranOn: string) =>
      keptWhole(`The last forecast, run ${ranOn}, is out of date. The next runs within the hour.`),
    item: "Item",
    /** "up to 7" */
    high: (figure: string) => keptWhole(`up to ${figure}`),
  },
  accuracy: {
    title: "Accuracy",
    none: "Measured once a forecast’s first period has passed.",
    periodColumns: ["Period from", "Expected", "Used", "Off by", "Bias", "Within high case"],
    /** Above the table: how far off each period was, a bar each. */
    chart: "How far off each period was",
    itemColumns: ["Item", "Expected", "Used", "Off by", "Bias"],
    /** "18%" */
    percent: (value: number) => keptWhole(`${String(value)}%`),
    /** "+4%", "−7%" */
    bias: (value: number) => keptWhole(value < 0 ? `−${String(-value)}%` : `+${String(value)}%`),
  },
  events: {
    title: "Events that change demand",
    none: "No events ahead.",
    columns: ["Event", "City", "Days", "Change", ""],
    /** "+20%", "−10%" */
    change: (percent: number) => keptWhole(percent < 0 ? `−${String(-percent)}%` : `+${String(percent)}%`),
    /** "1 Nov to 15 Nov 2026" */
    days: (from: string, to: string) => keptWhole(from === to ? from : `${from} to ${to}`),
    remove: (name: string) => keptWhole(`Remove ${name}`),
    removeShort: "Remove",
    removed: "Event taken off.",
    add: "Add an event",
    name: "Event",
    city: "City",
    startsOn: "Starts",
    endsOn: "Ends",
    percent: "Change in demand, %",
    save: "Add event",
    added: "Event added.",
    errors: {
      ends_on: "It ends before it starts.",
      city: "We don’t serve that city.",
      not_found: changed("That event is gone."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  errors: {
    order_state: changed("That line is decided already, or no forecast has run."),
    not_found: changed("That line is gone."),
    invalid_request: changed("That couldn’t be made: stock or the supplier moved since."),
    supplier_id: "That supplier is retired. Reject the line, or draft again.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
