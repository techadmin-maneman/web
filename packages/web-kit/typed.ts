// A day, a month or a time as a person types it into a picker (@maneman/ui/DatePicker, @maneman/ui/DateRange,
// @maneman/ui/TimePicker), read as the value it stands for, or null for words that name none. Days are read the Indian
// way round, the day before the month.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;

const two = (part: number): string => String(part).padStart(2, "0");

/** The calendar date, YYYY-MM-DD, or null where the month has no such day. */
function dayOf(year: number, month: number, day: number): string | null {
  const date = `${String(year)}-${two(month)}-${two(day)}`;
  const read = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(read.getTime()) && read.toISOString().slice(0, 10) === date ? date : null;
}

/** A year as typed: none is this year, "26" is 2026. */
function yearOf(typed: string | undefined, thisYear: number): number {
  if (typed === undefined) return thisYear;
  return typed.length === 2 ? 2000 + Number(typed) : Number(typed);
}

/** A month by its number, its name or the name's start, three letters or more: "11", "Nov", "November"; 0 for neither. */
function monthOf(typed: string): number {
  if (/^\d+$/.test(typed)) return Number(typed);
  const at = MONTHS.findIndex((month) => typed.startsWith(month));
  return at + 1;
}

/** "5 Nov", "Thu 5 Nov", "5 November 2026", "5/11", "05-11-26" or "2026-11-05" as YYYY-MM-DD; null for anything else. */
export function typedDay(typed: string, thisYear: number): string | null {
  const text = typed
    .trim()
    .toLowerCase()
    .replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/, "");
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso !== null) return dayOf(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const parts = /^(\d{1,2})[\s/.-]*(\d{1,2}|[a-z]{3,9})(?:[\s,/.-]+(\d{4}|\d{2}))?$/.exec(text);
  if (parts === null || /^\d{3,4}$/.test(text)) return null;
  return dayOf(yearOf(parts[3], thisYear), monthOf(parts[2] ?? ""), Number(parts[1]));
}

/** "Sep 2026", "september 26", "Sep", "9/26", "09-2026" or "2026-09" as YYYY-MM; null for anything else. */
export function typedMonth(typed: string, thisYear: number): string | null {
  const text = typed.trim().toLowerCase();
  const iso = /^(\d{4})-(\d{1,2})$/.exec(text);
  const parts = iso ?? /^(\d{1,2}(?=[\s,/.-])|[a-z]{3,9})(?:[\s,/.-]+(\d{4}|\d{2}))?$/.exec(text);
  if (parts === null) return null;
  const [year, month] = iso === null ? [parts[2], parts[1]] : [parts[1], parts[2]];
  return dayOf(yearOf(year, thisYear), monthOf(month ?? ""), 1)?.slice(0, 7) ?? null;
}

/**
 * An hour as typed, by the clock it is on: "5 pm" is 17, and so is "5" alone, an hour before the working day's first
 * being the afternoon's unless it is written "05" or "5 am"; null where that clock has no such hour.
 */
function hourOf(typed: string, half: string | undefined): number | null {
  const hour = Number(typed);
  if (half === undefined) {
    if (/^[1-6]$/.test(typed)) return hour + 12;
    return hour <= 23 ? hour : null;
  }
  if (hour < 1 || hour > 12) return null;
  return (hour % 12) + (half === "p" ? 12 : 0);
}

/** "9:30 am", "9.30", "930", "5pm" or "17:00" as HH:MM; with no am or pm, the 24-hour clock's, but "3" is 3 pm. Null for anything else. */
export function typedTime(typed: string): string | null {
  const parts = /^(\d{1,2})(?:[:.\s]?([0-5]\d))?\s*(?:([ap])\.?m?\.?)?$/.exec(typed.trim().toLowerCase());
  if (parts === null) return null;
  const hour = hourOf(parts[1] ?? "", parts[3]);
  return hour === null ? null : `${two(hour)}:${parts[2] ?? "00"}`;
}
