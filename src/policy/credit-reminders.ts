// Free service visits running out: when the client is reminded (src/domain/flows/credits-ending.ts), and that a booking
// made before they expire keeps its credit (src/domain/money/credits.ts). Days are India's, YYYY-MM-DD; the visits' last day
// is the one they expire at the end of.

export const CREDIT_REMINDER_KEYS = ["first", "last"] as const;
/** How many days before their last day a client is reminded of free service visits: first, and last. */
export type CreditReminderDays = Readonly<Record<(typeof CREDIT_REMINDER_KEYS)[number], number>>;

export const CREDIT_REMINDER_DAYS: CreditReminderDays = { first: 30, last: 7 };

/** The first reminder comes before the last. */
export const creditReminderConflicts = (days: CreditReminderDays): (readonly [string, string])[] =>
  days.first <= days.last ? [["first", "last"]] : [];
