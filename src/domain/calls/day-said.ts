import { listDate, shortWeekday, yearInIndia } from "@maneman/web-kit/dates";

/** A day as a call is told it: "Thu 8 Oct", and "Thu 8 Oct 2025" where that is not this year. */
export const daySaid = (isoDate: string, now: Date): string =>
  `${shortWeekday(isoDate)} ${listDate(isoDate, yearInIndia(now.getTime()))}`;
