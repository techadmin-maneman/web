import { keptWhole } from "@maneman/web-kit/kept-whole";
// The Stock page's labels, and the pieces scanned by them (docs/decisions/0161-pieces-as-units.md,
// 0162-scanning-labels.md). No design draws them; every word here is ours. Only the Stock page reads it.

const items = (count: number) => keptWhole(`${String(count)} ${count === 1 ? "item" : "items"}`);

export const stockLabels = {
  /** A piece a row, as the redesign draws Labels. */
  columns: ["Label", "Lot", "Received"] as const,
  printOne: "Print label",
  printOneLabel: (code: string) => keptWhole(`Print label ${code}`),
  title: "Labels",
  item: "Item",
  place: "Place",
  unlabelled: (count: number) => keptWhole(`${items(count)} here without a label.`),
  labelThem: (count: number) => keptWhole(`Label ${items(count)}`),
  labelling: "Labelling…",
  notLabelled: "Those items weren’t labelled. Try again.",
  /** "Labelled 21 Sep, 12:00 · 3 pieces" */
  batch: (when: string, count: number) => keptWhole(`Labelled ${when} · ${items(count)}`),
  /** Said to a screen reader: the batches to print labels for. */
  batchesLegend: "Batches to print",
  noUnits: "No labelled items here.",
  print: (count: number) => keptWhole(`Print ${String(count)} ${count === 1 ? "label" : "labels"}`),
  printing: "Printing…",
  /** Opens a lot's labels: which lot, and how many. */
  printLots: "Print lot labels",
  copies: "Copies",
  wholeCopies: (most: number) => keptWhole(`A whole number from 1 to ${String(most)}.`),
  noLots: "No lots here to label.",
  lot: "Lot",
  expires: (date: string) => keptWhole(`Expires ${date}`),
  /** On the printed label, where room is short: the abbreviation labels use. */
  printedExpires: (date: string) => keptWhole(`Exp ${date}`),
  noLabel: "That label couldn’t be made. Try again.",
  scan: {
    label: "Label",
    add: "Add",
    camera: "Camera",
    stop: "Stop camera",
    opening: "Opening the camera…",
    refused: "No camera here. Type the label, or use a scanner.",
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
