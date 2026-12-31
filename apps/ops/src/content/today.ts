import { lengthShort } from "@maneman/web-kit/visit-length";
import { counted, percent } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
// Today's words (../today/TodayScreen.tsx). Its homes take the words their figures already have where they are acted
// on; the day's sentence and each tile's line beneath its figure are Today's own.

const plural = (count: number, one: string, many: string): string => keptWhole(counted(count, one, many));

/** How long something has waited: "38 min", "5 h 10 min", "3 days". */
function waited(minutes: number): string {
  if (minutes < 24 * 60) return keptWhole(lengthShort(Math.max(0, minutes)));
  return plural(Math.floor(minutes / (24 * 60)), "day", "days");
}

export const today = {
  tiles: {
    visits: "Visits today",
    unassigned: "No technician",
    overdue: "Overdue",
    open: "Open tasks",
    chats: "Chats to answer",
    lowStock: "Low stock",
    charges: "Charges to decide",
    upi: "UPI to record",
  },
  /** Above the title: the day, and the city the header is narrowed to. */
  day: (date: string, city: string) => keptWhole(`${date} · ${city}`),
  /** The title: a sentence on the day, by home. */
  greeting: {
    dispatch: (unassigned: number) =>
      unassigned === 0
        ? "Every visit today has a technician."
        : `${plural(unassigned, "visit needs", "visits need")} a technician.`,
    care: (waiting: number) =>
      waiting === 0
        ? "No one is waiting on a reply."
        : `${plural(waiting, "client is", "clients are")} waiting on a reply.`,
    city: (city: string | null, share: number) =>
      keptWhole(city === null ? `${percent(share)} booked today.` : `${city} is ${percent(share)} booked today.`),
    finance: (collected: string) => keptWhole(`${collected} collected today.`),
  },
  /** A tile's line beneath its figure. */
  notes: {
    road: (done: number, underWay: number) => keptWhole(`${String(done)} done · ${String(underWay)} under way`),
    late: (technician: string, minutes: number) => keptWhole(`${technician}, ${waited(minutes)}`),
    oldest: (minutes: number) => keptWhole(`Oldest ${waited(minutes)}`),
    lastWeek: "Last 7 days",
    payments: (count: number) => plural(count, "payment", "payments"),
  },
  waited,
  road: {
    title: "On the road today",
    late: "Running late",
    booked: "Booked",
  },
  care: {
    median: "Median first reply",
    minutes: (minutes: number) => keptWhole(lengthShort(minutes)),
  },
  /** Yours first, then the rest of what waits, the longest overdue first. */
  needs: "Needs you",
  allTasks: "All tasks",
  none: "Nothing waiting.",
  noPayments: "No payments yet today.",
  /** A side list's way to its page: "Open Dispatch". */
  openPage: (page: string) => keptWhole(`Open ${page}`),
};
