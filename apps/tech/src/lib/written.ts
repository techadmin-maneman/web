// The forms of a figure that are the technician app's own (packages/web-kit writes the rest): a price with its GST,
// how often a service comes round, and two ends joined by "to". Plain words: ../lang/words.ts finds a line's Hindi by
// its English, and keeps each value on one line after.

import { clockRange, indiaTimeOf } from "@maneman/web-kit/dates";
import { counted } from "@maneman/web-kit/figures";
import { plainRange } from "@maneman/web-kit/plain-date";

/** "Rs. 2,000 incl. GST". */
export const inclGst = (price: string): string => `${price} incl. GST`;

/** "every 28 days", "every day". */
export const everyDays = (days: number): string => (days === 1 ? "every day" : `every ${counted(days, "day", "days")}`);

/** Two instants as the hours between them: "11:30 am to 12:00 pm". */
export const hoursFromTo = (from: string, to: string): string => clockRange(indiaTimeOf(from), indiaTimeOf(to), "to");

/** "20 to 26 Dec". */
export const daysFromTo = (from: string, to: string): string => plainRange(from, to).join(" to ");
