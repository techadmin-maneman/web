// What the cohorts' tables say in a cell, who a row is of and when something last happened, and what their search reads.

import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, listDate, todayInIndia, yearInIndia } from "@maneman/web-kit/dates";
import { hasName } from "@rules/lib/person-name.ts";
import { cohorts } from "../content/cohorts.ts";
import { phoneWords } from "../lib/phone.ts";

/** Their name; their number while they have given us none, and neither once the number is someone else's. */
export function calledOf(name: string, mobile: string | null): string {
  if (hasName(name)) return name;
  return mobile === null ? cohorts.unknown : phoneWords(mobile);
}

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
