// Operations · Quality (docs/decisions/0187-recalls.md). No design draws it; every word here is ours. Only the Quality
// page reads it, loaded when it opens.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { amountOf, quantity } from "@maneman/web-kit/figures";
import { codeWhole, dotted, formLine, keptWhole } from "@maneman/web-kit/kept-whole";

export const quality = {
  title: "Quality",
  show: "Show",
  /** The switch's words on a phone, where three views' whole names take two lines. */
  short: { risk: "At risk", failures: "Failures" },
  figures: {
    /** "5 lots" */
    lots: (lots: number) => amountOf(lots, "lot"),
    failures: "Failure rate, 12 months",
    /** "12 of 136 fitted" */
    ofFitted: (failed: number, fitted: number) => keptWhole(`${quantity(failed)} of ${quantity(fitted)} fitted`),
    recalls: "Open recalls",
    /** "3 raised in all" */
    raised: (recalls: number) => keptWhole(`${quantity(recalls)} raised in all`),
  },
  recalls: "Recalls",
  none: "No recalls.",
  columns: ["Recall", "Item", "Lot", "Raised", "Status"] as const,
  find: "Find a recall, item or lot",
  /** "RC-0003" */
  number: (number: number) => keptWhole(`RC-${String(number).padStart(4, "0")}`),
  open: "Open",
  closed: "Closed",
  view: (number: string) => keptWhole(`Open ${number}`),
  /** The page's action, and the drawer it opens. */
  raise: "Start a recall",
  /** Beside Start a recall, while there is nothing to recall. */
  noLots: "No stock lots to recall yet.",
  lot: "Lot",
  /** "Essential 8x10 · BAD-0921" */
  lotLabel: (name: string, lotCode: string) => keptWhole(`${name} · ${codeWhole(lotCode)}`),
  reason: "Reason",
  confirmRaise: "Recall it",
  /** Asked before a lot is recalled: "Recall Essential 8x10 · BAD-0921?", by its lotLabel. */
  askRaise: (lot: string) => keptWhole(`Recall ${lot}?`),
  raiseMeans: "The lot is blocked.",
  /** "Recall BAD-0921" */
  raiseLot: (lotCode: string) => keptWhole(`Recall ${codeWhole(lotCode)}`),
  raisedSaid: "Recalled. Its hair patches are blocked, and their wearers are due a replacement.",
  /** "9 pieces held in 3 places · 4 clients wear it": how far a recall reaches. */
  reach: (held: { amount: string; places: number }, clients: number) =>
    dotted(
      held.places === 0 ? "None held" : keptWhole(`${held.amount} held in ${amountOf(held.places, "place")}`),
      clients === 0
        ? "No client wears it"
        : keptWhole(`${amountOf(clients, "client")} ${clients === 1 ? "wears" : "wear"}\u00a0it`),
    ),
  /** "In your cities · 9 pieces held in 3 places · 4 clients wear it", to someone shown their own cities alone. */
  inYourCities: (reach: string) => dotted("In your cities", reach),
  held: "Where it is",
  heldColumns: ["Place", "Quantity"] as const,
  noneHeld: "None held anywhere.",
  noneHeldHere: "None held in your cities.",
  worn: "Who wears it",
  wornColumns: ["Client", "Hair patch", "Due"] as const,
  /** "Due 23 Dec", on a phone's row. */
  dueOn: (day: string) => keptWhole(`Due ${day}`),
  /** A worn piece's replacement, booked at no charge; the button's whole name says whose. */
  bookFree: "Book, free",
  bookFreeLabel: (person: string) => keptWhole(`Book ${person}’s replacement, free`),
  noneWorn: "No client wears it.",
  noneWornHere: "No client in your cities wears it.",
  close: "Close recall",
  closedSaid: "Closed. The lot stays blocked.",
  failures: "Failure rates",
  failuresPeriod: "Last 12 months",
  noFailures: formLine("No hair patches fitted from labelled stock yet."),
  failuresBy: "Group by",
  /** Reason: of every piece fitted, how many failed for each (docs/decisions/0273-why-a-hair-system-failed.md). */
  ways: { code: "Stock code", lot: "Lot", supplier: "Supplier", technician: "Technician", reason: "Reason" },
  failureColumns: ["", "Fitted", "Failed", "Rate"] as const,
  /** "12.5%" */
  rate: (percent: number) => keptWhole(`${String(percent)}%`),
  /** Beneath the groups: every hair patch fitted, however they are grouped. */
  allFitted: "All fitted",
  /** "4 of 18 failed" */
  failedOf: (failed: number, fitted: number) => keptWhole(`${quantity(failed)} of ${quantity(fitted)} failed`),
  risk: "Value at risk",
  findLot: "Find a lot, item or place",
  noRisk: "Everything held will be used before it expires.",
  riskColumns: ["Place", "Item", "Lot", "Expires", "Left over", "Value", "What to do"] as const,
  suggestions: {
    write_off: "Write\u00a0off",
    use_first: "Use\u00a0first",
    /** A move with nowhere named to take it. */
    move: "Move\u00a0elsewhere",
  },
  /** "Move to Imran Qureshi" */
  moveTo: (place: string) => keptWhole(`Move to ${place}`),
  errors: {
    lot_id: changed("That lot is recalled already, or gone."),
    not_found: changed("That recall is gone or closed."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
