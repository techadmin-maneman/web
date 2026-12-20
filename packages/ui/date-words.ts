// The words of the date range and the time picker, beside the kit's others (./words.ts) and apart from them: every page
// loads those first, and no page opens on a calendar.

/** A period's days, picked or typed (./DateRange.tsx, ./Calendar.tsx). */
export const DATES = {
  /** A form's name for its two days. */
  dates: "Dates",
  from: "From",
  to: "To",
  /** Between the two days on the pill: "23 Aug to 21 Sep", as every range is written. */
  until: "to",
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
export const TIMES = { now: "Now", times: "Times", unread: "Type a time like 9:30 am." } as const;
