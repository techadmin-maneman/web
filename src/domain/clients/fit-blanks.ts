// In SQL, whether a client's latest fit leaves blank what no hair patch can be matched without: their size, colour or
// density (docs/decisions/0408-hair-details-missing.md); never what any of them is. A blank grey is nought, and is not
// missing.

import { latestFitIsSql } from "./hair-profiles.ts";

const BLANK = {
  size: "(base_length_in IS NULL OR base_width_in IS NULL)",
  colour: "colour IS NULL",
  density: "density_percent IS NULL",
} as const;

/** Whether one of the three is blank for `person`, as all are with no fit on record. */
export const blankSql = (person: string, what: keyof typeof BLANK): string => latestFitIsSql(person, BLANK[what]);

/** Whether any of the three is. */
export const anyBlankSql = (person: string): string => latestFitIsSql(person, Object.values(BLANK).join(" OR "));
