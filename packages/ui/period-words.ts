// What a period's closed control says of its days (./DateRange.tsx): a quick pick's name, "3 to 9 Dec", one day once, or
// the end that is open; null while no day is chosen.

import { apiNow } from "@maneman/web-kit/clock";
import { minutesBetween, shortWeekday, todayInIndia } from "@maneman/web-kit/dates";
import { plainDate, plainDay, plainRange } from "@maneman/web-kit/plain-date";
import { typedDay } from "@maneman/web-kit/typed";
import { presetsWithin, same, type DayLimits, type DayRange } from "./calendar-days.ts";
import { DATES } from "./date-words.ts";

/** A day a calendar can draw: one that no month has, as an address may say, is not chosen. */
const realDay = (day: string): string => (typedDay(day, 0) === day ? day : "");

export const realDays = ({ from, to }: DayRange): DayRange => ({ from: realDay(from), to: realDay(to) });

/** How many days a period holds, both ends counted. */
export const daysIn = ({ from, to }: DayRange): number => minutesBetween(from, to) / (24 * 60) + 1;

/** A form's box: each day with its weekday, "Mon 25 to Wed 27 Oct", but where the year has to be said. */
export function formWords({ from, to }: DayRange): string | null {
  if (from === "" && to === "") return null;
  if (to === "") return `${DATES.from} ${plainDay(from)}`;
  if (from === "") return `${DATES.upTo} ${plainDay(to)}`;
  if (from === to) return plainDay(from);
  const [first, last] = plainRange(from, to);
  if (/\d{4}$/.test(last)) return `${first} ${DATES.until} ${last}`;
  return `${shortWeekday(from)} ${first} ${DATES.until} ${shortWeekday(to)} ${last}`;
}

/** Its days as they are: "1 to 23 Dec". */
export function rangeWords({ from, to }: DayRange): string | null {
  if (from === "" && to === "") return null;
  if (to === "") return `${DATES.from} ${plainDate(from)}`;
  if (from === "") return `${DATES.upTo} ${plainDate(to)}`;
  return from === to ? plainDay(from) : plainRange(from, to).join(` ${DATES.until} `);
}

/** A filter's pill: its days, or the name of the quick pick they are. */
export function filterWords(range: DayRange, limits: DayLimits): string | null {
  const preset = presetsWithin(todayInIndia(apiNow()), limits).find(([, days]) => same(days, range))?.[0];
  return preset === undefined ? rangeWords(range) : DATES.presets[preset];
}

/** Words after a filter's name: "Joined last 7 days", but "Joined Mon 7 Dec". */
const afterName = (words: string): string =>
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) /.test(words) ? words : words.charAt(0).toLowerCase() + words.slice(1);

/** A filter's name before its days, as its pill says them: "Joined last 7 days"; null while no day is chosen. */
export function namedWords(label: string, range: DayRange, limits: DayLimits): string | null {
  const chosen = filterWords(realDays(range), limits);
  return chosen === null ? null : `${label} ${afterName(chosen)}`;
}
