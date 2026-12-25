// When a message after a wait may go (docs/decisions/0439-the-flow-engine.md), as the span the moment its wait counts
// from must be in: before `to` the wait has come, and from `from` on the message is not yet late. Worked out at each
// pass from the settings as they stand, so one changed needs no run mended. Days are India's.

import { addDays, indiaDate, indiaInstant } from "../lib/india-time.ts";
import { inDaytime } from "./flow-daytime.ts";
import { amountNow, type SettingLink } from "./flow-lengths.ts";
import type { FlowStep } from "./flows.ts";

type Wait = Extract<FlowStep, { kind: "wait" }>;
export type Late = Extract<FlowStep, { kind: "message" }>["late"];
export type Length = Exclude<Late, string>;

/** The number a link stands at; null where it names none. */
export type ValueOf = (link: SettingLink) => number | null;

/** ISO instants: from `from` on, where there is one, and before `to`. */
export interface Span {
  readonly from: string | null;
  readonly to: string;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A length in India's days, or in milliseconds; null where its setting names no number. */
function sizeOf(length: Length, valueOf: ValueOf): { readonly days: number } | { readonly ms: number } | null {
  const [unit, amount] = Object.entries(length)[0] ?? [];
  const size = amount === undefined ? null : amountNow(amount, valueOf);
  if (size === null) return null;
  if (unit === "days") return { days: size };
  return { ms: size * MINUTE_MS * (unit === "hours" ? 60 : 1) };
}

/** How far a wait for a time is from its moment: past it, or, below zero, ahead of it. Null for a wait for an event. */
export function offsetOf(
  { until }: Wait,
  valueOf: ValueOf,
): { readonly days: number } | { readonly ms: number } | null {
  if ("events" in until) return null;
  const size = sizeOf(until.by, valueOf);
  if (size === null || "after" in until) return size;
  return "days" in size ? { days: -size.days } : { ms: -size.ms };
}

const startOf = (day: string): number => indiaInstant(day, "00:00").getTime();
/** The time of day a wait in days ends: the start of its day where it names none. */
export const timeOf = ({ until }: Wait): string =>
  "events" in until || until.at === undefined ? "00:00" : inDaytime(until.at);
const iso = (ms: number): string => new Date(ms).toISOString();

/**
 * What a wait's moment must be before for the wait to have come by `now`: exactly its hours or minutes after the moment
 * it has not, and exactly that long before it, or with no length at all, it has. Null where it waits for no time.
 */
export function cameIfBefore(wait: Wait, now: Date, valueOf: ValueOf): string | null {
  const offset = offsetOf(wait, valueOf);
  if (offset === null) return null;
  if ("days" in offset) {
    const today = indiaDate(now);
    const hasTimeCome = now >= indiaInstant(today, timeOf(wait));
    return iso(startOf(addDays(today, (hasTimeCome ? 1 : 0) - offset.days)));
  }
  return iso(now.getTime() - offset.ms + (offset.ms <= 0 ? 1 : 0));
}

/**
 * The span for a message after `wait` that may go as late as `late`, `next` the wait after it. Null as above. One that may
 * go until a moment its wait does not count down to is held to that by whoever has the run (`hasDayGone`).
 */
export function openSpan(
  { wait, late, next }: { readonly wait: Wait; readonly late: Late; readonly next?: Wait | undefined },
  now: Date,
  valueOf: ValueOf,
): Span | null {
  const to = cameIfBefore(wait, now, valueOf);
  const offset = offsetOf(wait, valueOf);
  if (to === null || offset === null) return null;
  if (typeof late === "object") {
    const size = sizeOf(late, valueOf);
    // One with a time of day is late so long after that time, and any other so long after its day began.
    if (size !== null && "days" in offset && timeOf(wait) !== "00:00") {
      const ago = new Date(now.getTime() - ("days" in size ? size.days * DAY_MS : size.ms));
      return { from: cameIfBefore(wait, ago, valueOf), to };
    }
    return size === null ? null : { from: iso(Date.parse(to) - ("days" in size ? size.days * DAY_MS : size.ms)), to };
  }
  switch (late) {
    case "any":
      return { from: null, to };
    case "until_moment":
      return { from: "before" in wait.until ? iso(now.getTime() + 1) : null, to };
    case "until_next_wait":
      return { from: next === undefined ? null : cameIfBefore(next, now, valueOf), to };
    case "same_day":
      return {
        from: iso(
          "days" in offset ? startOf(addDays(indiaDate(now), -offset.days)) : startOf(indiaDate(now)) - offset.ms,
        ),
        to,
      };
  }
}

/** When a length from `now` is over, each day of it 24 hours; `now` itself where its setting names no number. */
export function overAt(length: Length, now: Date, valueOf: ValueOf): Date {
  const size = sizeOf(length, valueOf);
  if (size === null) return now;
  return new Date(now.getTime() + ("days" in size ? size.days * DAY_MS : size.ms));
}

/** When a wait's time comes, for its moment: its time of day, or the start of its day, where it is in days. Null as above. */
export function cameAt(wait: Wait, moment: Date, valueOf: ValueOf): Date | null {
  const offset = offsetOf(wait, valueOf);
  if (offset === null) return null;
  if ("days" in offset) return indiaInstant(addDays(indiaDate(moment), offset.days), timeOf(wait));
  return new Date(moment.getTime() + offset.ms);
}

/**
 * Whether a wait's time had come before what the flow is about was there, `since`, such as the visit booked. A time in
 * days had come on that day itself.
 */
export function hadCome(wait: Wait, moment: Date, since: Date, valueOf: ValueOf): boolean {
  const came = cameAt(wait, moment, valueOf);
  if (came === null) return false;
  return "events" in wait.until || !("days" in wait.until.by) ? since > came : since >= came;
}
