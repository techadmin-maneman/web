// Operations · Usage (docs/decisions/0186-usage-and-shrinkage.md). No design draws it; every word here is ours. Only
// the Usage page reads it, loaded when it opens.

import { plainDate } from "@maneman/web-kit/plain-date";
import { amountOf, quantity } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";

/** A figure's sign before its amount, a true minus: "+30%", "−Rs. 20"; none for nought. */
const signed = (by: number, amount: string): string => {
  if (by === 0) return amount;
  return `${by < 0 ? "−" : "+"}${amount}`;
};

const counted = (count: number, one: string): string => `${String(count)} ${count === 1 ? one : `${one}s`}`;

export const usage = {
  title: "Usage",
  figures: {
    over: "Over expected",
    /** "+21% on Rs. 27,200" */
    overOn: (share: string, expected: string) => keptWhole(`${share} on ${expected}`),
    shrinkage: (share: string) => keptWhole(`${share} shrinkage`),
    /** "2 technicians · 1 kit", either left out at none */
    flagged: (technicians: number, kits: number) =>
      keptWhole(
        dotted(technicians > 0 ? counted(technicians, "technician") : null, kits > 0 ? counted(kits, "kit") : null),
      ),
  },
  /** "Since 24 Aug 2026", of the day as YYYY-MM-DD. */
  since: (day: string) => keptWhole(`Since ${plainDate(day)}`),
  technicians: "Against expected",
  noTechnicians: "No visits done in these weeks.",
  technicianColumns: ["Technician", "Visits", "Expected", "Used", "Over by", "%"] as const,
  find: "Find a technician",
  items: (name: string) => keptWhole(`Items of ${name}`),
  places: "Losses",
  noPlaces: "Nothing left any place in these weeks.",
  placeColumns: ["Place", "Lost", "Shrinkage", "Write-offs", "Counts right first time"] as const,
  findPlace: "Find a place",
  flagged: "Flagged",
  /** A phone's row, where the columns' names are not there to say what each figure is. */
  phone: {
    visits: (count: number) => keptWhole(counted(count, "visit")),
    writeOffs: (count: number) => keptWhole(counted(count, "write-off")),
    /** "900 ml used of 660 ml" */
    usedOf: (used: string, expected: string) => keptWhole(`${used} used of ${expected}`),
    lost: (value: string) => keptWhole(`${value} lost`),
  },
  /** "+30%", "−20%", "0%" where it was just as expected */
  over: (percent: number) => signed(percent, `${String(Math.abs(percent))}%`),
  /** "+Rs. 2,640", "−Rs. 20", "Rs. 0": to the whole rupee, as every value here is */
  overValue: (paise: number) => keptWhole(signed(Math.round(paise / 100), roundRupees(Math.abs(paise)))),
  /** "900 ml" */
  amount: (value: number, unit: string) => keptWhole(amountOf(value, unit)),
  /** "+240 ml", "−8 strips", "0 ml" */
  overAmount: (by: number, unit: string) =>
    keptWhole(signed(quantity(Math.abs(by)) === "0" ? 0 : by, amountOf(Math.abs(by), unit))),
  percent: (percent: number) => keptWhole(`${String(percent)}%`),
};
