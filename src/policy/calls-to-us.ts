// What a call made to us comes to (docs/decisions/0471-what-a-call-to-us-comes-to.md), by what its provider's record of it says.

import { DAY_MS } from "../lib/durations.ts";
import { addDays, indiaDate, indiaInstant } from "../lib/india-time.ts";
import { toE164 } from "../lib/mobile.ts";
import { clockOf } from "./care-hours.ts";
import { answersOf, CALL_RESULTS, HUNG_UP, isUnanswered, type CallResult } from "./calls.ts";

export const RESULTS_TO_US = [...CALL_RESULTS, HUNG_UP] as const;
export type ResultToUs = (typeof RESULTS_TO_US)[number];

/** Whether Care took a call to us that was passed to them. */
export const PASSED = ["taken", "missed"] as const;
export type Passed = (typeof PASSED)[number];

interface Ended {
  readonly result: CallResult;
  readonly seconds: number;
  readonly transcript: readonly { readonly who: "assistant" | "person" }[];
  readonly passed: Passed | null;
}

/**
 * What it came to: they hung up where they are heard saying nothing. One with no word of what was said that went on for
 * some time was a talk, and where nobody can tell what they said it failed, which is Care's to ask. Whoever was passed to
 * Care had asked for them: where nobody took it they still do, but for a stop.
 */
export function resultToUs({ result, seconds, transcript, passed }: Ended): ResultToUs {
  const isSilent = !transcript.some(({ who }) => who === "person");
  if (passed === null && isSilent && (transcript.length > 0 || seconds === 0)) return HUNG_UP;
  if (result === "failed") return "failed";
  if (passed === "missed" && result !== "asked_not_to_be_called") return "asked_for_person";
  return isUnanswered({ result, seconds }) ? "failed" : result;
}

/** A whole number in the form every number is kept in, India's or another country's; null for any other. */
const ABROAD = /^\+[1-9]\d{6,14}$/;
export function numberGiven(said: string | null): string | null {
  if (said === null) return null;
  const whole = said.replace(/[\s()-]/g, "");
  return toE164(whole) ?? (ABROAD.test(whole) && !whole.startsWith("+91") ? whole : null);
}

/** The furthest day anybody is called back on: one after it was most likely heard wrong. */
const BACK_WITHIN_MS = 90 * DAY_MS;

/**
 * When to call them back, by the day and the time they asked for on a call that `ended`: a time alone is the next one there
 * was then, however late the call is read, and a day alone is as Care open, at `opens` minutes past midnight. Null where
 * they asked for neither; "unusable" where what they gave is no day or time, was past already as they spoke, or is too far
 * off, which only somebody who asks them can put right.
 */
export function callBackAt(
  asked: { readonly day: string | null; readonly time: string | null },
  { ended, opens }: { readonly ended: Date; readonly opens: number },
): Date | "unusable" | null {
  if ([asked.day, asked.time].every((said) => said === null || said.trim() === "")) return null;
  const parts = (["day", "time"] as const).map((type) => ({ key: type, name: type, type }));
  const { day, time } = answersOf(parts, asked);
  if (typeof day !== "string" && typeof time !== "string") return "unusable";
  const at = (date: string) => indiaInstant(date, typeof time === "string" ? time : clockOf(opens));
  const today = indiaDate(ended);
  const next = at(today) > ended ? at(today) : at(addDays(today, 1));
  const back = typeof day === "string" ? at(day) : next;
  return back > ended && back.getTime() - ended.getTime() <= BACK_WITHIN_MS ? back : "unusable";
}

/** The furthest off Care are given a time to call at: a task may leave the board this long after the call. */
const CARE_WITHIN_MS = 14 * DAY_MS;

/** What a call comes to, and who has next what was asked for on it: a follow-up, Care by a task, or nobody. */
export interface Next {
  readonly result: ResultToUs;
  readonly followUp: Date | null;
  /** When Care are to call: as the call ended, where no time was given that can be used. */
  readonly careAt: Date | null;
}

/**
 * Who has it: the only place this is decided. Care have whatever no follow-up would show, and a problem or
 * a call nobody could read has a task of its own by that alone (src/domain/calls/call-tasks.ts).
 */
export function nextOf(call: {
  readonly result: ResultToUs;
  readonly passed: Passed | null;
  readonly back: Date | "unusable" | null;
  readonly problem: boolean;
  /** The number was only said on the call: its record is given nothing but a task. */
  readonly isSaid: boolean;
  /** Whether a follow-up set for them now is one staff would see, and stands over none set since they called. */
  readonly isFollowedUp: boolean;
  readonly ended: Date;
  readonly now: Date;
}): Next {
  const { result, passed, back, isSaid, ended } = call;
  const nobody: Next = { result, followUp: null, careAt: null };
  if (passed === "taken" || result === HUNG_UP || result === "wrong_number" || result === "failed") return nobody;
  if (result === "asked_not_to_be_called") return isSaid ? { ...nobody, careAt: ended } : nobody;
  const time = back === "unusable" ? null : back;
  const careAt = time !== null && time.getTime() - ended.getTime() < CARE_WITHIN_MS ? time : ended;
  if (result === "asked_for_person") return { ...nobody, careAt };
  if (!isSaid && call.isFollowedUp && time !== null && time > call.now) return { ...nobody, followUp: time };
  if (back !== null || result === "call_later") return { result: "call_later", followUp: null, careAt };
  return isSaid && !call.problem ? { ...nobody, careAt: ended } : nobody;
}
