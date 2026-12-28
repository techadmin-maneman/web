// What an AI call can come to (docs/decisions/0441-calls-in-the-flows.md), in our own words whoever places it: its
// results, the answers a step asked it to find out, and which calls are tried again.

import { indiaDate, indiaTime } from "../lib/india-time.ts";
import type { Find } from "./call-kinds.ts";
import type { Ask } from "./flow-asks.ts";

export const CALL_RESULTS = [
  "done",
  "asked_for_person",
  "asked_not_to_be_called",
  "call_later",
  "wrong_number",
  "no_answer",
  "busy",
  "voicemail",
  "failed",
] as const;
export type CallResult = (typeof CALL_RESULTS)[number];

/** What a step comes to whose call rang nobody (docs/decisions/0461-what-a-call-is-told.md). No provider's word: they were never rung. */
export const NOT_CALLED = "not_called";

/** What a call to us alone can come to (docs/decisions/0470-calls-to-us.md): they rang, and said nothing. No flow asks after it. */
export const HUNG_UP = "hung_up";

/** What the Timeline says came of a call to a number nobody had proved: Growth's answer, nobody's in time, or the proof. */
export const ASK_OUTCOMES = ["call", "dont_call", "passed", "proved"] as const;
export type AskOutcome = (typeof ASK_OUTCOMES)[number];

/** The most times one call is tried. */
export const MOST_TRIES = 10;
/** The longest name of a call, as its box on the page holds it to too. */
export const LONGEST_CALL_NAME = 60;

/** The hours of the day in India any call is placed between, at the widest. */
export const CALL_HOURS = { from: 9, to: 21 } as const;

/** The times ops set for the calls, in minutes past midnight in India, never outside CALL_HOURS. */
export const CALL_TIMES_KEYS = ["opens", "closes"] as const;
export type CallTimes = Readonly<Record<(typeof CALL_TIMES_KEYS)[number], number>>;
export const CALL_TIMES: CallTimes = { opens: CALL_HOURS.from * 60, closes: CALL_HOURS.to * 60 };

/** Times that each fit their bounds but not each other: the calls end after they begin. */
export const callTimesConflicts = ({ opens, closes }: CallTimes): (readonly [string, string])[] =>
  closes <= opens ? [["closes", "opens"]] : [];

export const RINGS_FROM = ["now", "today", "tomorrow"] as const;
/** When a call may next be placed by those times, on whichever day `opens` is. */
export function ringsFrom({ opens, closes }: CallTimes, now: Date): (typeof RINGS_FROM)[number] {
  const [hours = 0, minutes = 0] = indiaTime(now).split(":").map(Number);
  const minute = 60 * hours + minutes;
  if (minute < opens) return "today";
  return minute < closes ? "now" : "tomorrow";
}

/** When a step's calls can really go: its own hours, cut to the times ops set; null where the two never meet. */
export function rungBetween(
  hours: { readonly from: number; readonly to: number },
  { opens, closes }: CallTimes,
): CallTimes | null {
  const between = { opens: Math.max(60 * hours.from, opens), closes: Math.min(60 * hours.to, closes) };
  return between.opens < between.closes ? between : null;
}

/** What the Timeline says a call came to: its result, or that nobody can say it was made. */
export const TOLD_RESULTS = [...CALL_RESULTS, "not_confirmed"] as const;
export type ToldResult = (typeof TOLD_RESULTS)[number];

/** What only the talk itself can come to; the rest a provider tells by how the call ended. */
export const SAID_RESULTS = [
  "done",
  "asked_for_person",
  "asked_not_to_be_called",
  "call_later",
  "wrong_number",
] as const satisfies readonly CallResult[];

/** Who spoke on a call: the person it was for, or somebody for them. Not known, it is taken for neither. */
export const SPOKE = ["them", "somebody_else"] as const;
export type Spoke = (typeof SPOKE)[number];

/** What a call may come to where the person themselves talked: what is found out on any other may be somebody else's. */
export const THEIR_OWN_RESULTS = [
  "done",
  "asked_for_person",
  "asked_not_to_be_called",
  "call_later",
] as const satisfies readonly (typeof SAID_RESULTS)[number][];
const THEIR_OWN: ReadonlySet<CallResult> = new Set<CallResult>(THEIR_OWN_RESULTS);
export const isTheirOwn = (result: CallResult): boolean => THEIR_OWN.has(result);

/** The results of a call that reached nobody; one that failed did where somebody spoke first. */
export const UNREACHED_RESULTS = ["no_answer", "busy", "voicemail", "failed"] as const satisfies readonly CallResult[];
const UNREACHED: ReadonlySet<CallResult> = new Set<CallResult>(UNREACHED_RESULTS);

type Came = { readonly result: CallResult; readonly seconds: number };

/** Whether nobody took a call. One that failed after somebody spoke was taken. */
export const isUnanswered = ({ result, seconds }: Came): boolean =>
  UNREACHED.has(result) && (result !== "failed" || seconds === 0);

/** Whether a call is tried again. */
export const isTriedAgain = (ended: Came, tries: { readonly made: number; readonly most: number }): boolean =>
  isUnanswered(ended) && tries.made < tries.most;

/** All that is noted of a call somebody else took, whatever they said: it is for whoever reads of the call, Care first. */
export const SOMEBODY_ELSE = "Somebody else answered.";

const LONGEST_NOTE = 240;

/** What the provider noted of a call, in a line or two: one that runs on ends after a whole word. Null for none. */
export function keptNote(given: string | null): string | null {
  const note = given?.trim() ?? "";
  if (note.length <= LONGEST_NOTE) return note === "" ? null : note;
  const cut = note.slice(0, LONGEST_NOTE - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export type Answer = boolean | number | string;
export type Answers = Readonly<Record<string, Answer>>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LONGEST_WORDS = 500;

/** A day that exists. */
function dayOf(given: string): string | null {
  if (!DAY.test(given)) return null;
  const at = new Date(`${given}T12:00:00+05:30`);
  return !Number.isNaN(at.getTime()) && indiaDate(at) === given ? given : null;
}

/** A time of day, "16:30". */
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * What was given for one question, as its type has it: a yes or a number may come as text. Null where it does not fit,
 * which is an answer not known.
 */
function answerOf(ask: Ask | Find, given: unknown): Answer | null {
  switch (ask.type) {
    case "yes_no":
      if (given === "true" || given === "false") return given === "true";
      return typeof given === "boolean" ? given : null;
    case "number":
      if (typeof given === "string" && NUMBER.test(given.trim())) return Number(given);
      return typeof given === "number" && Number.isFinite(given) ? given : null;
    case "day":
      return typeof given === "string" ? dayOf(given) : null;
    case "time":
      return typeof given === "string" && TIME.test(given.trim()) ? given.trim() : null;
    case "one_of":
      return typeof given === "string" && ask.options.includes(given) ? given : null;
    case "words":
      return typeof given === "string" && given.trim() !== "" ? given.trim().slice(0, LONGEST_WORDS) : null;
  }
}

/** The answers that fit what its kind, or a step of no kind, asked, by key. One missing, or of another type, is left out and never guessed. */
export const answersOf = (asks: readonly (Ask | Find)[], given: Readonly<Record<string, unknown>>): Answers =>
  Object.fromEntries(
    asks.flatMap((ask) => {
      const answer = Object.hasOwn(given, ask.key) ? answerOf(ask, given[ask.key]) : null;
      return answer === null ? [] : [[ask.key, answer] as const];
    }),
  );
