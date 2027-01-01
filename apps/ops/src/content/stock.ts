// Stock: what each place holds, and a delivery, transfer, count or write-off recorded.

import { inSkus, type Sku } from "@maneman/web-kit/figures";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { STOCK_VIEW_NAMES } from "./shell.ts";

/** An amount as drawn, less than nothing with a true minus: "−20 ml". */
const drawn = (quantity: number, item: Sku) => inSkus(quantity, item).replace(/^-/, "−");

/** What to do about a file whose answer was lost, so no row of it is recorded twice. */
const LOOK = "Check Latest movements, and delete those recorded from the file.";

/**
 * Every word of Stock. Stock is kept in our own ledger, per place: the warehouse, hubs, stockrooms and each
 * technician's kit (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md).
 */
export const stock = {
  title: "Stock",
  onHand: "On hand",
  /** The page's views, a tab each, so no one scrolls past six panels to the one they came for. */
  views: { names: STOCK_VIEW_NAMES },
  /** A technician who has left, whose kit still holds stock. */
  left: (name: string) => `${name} (left)`,
  /** A hub or a stockroom closed while it still holds stock. */
  closed: (name: string) => `${name} (closed)`,
  consumable: "Item",
  place: "Place",
  /** In a list of places, the kits of technicians who left and the places closed, still holding stock. */
  noLongerInUse: "No longer in use",
  /** A place whose name another shares, told apart by its city. */
  inCity: (name: string, city: string) => `${name} (${city})`,
  /** Above On hand, as the redesign draws them; the value only for those who may read unit costs. */
  figures: {
    value: "Stock value",
    atCost: "At cost",
    /** The costs did not come: the figure is NoValue, and this line says why. */
    unread: "Couldn’t load the costs.",
    /** A technician's kit, on their page: short enough for a phone's half-width tile, its line one line. */
    unreadKits: "Couldn’t load.",
  },
  /** On hand's two views: a row an item, opening to the places that keep it, or a row a place, to its items. */
  show: { label: "Show", item: "By item", place: "By place" },
  narrow: "Narrow what’s on hand",
  /** "14 bottles + 60 ml": what a place holds, in SKUs. */
  held: drawn,
  /** "1 reserved": of a place's pieces, those kept for a client's custom order (never another client's fit). */
  reserved: (pieces: number) => keptWhole(`${String(pieces)} reserved`),
  /** At or under the item's level for that kind of place. */
  low: "Low",
  /** None left. */
  out: "Out",
  /** Less than nothing: a movement went unrecorded, and a count puts it right. */
  belowZero: "Below zero",
  none: "Add consumables in",
  retired: "retired",
  columns: {
    held: "On hand",
    onItsWay: "On its way",
    status: "Status",
    expires: "Soonest expiry",
    counted: "Last counted",
    value: "Value",
  },
  /** "+5 bottles": what is on its way, beside what is held. */
  coming: (amount: string) => keptWhole(`+${amount}`),
  /** "6 items": those a place holds, or that are on their way to it. */
  items: (count: number) => keptWhole(`${String(count)} ${count === 1 ? "item" : "items"}`),
  /** "2 out · 1 low": how an item stands over its places, or a place over its items. */
  standing: (states: readonly { readonly word: string; readonly count: number }[]) =>
    dotted(...states.map(({ word, count }) => `${String(count)} ${word.toLowerCase()}`.replaceAll(" ", "\u00a0"))),
  /** "Reorder at 5 bottles": the level a place is low at, beneath how it stands. */
  reorderAt: (amount: string) => keptWhole(`Reorder at ${amount}`),
  /** More than the place's level, as the redesign's On hand writes it. */
  enough: "Enough",
  neverCounted: "Not yet",
  /** A phone's row, where the columns' names are not there to say what each date is. */
  phone: {
    onItsWay: (amount: string) => keptWhole(`${amount} on its way`),
    expires: (date: string) => keptWhole(`Expires ${date}`),
    expired: (date: string) => keptWhole(`Expired ${date}`),
    counted: (date: string) => keptWhole(`Counted ${date}`),
    notCounted: "Not\u00a0counted\u00a0yet",
  },
  expired: "Expired",
  expiresSoon: "Expires soon",
  /** A lot or a piece's label: "Expires 30 Nov 2027". */
  expires: (when: string) => keptWhole(`Expires ${when}`),
  record: {
    title: "Record a movement",
    what: "What happened",
    kinds: {
      delivery: "Delivery to the warehouse",
      transfer: "Transfer",
      count: "Count",
      write_off: "Write-off",
    },
    consumable: "Item",
    quantity: "How many",
    /** Of a SKU already open: "Loose (ml)". */
    loose: "Loose",
    /** "How many (bottles)": the unit beside the label, where the field takes a figure in it. */
    inUnit: (label: string, unit: string) => keptWhole(unit === "" ? label : `${label} (${unit})`),
    from: "From",
    to: "To",
    waitForScan: "Technician scans it in",
    place: "Where",
    counted: "Counted",
    note: "Note",
    lossNote: "What was lost, and how",
    lot: "Supplier lot (optional)",
    expires: "Expires (optional)",
    lostLot: "Lot",
    soonest: "Soonest to expire",
    /** "SV-2611 · expires 30 Nov" */
    lotLine: (lot: string, expires: string | null) => keptWhole(expires === null ? lot : `${lot} · expires ${expires}`),
    /** More typed than the lot chosen has there: "Lot SV-2611 has 1 bottle + 50 ml left." */
    overLot: (lot: string, left: string) => keptWhole(`Lot ${lot} has ${left} left.`),
    check: "Review",
  },
  confirm: {
    // What the movement does to each place, the old beside the new.
    line: (place: string, was: string, now: string) => keptWhole(`${place}: ${was} → ${now}`),
    below: (place: string) => keptWhole(`${place} would go below zero.`),
    lot: (lot: string, was: string, now: string) => keptWhole(`Lot ${lot}: ${was} → ${now}`),
    onItsWay: (place: string) => keptWhole(`${place}: arrives once scanned in`),
    same: "Matches what’s held.",
    /** Of the same movement recorded before, whose answer never came: "Already recorded once, 4:12 pm." */
    already: (when: string) => keptWhole(`Already recorded once, ${when}.`),
    /** Of one like it there, where the two cannot be told apart. */
    unsure: "We couldn’t confirm the last one. Check Latest movements.",
  },
  recorded: "Recorded.",
  /** Movements from a file (docs/decisions/0349-stock-movements-from-a-file.md). */
  upload: {
    title: "Upload movements",
    template: "Download template",
    templateName: "stock-movements.csv",
    /** The template's columns, read back whatever their case or spacing. */
    heads: {
      movement: "Movement",
      placeId: "Place ID",
      place: "Place",
      itemCode: "Item code",
      item: "Item",
      sku: "SKU",
      onHand: "On hand",
      quantity: "Quantity",
      loose: "Loose",
      toPlace: "To place",
      lot: "Lot",
      expires: "Expires",
      note: "Note",
    },
    file: "File",
    fileHint: "Movement: delivery, transfer, count or write-off",
    header: "Not the template.",
    empty: "No movements in this file.",
    read: (rows: number) => keptWhole(rows === 1 ? "1 movement to record." : `${String(rows)} movements to record.`),
    refused: (rows: number) =>
      keptWhole(rows === 1 ? "1 row can’t be recorded." : `${String(rows)} rows can’t be recorded.`),
    row: (row: number, why: string) => keptWhole(`Row ${String(row)}: ${why}`),
    more: (rows: number) => keptWhole(`And ${String(rows)} more.`),
    whys: {
      movement: "Use delivery, transfer, count or write-off.",
      item: "Unknown item code.",
      hairSystem: "Record hair patches one at a time.",
      place: "Unknown place.",
      notYours: "Not a place you can record at.",
      toNotYours: "Not a place you can transfer to.",
      delivery: "Deliveries go into the warehouse.",
      deliveryRole: "Deliveries need a national role.",
      deliveryLoose: "Leave Loose empty for a delivery.",
      quantity: "Quantity must be a whole number, 1 or more (0 for a count).",
      loose: "Loose must be a whole number.",
      to: "Unknown place to transfer to.",
      same: "Transfer to a different place.",
      note: "A write-off needs a note.",
      noteLong: "Note over 200 characters.",
      noteChars: "Note has a hidden character.",
      lot: "Lot over 40 characters.",
      lotChars: "Lot has a hidden character.",
      expires: "Write the expiry as 31-03-2027.",
      held: "More than the place holds.",
    },
    submit: (rows: number) => {
      if (rows === 0) return "Record movements";
      return rows === 1 ? "Record 1 movement" : `Record ${String(rows)} movements`;
    },
    recording: "Recording…",
    missing: "Choose a file.",
    done: (rows: number) => keptWhole(rows === 1 ? "Recorded 1 movement." : `Recorded ${String(rows)} movements.`),
    /** A row refused or failing as it was written: those before it landed, and are not to go again. */
    stopped: (rows: number, row: number, why: string | null) =>
      keptWhole(
        `${rows === 0 ? "" : `Rows up to ${String(row - 1)} recorded. Delete them from the file. `}Row ${String(row)} wasn’t recorded${why === null ? "." : `: ${why}`}`,
      ),
    /** A request refused before it wrote anything, after the rows before it landed. */
    partly: (row: number) => keptWhole(`Rows up to ${String(row)} recorded. Delete them from the file.`),
    /** A request whose answer never came: any of its rows may have landed. */
    unsure: (sure: number | null, maybe: number) =>
      keptWhole(
        `${sure === null ? "" : `Rows up to ${String(sure)} recorded. `}Rows up to ${String(maybe)} may be too. ${LOOK}`,
      ),
    /** The end of it alone, of a file it does not number. */
    look: keptWhole(LOOK),
  },
  movements: {
    title: "Latest movements",
    /** The title once days are chosen, which the API is asked for. */
    ofPeriod: "Movements",
    narrow: "Filter movements",
    columns: ["When", "Item", "Where", "Change", "Why", "Who"],
    reasons: {
      received: "Delivered",
      transferred: "Transfer",
      used: "Used on a visit",
      counted: "Count",
      written_off: "Write-off",
    },
    none: "No movements yet.",
    change: (quantity: number, item: Sku) => keptWhole(`${quantity > 0 ? "+" : ""}${drawn(quantity, item)}`),
  },
  /** A refusal, said of the box it names (src/routes/ops/stock.ts). */
  errors: {
    not_permitted: NOT_PERMITTED,
    not_found: "A place in the file is outside your cities.",
    consumable_code: changed("That consumable is no longer listed."),
    from: changed("Unknown place."),
    to: "Choose a different place.",
    place_id: changed("Unknown place."),
    lot_id: changed("That lot isn’t held there."),
    units: "A label isn’t held there, or is from another lot.",
    quantity: "Up to 500 items a delivery.",
    held: "More than the place holds.",
    lot: "More than is left of that lot.",
    note: "Say what happened.",
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
} as const;
