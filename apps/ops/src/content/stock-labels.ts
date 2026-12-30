import { states } from "@maneman/ui/words";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
// The Stock page's labels, and the pieces scanned by them (docs/decisions/0161-pieces-as-units.md,
// 0162-scanning-labels.md). Only the Stock page reads it.

const items = (count: number) => keptWhole(`${String(count)} ${count === 1 ? "item" : "items"}`);
const labels = (count: number) => keptWhole(`${String(count)} ${count === 1 ? "label" : "labels"}`);

export const stockLabels = {
  items,
  /** On hand stands between Expires and Labelled, in Stock's own words. */
  columns: ["Item", "Lot", "Expires", "Labelled"] as const,
  findRow: "Find an item or lot",
  printOne: "Print labels",
  /** "Print labels: Bonding glue · GL-2611" */
  printRow: (row: string) => keptWhole(`Print labels: ${row}`),
  title: "Labels",
  place: "Place",
  /** Nothing the place holds has a label, or waits for one. */
  none: "Nothing here to label.",
  /** "Mane Man Essential · 8 × 10 in: 4 items without a label" */
  unlabelledOf: (item: string, count: number) => keptWhole(`${item}: ${items(count)} without a label`),
  labelThem: (count: number) => keptWhole(`Label ${items(count)}`),
  labelThemOf: (item: string, count: number) => keptWhole(`Label ${items(count)}: ${item}`),
  labelling: "Labelling…",
  errors: {
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: "Couldn’t label them. Try again.",
  },
  /** "Labelled Mon 21 Sep" */
  labelled: (day: string) => keptWhole(`Labelled ${day}`),
  print: (count: number) => keptWhole(`Print ${labels(count)}`),
  printing: "Printing…",
  /** "Copies: Bonding glue · GL-2611" */
  copiesOf: (item: string, lot: string | null) => keptWhole(`Copies: ${dotted(item, lot)}`),
  wholeCopies: (most: number) => keptWhole(`A whole number from 1 to ${String(most)}.`),
  /** A batch of pieces: "12 labels". */
  onePerItem: (count: number) => keptWhole(labels(count)),
  again: "Print one again",
  printPiece: "Print label",
  /** "Print label: MM-ESS-0000421-A" */
  printPieceOf: (label: string) => keptWhole(`Print label: ${label}`),
  expires: (date: string) => keptWhole(`Expires ${date}`),
  /** On the printed label, where room is short: the abbreviation labels use. */
  printedExpires: (date: string) => keptWhole(`Exp ${date}`),
  noLabel: "Couldn’t make the label. Try again.",
  scan: {
    label: "Label",
    add: "Add",
    camera: "Camera",
    stop: "Stop camera",
    opening: "Opening the camera…",
    refused: "No camera. Type the label.",
    retry: states.retry,
  },
  scanned: (count: number) => keptWhole(`${items(count)} scanned`),
  remove: "Remove",
  removeLabel: (label: string) => keptWhole(`Remove ${label}`),
  find: "Find a label",
  notFound: "No item here has that label.",
  states: {
    held: "Held",
    in_transit: "In transit",
    fitted: "Fitted",
    returned: "Returned",
    written_off: "Write-off",
    missing: "Missing",
  },
  /** "Held · Imran Qureshi" */
  where: (state: string, place: string | null) => keptWhole(place === null ? state : `${state} · ${place}`),
  history: "History",
};
