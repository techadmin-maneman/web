// Settings · Packages (docs/decisions/0211-packages.md): each package's hair systems, service visit and replacement.

import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const packagesCopy = {
  title: "Packages",
  add: "Add a package",
  addTitle: "Add a package",
  name: "Name",
  code: "Code",
  create: "Add",
  /** Add a package's boxes beyond its name, as the prototype asks them. */
  newPackage: {
    price: "Service visit, Rs.",
    /** A new package's service visit is sold, so it is priced at Rs. 1 at least. */
    priceNeeded: "Whole rupees, Rs. 1 or more.",
    every: "Due every, days",
    after: "Replacement due after, months",
  },
  /** A package added, a setting after its name not saved: why, said as the API said it; it is set below. */
  addedWithout: (why: string) => keptWhole(`Added. Not saved: ${why}`),
  none: "No packages yet.",
  /** The chips over the list: the packages sold or still to be, those retired, or every one. */
  views: { label: "Show", current: "Current", retired: "Retired", all: "All" },
  /** A view with no package in it. */
  noneShown: "None here.",
  /** Beside the page's title: what every price on it holds. */
  inclusive: "Prices include GST",
  /** Beneath the list: packages not yet sold for want of a priced hair system, named. */
  unsellable: (names: readonly string[]) =>
    keptWhole(
      `${names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`} can’t be sold until ${names.length === 1 ? "it has" : "they have"} a priced hair patch.`,
    ),
  /** The list's columns: each part's price, what a first fit comes to for the client, and what it leaves us. */
  columns: {
    name: "Package",
    clients: "Active clients",
    hairSystem: "Hair patch from",
    service: "Service visit",
    firstFit: "First fit, client pays",
    replacement: "Replacement",
    cost: "Cost to us",
    margin: "Margin",
    status: "Status",
  },
  /** Which of the columns are figures, set right with their heads. */
  figureColumns: ["clients", "hairSystem", "service", "firstFit", "replacement", "cost", "margin"],
  /** A service visit's price and how often it comes: "Rs. 2,000 every 30 days". */
  serviceEvery: (price: string, days: number) => keptWhole(`${price} every ${String(days)} days`),
  /** When a replacement falls due: "After 6 months". Its price is a first fit's (ADR 0348). */
  replacementAfter: (months: number) => keptWhole(`After ${String(months)} months`),
  open: (name: string) => keptWhole(`Open ${name}`),
  status: {
    sold: "On sale",
    unpriced: "Not priced",
    retiring: (from: string) => keptWhole(`Retiring ${from}`),
    retired: "Retired",
  },
  unpriced: "Not priced",
  minutes: (minutes: number) => keptWhole(`${String(minutes)} min`),
  days: (days: number) => keptWhole(`${String(days)} days`),
  months: (months: number) => keptWhole(`${String(months)} months`),
  /** The record's sections and rows. */
  sections: {
    package: "Package",
    firstFit: "First fit",
    service: "Service visit",
    replacement: "Replacement",
    hairSystems: "Hair patches",
  },
  rows: {
    name: "Name",
    description: "Description",
    noDescription: "None",
    length: "Length",
    price: "Price",
    every: "Due every",
    after: "Due after",
    cost: "Cost to us",
    notSet: "Not set",
  },
  units: { minutes: "min", days: "days", months: "months" },
  /** A hair system's table and its record. */
  hairSystems: {
    columns: { spec: "Hair patch", price: "Price", cost: "Cost", status: "Status" },
    add: "Add a hair patch",
    addTitle: "Add a hair patch",
    length: "Base length, in",
    width: "Base width, in",
    colour: "Colour",
    grey: "Grey, %",
    density: "Density, %",
    price: "Price, Rs.",
    cost: "Cost to us, Rs.",
    create: "Add",
    /** Add pressed with no price, or one that is not whole rupees. */
    priceNeeded: "Whole rupees, Rs. 1 or more.",
    /** A hair system added, its price refused: why, and where it is set. */
    unpriced: (why: string) => `Added. Price not saved: ${why}`,
    open: (name: string) => keptWhole(`Open ${name}`),
    spec: (spec: {
      readonly base_width_in: number;
      readonly base_length_in: number;
      readonly colour: string;
      readonly grey_percent: number;
      readonly density_percent: number;
    }) =>
      `${String(spec.base_length_in)} × ${String(spec.base_width_in)} in · #${spec.colour} · ` +
      `${String(spec.grey_percent)}% grey · ${String(spec.density_percent)}% density`,
    /** Its row's name, length by width, "10 × 8 in · #1B", with its blend beneath. */
    size: (spec: { readonly base_width_in: number; readonly base_length_in: number; readonly colour: string }) =>
      keptWhole(`${String(spec.base_length_in)} × ${String(spec.base_width_in)} in · #${spec.colour}`),
    blend: (spec: { readonly grey_percent: number; readonly density_percent: number }) =>
      keptWhole(`${String(spec.grey_percent)}% grey · ${String(spec.density_percent)}% density`),
    offered: "On sale",
    retired: "Retired",
    none: "No hair patches yet.",
    retire: "Retire",
    restore: "Sell again",
    delete: "Delete",
    deleteAsk: "Delete this hair patch? It was never stocked.",
    retireAsk: "Retire from today? Its stock is still counted.",
    close: "Close",
  },
  /** The foot of a package's record. */
  foot: {
    retire: "Retire",
    retireAsk: (name: string) =>
      keptWhole(
        `Stop selling ${name} from tomorrow? Clients already on it keep their service visits and replacements.`,
      ),
    restore: "Sell again",
    delete: "Delete",
    deleteAsk: (name: string) => keptWhole(`Delete ${name}? Nothing was sold under it.`),
    sold: "Sold before, so it can be retired but not deleted.",
    up: "Move up",
    down: "Move down",
  },
  /** A price row's own words. */
  price: {
    amount: "Price incl. GST, Rs.",
    gst: "GST, %",
    from: "From",
    upcoming: (price: string, from: string) => keptWhole(`${price} from ${from}`),
    takeBack: (from: string) => keptWhole(`Withdraw the price from ${from}`),
    withdraw: "Withdraw",
    /** Why one can be withdrawn no more: a colleague did already, or its day has come. */
    withdrawErrors: {
      not_found: "Already withdrawn. Here’s the latest.",
      valid_from: "This price is in force now, so it can’t be withdrawn.",
    },
    /** A price and the GST in it, which may break before the GST. */
    gstOf: (rupees: string, gst: number) =>
      gst === 0 ? keptWhole(rupees) : `${keptWhole(rupees)} ${keptWhole(`incl.\u00a0${String(gst)}% GST`)}`,
  },
  errors: {
    unconfirmed: UNCONFIRMED,
    name: "Use 2 to 46 letters, digits, spaces and . , ' ( ) & + / -, a letter or digit first.",
    code: "Use small letters, digits and _, a letter first, up to 32.",
    description: "One line, up to 160 characters.",
    first_fit_minutes: "Between 30 minutes and the length of a day.",
    service_minutes: "Between 30 minutes and the length of a day.",
    replacement_minutes: "Between 30 minutes and the length of a day.",
    service_every_days: "Between 7 days and how far ahead clients can book.",
    replace_after_months: "Between 1 and 36 months.",
    amount: "A whole number of rupees.",
    gst_percent: "GST is a whole percentage, 0\u00a0to\u00a028.",
    valid_from: "Too early. Pick a later day.",
    hair_system: "Another hair patch has that spec.",
    service_exists: "Another package or service has that name.",
    in_use: "Sold before, so it can be retired but not deleted.",
    not_found: "This package is gone. Here’s the latest.",
    service_retired: "Retired by that day.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unknown: FAILED,
  },
} as const;
