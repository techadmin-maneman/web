// The days a calendar draws and the periods a date range offers (./Calendar.tsx, ./DateRange.tsx), as plain dates,
// YYYY-MM-DD, and months, YYYY-MM. Either is held to limits of its own kind.

import { addDays, weekStart } from "@maneman/web-kit/dates";

/** A period from one day to another; "" is an end left open. */
export interface DayRange {
  readonly from: string;
  readonly to: string;
}

export const NONE: DayRange = { from: "", to: "" };

export const same = (one: DayRange, other: DayRange): boolean => one.from === other.from && one.to === other.to;

/** The first and last day that may be chosen; none is no limit. */
export interface DayLimits {
  readonly min?: string | undefined;
  readonly max?: string | undefined;
}

export const within = (day: string, { min, max }: DayLimits): boolean =>
  (min === undefined || day >= min) && (max === undefined || day <= max);

export const monthOf = (day: string): string => day.slice(0, 7);

/** "2026-12", 1 → "2027-01". */
export function addMonths(month: string, count: number): string {
  const [year = 1970, number = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

const firstOf = (month: string): string => `${month}-01`;
const lastOf = (month: string): string => addDays(firstOf(addMonths(month, 1)), -1);

/** The same day of another month, or that month's last where it is shorter. */
export function dayInMonth(day: string, month: string): string {
  const same = `${month}-${day.slice(8)}`;
  return same > lastOf(month) ? lastOf(month) : same;
}

/** The most weeks a month falls across. Every month is drawn as tall, so nothing beneath moves as the months turn. */
const WEEKS = 6;

/** A month's weeks, Monday first; null is a day of the month before or after. */
export function weeksOf(month: string): (string | null)[][] {
  const monday = weekStart(firstOf(month));
  return Array.from({ length: WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (__, at) => {
      const day = addDays(monday, week * 7 + at);
      return monthOf(day) === month ? day : null;
    }),
  );
}

/** A period offered by name, in the order drawn. */
export const PRESETS = ["today", "yesterday", "last7", "last30", "thisMonth", "lastMonth"] as const;
export type Preset = (typeof PRESETS)[number];

/** The days a preset stands for; this month runs to its end, or to the last day that may be chosen. */
function presetDays(preset: Preset, today: string, { max }: DayLimits): DayRange {
  const month = monthOf(today);
  const end = lastOf(month);
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "last7":
      return { from: addDays(today, -6), to: today };
    case "last30":
      return { from: addDays(today, -29), to: today };
    case "thisMonth":
      return { from: firstOf(month), to: max !== undefined && max < end ? max : end };
    case "lastMonth":
      return { from: firstOf(addMonths(month, -1)), to: lastOf(addMonths(month, -1)) };
  }
}

/** The presets whose every day may be chosen, each with its days. */
export const presetsWithin = (today: string, limits: DayLimits): (readonly [Preset, DayRange])[] =>
  PRESETS.map((preset) => [preset, presetDays(preset, today, limits)] as const).filter(
    ([, { from, to }]) => within(from, limits) && within(to, limits),
  );

/**
 * A day typed with no year, `read` in any: this year's or last's, whichever is nearer today, and next year's where days
 * `ahead` are as likely or it is the only one that may be chosen; where none may be, this year's, to say why not.
 */
export function nearestDay(
  read: (year: number) => string | null,
  today: string,
  limits: DayLimits,
  ahead: boolean,
): string | null {
  const year = Number(today.slice(0, 4));
  const away = (day: string) => Math.abs(Date.parse(day) - Date.parse(today));
  const nearestOf = (years: readonly number[]) =>
    years
      .map(read)
      .filter((day) => day !== null && within(day, limits))
      .sort((one, other) => away(one ?? today) - away(other ?? today))[0];
  return nearestOf(ahead ? [year, year - 1, year + 1] : [year, year - 1]) ?? nearestOf([year + 1]) ?? read(year);
}

/**
 * A day typed with no year where only days to come are asked for: the next such day that may be chosen, today's own
 * included; where none may be, the next all the same, to say why not. Four years on, 29 Feb has come round again.
 */
export function nextDay(read: (year: number) => string | null, today: string, limits: DayLimits): string | null {
  const year = Number(today.slice(0, 4));
  const toCome = [0, 1, 2, 3, 4].map((on) => read(year + on)).filter((day) => day !== null && day >= today);
  // One typed with its year is that day in any, and may be past.
  return toCome.find((day) => day !== null && within(day, limits)) ?? toCome[0] ?? read(year);
}

/** A day kept inside the limits. */
export function clamped(day: string, { min, max }: DayLimits): string {
  if (min !== undefined && day < min) return min;
  return max !== undefined && day > max ? max : day;
}

/**
 * The first of the months a calendar opens on: the one the period starts in, or today's, or with no day to choose in
 * that one the nearest that has some; with two drawn and nothing yet to come to
 * show beside it, the month before and the month the period ends in.
 */
export function firstMonth(range: DayRange, today: string, months: 1 | 2, limits: DayLimits): string {
  const start = monthOf(clamped(range.from || range.to || today, limits));
  if (months === 1) return start;
  const pastOnly = limits.max !== undefined && addMonths(start, 1) > monthOf(limits.max);
  const nothingChosen = range.from === "" && range.to === "" && limits.min === undefined;
  return pastOnly || nothingChosen ? addMonths(start, -1) : start;
}
