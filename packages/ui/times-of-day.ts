// The times of day a time picker offers (./TimePicker.tsx), in minutes from midnight: every quarter hour, those of the
// working day in view first.

import { clockAt } from "@maneman/web-kit/dates";

export const QUARTER = 15;
const HOUR = 60;
const DAY = 24 * HOUR;
/** The hours in view first, 7:00 am to 8:45 pm, and the whole day's, each in two columns. */
const WORKING = [
  [7, 14],
  [14, 21],
] as const;
const WHOLE_DAY = [
  [0, 12],
  [12, 24],
] as const;

/** "09:30" as minutes from midnight, and back. */
export const minutesOf = (time: string): number => Number(time.slice(0, 2)) * HOUR + Number(time.slice(3, 5));

export const timeAt = (minutes: number): string =>
  `${String(Math.floor(minutes / HOUR)).padStart(2, "0")}:${String(minutes % HOUR).padStart(2, "0")}`;

/** "9:30 am". */
export const minuteClock = (minutes: number): string => clockAt(timeAt(minutes));

/** 11:45 pm, the day's last quarter hour. */
export const LAST_QUARTER = DAY - QUARTER;

/** The quarter hour nearest a time, from `first` to the day's last. */
export const quarterNear = (minutes: number, first: number): number =>
  Math.max(first, Math.min(LAST_QUARTER, Math.round(minutes / QUARTER) * QUARTER));

/** Whether a time is outside the hours in view first. */
export const earlyOrLate = (minutes: number): boolean => minutes < 7 * HOUR || minutes >= 21 * HOUR;

/** The two columns of hours drawn, each hour's four quarters on a row. */
export const columnsOf = (whole: boolean): number[][][] =>
  (whole ? WHOLE_DAY : WORKING).map(([from, to]) =>
    Array.from({ length: to - from }, (_, at) =>
      Array.from({ length: HOUR / QUARTER }, (__, quarter) => (from + at) * HOUR + quarter * QUARTER),
    ),
  );
