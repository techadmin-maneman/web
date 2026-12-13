// What the cohorts' tables say of when something last happened, and what their search reads of someone.

import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, listDate, todayInIndia, yearInIndia } from "@maneman/web-kit/dates";

const GAPS = ["", " ", "-"];

/** A mobile number each way it is typed or pasted: after +91 or 0, its halves together, spaced or dashed. */
function writtenWays(mobile: string): readonly string[] {
  const [, first, last] = /^\+91(\d{5})(\d{5})$/.exec(mobile) ?? [];
  if (first === undefined || last === undefined) return [mobile];
  return GAPS.map((gap) => `${first}${gap}${last}`).flatMap((ten) => [
    `0${ten}`,
    ...GAPS.map((gap) => `+91${gap}${ten}`),
  ]);
}

/** What a search reads of someone: their name, and their number however it is written. */
export const foundBy = (name: string, mobile: string | null): string =>
  [name, ...(mobile === null ? [] : writtenWays(mobile))].join("\n");

export const dayOf = (at: string): string => listDate(indiaDate(at), yearInIndia(apiNow()));

/** Today by the clock, before by the day. */
export const whenOf = (at: string): string => (indiaDate(at) === todayInIndia(apiNow()) ? indiaClock(at) : dayOf(at));
