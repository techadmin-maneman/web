// What publishing a flow asks of the words in it that ops wrote: a message's passed by WhatsApp and going under the
// consent its kind brings, a call's approved as they stand. And which release can run a version that holds them.

import type { FlowDefinition, FlowStep } from "./flows.ts";
import { isOwnMessage, mayGoAs, type OwnMessageKind } from "./own-messages.ts";

/** The words of a message ops wrote that would go out now. */
interface WordsInForce {
  /** What WhatsApp files them as. */
  readonly category: string;
  /** Whether each language of them has the button that stops these messages. */
  readonly hasStop: boolean;
  /** Whether they say the day of a visit. */
  readonly saysVisitDay: boolean;
}

/** A message ops wrote, as publishing asks after it. */
export interface OwnMessage {
  readonly kind: OwnMessageKind;
  /** Null until WhatsApp has passed both languages. */
  readonly words: WordsInForce | null;
}

export type CallStep = Extract<FlowStep, { kind: "call" }>;
/** What of a call is approved: all that its person hears or is asked, and how often they are rung. */
export type CallWords = Pick<CallStep, "script" | "asks" | "tries" | "hours_apart" | "longest">;

/** What publishing reads of the words in a flow. */
export interface FlowWords {
  readonly messages: ReadonlyMap<string, OwnMessage>;
  /** The words approved for each call, by its step; none where no one has approved any. */
  readonly calls: ReadonlyMap<string, CallWords>;
  /** Whether the flow is about a visit. */
  readonly aboutVisit: boolean;
}

/** A value as text, its keys in one order, so that two that say the same are the same. */
const evened = (value: unknown): string =>
  JSON.stringify(value, (_key, each: unknown) =>
    typeof each === "object" && each !== null && !Array.isArray(each)
      ? Object.fromEntries(Object.entries(each).toSorted(([one], [other]) => (one < other ? -1 : 1)))
      : each,
  );

export const callWordsOf = ({ script, asks, tries, hours_apart, longest }: CallWords): CallWords => ({
  script,
  asks,
  tries,
  hours_apart,
  longest,
});

export const sameCallWords = (one: CallWords, other: CallWords): boolean =>
  evened(callWordsOf(one)) === evened(callWordsOf(other));

function messageProblem(id: string, message: OwnMessage | undefined, aboutVisit: boolean): string | null {
  if (message === undefined) return `${id} sends a message that is not there`;
  const { kind, words } = message;
  if (words === null) return `${id} has words WhatsApp has not passed in both languages`;
  if (!mayGoAs(kind, words.category)) return `${id} has words filed as ${words.category}, under too low a consent`;
  if (kind === "promotional" && !words.hasStop) return `${id} is promotional, and has no button to stop it`;
  if (words.saysVisitDay && !aboutVisit) return `${id} says the day of a visit, and the flow is about none`;
  return null;
}

function callProblem(step: CallStep, approved: CallWords | undefined): string | null {
  if (step.script.en.trim() === "" || step.script.hi.trim() === "") return `${step.id} has a language with no words`;
  return approved !== undefined && sameCallWords(step, approved) ? null : `${step.id} has words no one has approved`;
}

/** What is wrong with the words of a version's messages and calls, those switched off left out; empty where nothing is. */
export const wordProblems = ({ steps }: Pick<FlowDefinition, "steps">, words: FlowWords): string[] =>
  steps.flatMap((step) => {
    if ((step.kind !== "message" && step.kind !== "call") || step.off === true) return [];
    if (step.kind === "call") return callProblem(step, words.calls.get(step.id)) ?? [];
    if (!isOwnMessage(step.template)) return [];
    return messageProblem(step.id, words.messages.get(step.template), words.aboutVisit) ?? [];
  });

/** The first engine that can run a version: 3 where a message of it is one ops wrote, 2 where it calls, else 1. */
export function engineFor({ steps }: Pick<FlowDefinition, "steps">): 1 | 2 | 3 {
  if (steps.some((step) => step.kind === "message" && isOwnMessage(step.template))) return 3;
  return steps.some(({ kind }) => kind === "call") ? 2 : 1;
}
