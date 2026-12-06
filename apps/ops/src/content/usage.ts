// Operations · Usage (docs/decisions/0186-usage-and-shrinkage.md). No design draws it; every word here is ours. Only
// the Usage page reads it, loaded when it opens.

import { plainDate } from "@maneman/web-kit/plain-date";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const usage = {
  title: "Usage",
  /** "Since 24 Aug 2026", of the day as YYYY-MM-DD. */
  since: (day: string) => keptWhole(`Since ${plainDate(day)}`),
  technicians: "Against expected",
  noTechnicians: "No visits done in these weeks.",
  technicianColumns: ["Technician", "Visits", "Expected", "Used", "Over by"] as const,
  find: "Find a technician",
  items: (name: string) => keptWhole(`Items of ${name}`),
  itemColumns: ["Item", "Expected", "Used", "Over by"] as const,
  places: "Losses",
  noPlaces: "Nothing left any place in these weeks.",
  placeColumns: ["Place", "Left", "Lost", "Shrinkage", "Write-offs", "Counts right first time"] as const,
  findPlace: "Find a place",
  flagged: "Flagged",
  /** A phone's row, where the columns' names are not there to say what each figure is. */
  phone: {
    visits: (count: number) => keptWhole(`${String(count)} ${count === 1 ? "visit" : "visits"}`),
    lost: (value: string) => keptWhole(`${value} lost`),
  },
  /** "+30%", "−20%", "0%" where it was just as expected */
  over: (percent: number) => {
    if (percent === 0) return "0%";
    return percent < 0 ? `−${String(-percent)}%` : `+${String(percent)}%`;
  },
  percent: (percent: number) => keptWhole(`${String(percent)}%`),
};
