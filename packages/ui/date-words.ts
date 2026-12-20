// The words of the date range and the time picker, beside the kit's others (./words.ts) and apart from them: every page
// loads those first, and no page opens on a calendar.

/** A period's days, picked or typed (./DateRange.tsx, ./Calendar.tsx). */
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
  days: (count: number) => `${String(count)} days`,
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
  long: (minutes: number) =>
    [minutes >= 60 && `${String(Math.floor(minutes / 60))} h`, minutes % 60 > 0 && `${String(minutes % 60)} min`]
      .filter((part) => part !== false)
      .join(" "),
  unread: "Type a time like 9:30 am.",
} as const;
