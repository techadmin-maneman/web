// The forms of a figure that are the customer app's own (packages/web-kit writes the rest): a price with its GST, how
// often a service comes round, and two times joined by a dash.

import { clockRange } from "@maneman/web-kit/dates";
import { counted } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** "Rs. 1,180 including GST". */
export const withGst = (price: string): string => keptWhole(`${price} including GST`);

/** "every 4 weeks" and "every week" where the days make whole weeks; "every 30 days" where they do not. */
export function everyDays(days: number): string {
  const [every, one] = days % 7 === 0 ? ([days / 7, "week"] as const) : ([days, "day"] as const);
  return keptWhole(every === 1 ? `every ${one}` : `every ${counted(every, one, `${one}s`)}`);
}

/** "10:00–10:30 am", "11:30 am–12:00 pm". */
export const hoursFromTo = (from: string, to: string): string => keptWhole(clockRange(from, to, "dash"));
