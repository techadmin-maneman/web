// A day or a month typed into a picker's box (./DatePicker.tsx, ./DateRange.tsx), read as the one that may be chosen, or
// why it cannot be taken.

import { apiNow } from "@maneman/web-kit/clock";
import { shortMonth, todayInIndia } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { typedDay, typedMonth } from "@maneman/web-kit/typed";
import { monthOf, nearestDay, nextDay, within, type DayLimits } from "./calendar-days.ts";
import { DATES } from "./date-words.ts";

export interface Reading extends DayLimits {
  /** Days to come: one typed with no year is the next, or in a period and with "nearest", one just past where nearer. */
  readonly ahead?: boolean | "nearest" | undefined;
  /** A month, YYYY-MM, and not a day; its limits are months too. */
  readonly month?: boolean | undefined;
  /** A day or a month as the app writes it. */
  readonly shown?: ((day: string) => string) | undefined;
  /** Each of its words as the app says it, where not in English. */
  readonly say?: ((text: string) => string) | undefined;
}

/** Why a day outside the limits cannot be taken; null for one inside them. */
export function whyNot(day: string, props: Reading): string | null {
  if (within(day, props)) return null;
  const { min, max, month = false, shown = month ? shortMonth : plainDate, say = (text) => text } = props;
  return say(min !== undefined && day < min ? DATES.earliest(shown(min)) : DATES.latest(shown(max ?? day)));
}

/**
 * What is typed read as a day or a month, "" for an emptied box, or why it cannot be taken. With `isNext`, one typed with
 * no year is the next to come and never a past one, as a day asked for `ahead` alone is.
 */
export function readDay(
  typed: string,
  props: Reading,
  isNext = false,
): { readonly day: string } | { readonly why: string } {
  if (typed.trim() === "") return { day: "" };
  const { ahead = false, month = false, say = (text) => text } = props;
  const now = todayInIndia(apiNow());
  const today = month ? monthOf(now) : now;
  const read = (year: number) => (month ? typedMonth : typedDay)(typed, year);
  const day = isNext ? nextDay(read, today, props) : nearestDay(read, today, props, ahead !== false);
  if (day === null) return { why: say(month ? DATES.unreadMonth : DATES.unread) };
  const why = whyNot(day, props);
  return why === null ? { day } : { why };
}
