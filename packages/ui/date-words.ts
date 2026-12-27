// The words of the calendar and the time picker, beside the kit's others (./words.ts) and apart from them: every page
// loads those first, and no page opens on a calendar.

import { lengthShort } from "@maneman/web-kit/visit-length";
import { counted } from "@maneman/web-kit/figures";

/** A day, a month or a period, picked or typed (./DatePicker.tsx, ./DateRange.tsx, ./Calendar.tsx). */
export const DATES = {
  /** A form's name for its two days. */
  dates: "Dates",
  /** A form's box and a filter's pill while no day is chosen. */
  choose: "Choose dates",
  any: "Any date",
  from: "From",
  to: "To",
  /** Between the two days on the pill: "23 Aug to 21 Sep", as every range is written. */
  until: "to",
  /** A period with no first day: "Until 14 Dec". */
  upTo: "Until",
  days: (count: number) => counted(count, "day", "days"),
  presets: {
    today: "Today",
    yesterday: "Yesterday",
    last7: "Last 7 days",
    last30: "Last 30 days",
    thisMonth: "This month",
    lastMonth: "Last month",
  },
  custom: "Custom",
  clear: "Clear",
  done: "Done",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  unread: "Type a day like 5 Nov.",
  unreadMonth: "Type a month like Sep 2026.",
  earliest: (day: string) => `${day} at the earliest.`,
  latest: (day: string) => `${day} at the latest.`,
} as const;

/** A time of day, picked or typed (./TimePicker.tsx). */
export const TIMES = {
  now: "Now",
  times: "Times",
  choose: "Choose a time",
  /** Beneath the grid: the rest of the day's hours, and back to the working day's. */
  more: "Early and late",
  fewer: "Working hours",
  /** How long from one time to another: "1 h 30 min", "45 min", "11 h". */
  long: lengthShort,
  unread: "Type a time like 9:30 am.",
} as const;
