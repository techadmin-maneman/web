// The times of the day in India a flow's promotional messages go between (docs/decisions/0445-what-starts-a-flow.md): one
// due outside them waits for the next opening. A message about a visit, or one that answers a client, has none.

import { addDays, indiaDate, indiaInstant, indiaTime } from "../lib/india-time.ts";
import { CALL_TIMES, type CallTimes } from "./calls.ts";

/** In minutes past midnight, as the calls' own are, and never outside the widest theirs may be. */
export type PromotionTimes = CallTimes;
export const PROMOTION_TIMES: PromotionTimes = CALL_TIMES;

/** A minute past midnight as a time of day: 570 is "09:30". */
export const timeOfMinute = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export const isPromotionTime = ({ opens, closes }: PromotionTimes, now: Date): boolean => {
  const time = indiaTime(now);
  return time >= timeOfMinute(opens) && time < timeOfMinute(closes);
};

/** When they next open: later today, or tomorrow once today's have begun. */
export function nextPromotionTime({ opens }: PromotionTimes, now: Date): Date {
  const today = indiaDate(now);
  const time = timeOfMinute(opens);
  return indiaInstant(indiaTime(now) < time ? today : addDays(today, 1), time);
}

/** A moment just before today's end, for what comes by the hour: one that has not come by then never does within them. */
export const lastPromotionTime = ({ closes }: PromotionTimes, now: Date): Date =>
  indiaInstant(indiaDate(now), timeOfMinute(closes - 1));
