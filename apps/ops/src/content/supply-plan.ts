// Operations · Supply plan (docs/decisions/0180-supply-plan.md). No design draws it; every word here is ours. Only the
// Supply plan page reads it, loaded when it opens.

import { amountOf, pluralOf, quantity } from "@maneman/web-kit/figures";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";

export const supplyPlan = {
  title: "Supply plan",
  transfers: "Transfers",
  orders: "Orders",
  /** The switch between the page's three views, named by it, by the forecast's title and by this. */
  view: "View",
  eventsView: "Events",
  /** The view of the lines that wait on a decision, and its panel that says so when none does. */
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
  /** A line's columns: its item; for a transfer, where from; its figures; and for an order, what it costs. */
  columns: {
    item: "Item",
    from: "From",
    visits: "Needs for visits",
    hand: "Needs in hand",
    holds: "Holds",
    quantity: "Quantity",
    cost: "Cost",
  },
  city: "City",
  /** A line on a phone, beneath its item: "From National warehouse · 412 ml for visits · holds 60 ml". */
  row: (line: { from: string | null; need: string; holds: string; cost: string | null }) =>
    keptWhole(
      dotted(
        line.from === null ? null : `From ${line.from}`,
        `${line.need} for visits`,
        `holds ${line.holds}`,
        line.cost,
      ),
    ),
  find: "Find an item, place or supplier",
  openLine: (name: string) => keptWhole(`Decide ${name}`),
  /** A technician's kit, by whose it is. */
  kitOf: (technician: string) => `${technician}’s kit`,
  /** An opened line: beneath its item where it goes or whom it is bought from, then what it rests on. */
  line: {
    to: (place: string) => keptWhole(`To ${place}`),
    from: (supplier: string) => keptWhole(`From ${supplier}`),
    city: "For",
    short: "Short by",
    proposed: "Proposed",
    status: "Status",
    /** Beneath the quantity: "Rs. 21,600 at Rs. 900 a bottle", or the price alone while no quantity is typed. */
    costs: (cost: string | null, price: string, sku: string) =>
      keptWhole(cost === null ? `${price} a ${sku}` : `${cost} at ${price} a ${sku}`),
  },
  everyCity: "All cities",
  quantity: (name: string, sku: string) => keptWhole(`Quantity of ${name} (${pluralOf(sku)})`),
  approve: "Approve",
  /** The lines that go to one place, or come from one supplier, together. */
  group: {
    /** "Velvet Adhesives · 2 lines · Rs. 27,600": where, how many where it is more than one, and what orders cost. */
    title: (where: string, count: number, cost: string | null) =>
      keptWhole(dotted(where, count === 1 ? null : `${String(count)} lines`, cost)),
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
  approvedSaid: { transfer: "Approved.", order: "Approved. Now approve its order in Purchasing." },
  rejectedSaid: "Rejected.",
  /** The lines decided, folded beneath those that wait. */
  decided: { title: "Decided this week", item: "Item", where: "Where", quantity: "Quantity", status: "Status" },
  states: { approved: "Approved", rejected: "Rejected" },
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
    stale: (ranOn: string) => keptWhole(`Out of date: last run ${ranOn}. The next runs within the hour.`),
    item: "Item",
    /** "up to 7" */
    high: (figure: string) => keptWhole(`up to ${figure}`),
    /** "In ml", "In strips": what an item's figures count. */
    counts: (unit: string) => keptWhole(`In ${pluralOf(unit)}`),
    /** What makes a period's figure: the first three added, or the usual use where that is more. */
    layers: { booked: "Visits booked", due: "Hair patches due", pipeline: "Demos", baseline: "Usual use" },
    /** A phone's row, beneath its item: "From 21 Dec · up to 97", the period its figure is of. */
    period: (from: string, high: string | null) => keptWhole(dotted(`From ${from}`, high)),
    /** A phone's period, beneath its first day: "62 booked · 14 due · 6 demos · usual 70". */
    made: (line: { booked: number; due: number; pipeline: number; baseline: number }) =>
      keptWhole(
        dotted(
          `${quantity(line.booked)} booked`,
          `${quantity(line.due)} due`,
          amountOf(line.pipeline, "demo"),
          `usual\u00a0${quantity(line.baseline)}`,
        ),
      ),
  },
  accuracy: {
    title: "Accuracy",
    none: "Nothing measured yet.",
    periodColumns: ["Period from", "Expected", "Used", "Off by", "Bias", "Within high case"],
    /** Above the table: how far off each period was, a bar each. */
    chart: "How far off each period was",
    itemColumns: ["Item", "Expected", "Used", "Off by", "Bias"],
    /** Over each list on a phone. */
    byPeriod: "By period",
    byItem: "By item",
    /** A figure on a phone's row, after its column's name: "Expected 40". */
    said: (column: string, figure: string) => `${column} ${figure}`.replaceAll(" ", "\u00a0"),
    /** "18%" */
    percent: (value: number) => keptWhole(`${String(value)}%`),
    /** "+4%", "−7%" */
    bias: (value: number) => {
      if (value === 0) return "0%";
      return keptWhole(value < 0 ? `−${String(-value)}%` : `+${String(value)}%`);
    },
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
