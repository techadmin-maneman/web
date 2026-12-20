// What the cohorts' tables say of when something last happened, and a read cut to what a list draws.

import type { Loaded } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, listDate, todayInIndia, yearInIndia } from "@maneman/web-kit/dates";

export const dayOf = (at: string): string => listDate(indiaDate(at), yearInIndia(apiNow()));

/** Today by the clock, before by the day. */
export const whenOf = (at: string): string => (indiaDate(at) === todayInIndia(apiNow()) ? indiaClock(at) : dayOf(at));

export const loadedAs = <From, To>(loaded: Loaded<From>, cut: (value: From) => To): Loaded<To> =>
  loaded.state === "loaded" ? { state: "loaded", value: cut(loaded.value) } : loaded;
