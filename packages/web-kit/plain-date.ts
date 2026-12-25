// A day as the apps and the console write it in a list or beside a figure: "22 Aug" in the year it is now, and "22 Aug 2027" in
// any other, so a date this year reads short and one in another year is never mistaken for it.

import { apiNow } from "./clock.ts";
import { clockOf, indiaDate, listDate, rangeEnds, shortWeekday, yearInIndia } from "./dates.ts";

export const plainDate = (isoDate: string): string => listDate(isoDate, yearInIndia(apiNow()));

/** A day with its weekday first: "Sat 12 Dec", and "Tue 5 Jan 2027" in any other year. */
export const plainDay = (isoDate: string): string => `${shortWeekday(isoDate)} ${plainDate(isoDate)}`;

/** An instant as India's day and time: "Sat 12 Dec, 12:30 pm". */
export const dayTime = (isoInstant: string): string => `${plainDay(indiaDate(isoInstant))}, ${clockOf(isoInstant)}`;

/** A period's two ends as a range is written, the year only where it is not this one ("15" and "22 Nov"). */
export const plainRange = (fromIso: string, toIso: string): readonly [string, string] =>
  rangeEnds(fromIso, toIso, yearInIndia(apiNow()));
