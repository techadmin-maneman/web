// What the cohorts' tables say in a cell: who a row is of, and when something last happened.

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

export const dayOf = (at: string): string => listDate(indiaDate(at), yearInIndia(apiNow()));

/** Today by the clock, before by the day. */
export const whenOf = (at: string): string => (indiaDate(at) === todayInIndia(apiNow()) ? indiaClock(at) : dayOf(at));
