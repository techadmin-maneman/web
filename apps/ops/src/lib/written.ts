// The forms of a figure that are the console's own (packages/web-kit writes the rest): a price with its GST, how
// often a service comes round, and two ends joined by "to".

import { clockRange } from "@maneman/web-kit/dates";
import { counted } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDate, plainRange } from "@maneman/web-kit/plain-date";

/** "Rs. 2,000 incl. 18% GST"; "incl. GST" where no rate is known (null); the price alone where there is none (0). */
export function inclGst(price: string, rate: number | null): string {
  if (rate === 0) return keptWhole(price);
  return `${keptWhole(price)} ${keptWhole(`incl.\u00a0${rate === null ? "" : `${String(rate)}% `}GST`)}`;
}

/** "every 28 days", "every day". */
export const everyDays = (days: number): string =>
  keptWhole(days === 1 ? "every day" : `every ${counted(days, "day", "days")}`);

/** Words that end in a day, on one line but for a year at their end, which may stand beneath: "Ended Thu 31 Dec 2026". */
export const yearBeneath = (words: string): string => keptWhole(words).replace(/\u00a0(\d{4})$/, " $1");

/** A time of the day, minutes past midnight, as a time box holds it: 570 is "09:30". */
export const clockText = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** "9:00 am to 12:00 pm". */
export const hoursFromTo = (from: string, to: string): string => keptWhole(clockRange(from, to, "to"));

/** "20 to 26 Dec"; one day once, "20 Dec". */
export const daysFromTo = (from: string, to: string): string =>
  keptWhole(from === to ? plainDate(from) : plainRange(from, to).join(" to "));
