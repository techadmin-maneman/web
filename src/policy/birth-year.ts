// The year a person was born (docs/decisions/0421-one-profile-one-timeline.md): optional, and the year alone. Our clients
// are adults, so the latest is the year of whoever turns that age this year.

import { indiaDate } from "../lib/india-time.ts";

export const FIRST_BIRTH_YEAR = 1940;

const ADULT_AGE = 18;

/** The latest birth year taken in a year. */
export const lastBirthYear = (thisYear: number): number => thisYear - ADULT_AGE;

/** Whether a year may be somebody's, on that day in India. */
export function isBirthYear(year: number, now: Date): boolean {
  return (
    Number.isInteger(year) && year >= FIRST_BIRTH_YEAR && year <= lastBirthYear(Number(indiaDate(now).slice(0, 4)))
  );
}
