// The day the technician is working, the clock the boards write, and the two
// counts the evidence chain and the close-out show: what is left of the wait, and how long the
// job took.

import { distance } from "@maneman/web-kit/figures";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, clockOf, todayInIndia as indiaToday } from "@maneman/web-kit/dates";
import { dayTime, plainDay } from "@maneman/web-kit/plain-date";
import { runsOver as runsInto } from "@rules/policy/tech-alerts.ts";
// The schema rather than ../api.ts, so these can be read and tested in Node without the fetch client.
import type { components } from "../api-schema.ts";
import { hoursFromTo } from "./written.ts";

type JobSummary = components["schemas"]["TechnicianDayJob"];

/** Now by the API's clock: the phone's own can be hours out. */
export const apiDate = (): Date => new Date(apiNow());

/** Today's calendar date in India by the API's clock, YYYY-MM-DD: the day the app asks the backend for. */
export const todayInIndia = (at: Date = apiDate()): string => indiaToday(at.getTime());

export const dayAfter = (isoDate: string): string => addDays(isoDate, 1);
export const dayBefore = (isoDate: string): string => addDays(isoDate, -1);
export const daysAfter = (isoDate: string, days: number): string => addDays(isoDate, days);

/** "Thu 12 Nov": a day as Today's head and Leave's fields write it, and nothing for none chosen. */
export const dayDate = (isoDate: string): string => (isoDate === "" ? "" : plainDay(isoDate));

/** "9:30 am", "4:00 pm": every time the app writes, the head of Today, a job's row and its card alike. */
export const clock = clockOf;

/** When something was asked or done: its time today, or "Thu 12 Nov, 9:05 am" on an earlier day. */
export function stamp(instant: string, now: Date = apiDate()): string {
  return todayInIndia(new Date(instant)) === todayInIndia(now) ? clockOf(instant) : dayTime(instant);
}

/** "11:30 am to 12:00 pm": when the technician is to arrive, from the start to the end of the client's arrival window. */
export const arrival = (job: { readonly starts_at: string; readonly arrives_by: string }): string =>
  hoursFromTo(job.starts_at, job.arrives_by);

/** Whether a job under way runs into the next one, by the rule the API's running-over alert follows. */
export const runsOver = (job: JobSummary, now: Date): boolean =>
  runsInto(
    {
      starts_at: job.starts_at,
      started_at: job.progress.started_at,
      minutes: job.minutes,
      finish_by: job.next?.finish_by ?? null,
    },
    now,
  );

/** The sector beside a job, which is all the place a locked job carries. */
export const where = (sector: string | null): string => sector ?? "";

/** "1.4 km", "240 m": how far the check-in measured the phone from the door. */
export const metres = distance;

/** "11:42", the minutes and seconds left of the no-show wait; "0:00" once it has run. */
export function countdown(msLeft: number): string {
  const left = Math.max(0, Math.ceil(msLeft / 1000));
  return `${String(Math.floor(left / 60))}:${String(left % 60).padStart(2, "0")}`;
}

/** A job's length in hours and minutes, from Start job to the outcome. */
export function lengthOf(fromMs: number, toMs: number): { hours: number; minutes: number } {
  const minutes = Math.max(0, Math.round((toMs - fromMs) / 60_000));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
