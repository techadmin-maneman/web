// What publishing a flow asks of the words in it that ops wrote: a message's passed by WhatsApp and going under the
// consent its kind brings, a call's approved as they stand. And which release can run a version that holds them.

import { saysFirstName } from "./call-words.ts";
import type { CallWords, FLOW_EVENTS, FlowDefinition, FlowStep } from "./flows.ts";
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
  /** Whether it is a copy written from the visit its flow is about. */
  readonly needsVisit: boolean;
  /** Null until WhatsApp has passed both languages. */
  readonly words: WordsInForce | null;
}

export type CallStep = Extract<FlowStep, { kind: "call" }>;

export type FlowEvent = (typeof FLOW_EVENTS)[number];
/** What starts a flow about a visit, whose day its messages may say. `service_due` is about the visit before. */
const ABOUT_A_VISIT: ReadonlySet<FlowEvent> = new Set<FlowEvent>([
  "visit_booked",
  "visit_moved",
  "visit_cancelled",
  "move_proposed",
  "technician_on_the_way",
  "technician_at_gate",
  "technician_running_late",
  "technician_arrived",
  "client_not_home",
  "no_show_ruled",
  "dispute_ruled",
  "demo_done",
  "fit_done",
  "service_done",
  "own_patch_service_done",
]);
export const startsAboutVisit = (event: FlowEvent): boolean => ABOUT_A_VISIT.has(event);
/** Those that come of a visit that did not happen, or is told of as one: its being called off stops nothing they say. */
const OF_NO_VISIT_AHEAD: ReadonlySet<FlowEvent> = new Set<FlowEvent>([
  "visit_cancelled",
  "client_not_home",
  "no_show_ruled",
  "dispute_ruled",
]);
/** The starts about a visit that stands: once it is called off, or another takes its place, they have no more to say of it. */
export const STARTS_OF_STANDING: readonly FlowEvent[] = [...ABOUT_A_VISIT].filter(
  (event) => !OF_NO_VISIT_AHEAD.has(event),
);
/** Whether a flow is about a visit however it starts. */
export const isAboutVisit = ({ starts }: Pick<FlowDefinition, "starts">): boolean =>
  starts.every(({ event }) => startsAboutVisit(event));

/** What publishing reads of the words in a flow. */
export interface FlowWords {
  readonly messages: ReadonlyMap<string, OwnMessage>;
  /** All the words ever approved for each call, by its step: it may be published with any of them. */
  readonly calls: ReadonlyMap<string, readonly CallWords[]>;
}

/** A value as text, its keys in one order, so that two that say the same are the same. */
const evened = (value: unknown): string =>
  JSON.stringify(value, (_key, each: unknown) =>
    typeof each === "object" && each !== null && !Array.isArray(each)
      ? Object.fromEntries(Object.entries(each).toSorted(([one], [other]) => (one < other ? -1 : 1)))
      : each,
  );

export const callWordsOf = ({ call_kind: kind, script, asks, tries, hours_apart, longest }: CallWords): CallWords => ({
  ...(kind === undefined ? {} : { call_kind: kind }),
  script,
  asks,
  tries,
  hours_apart,
  longest,
});

/** What is approved of a call's words: not what it finds out where it names a kind, as the kind's own approval covers that. */
const approvedOf = (words: CallWords): CallWords =>
  words.call_kind === undefined ? callWordsOf(words) : { ...callWordsOf(words), asks: [] };

export const sameCallWords = (one: CallWords, other: CallWords): boolean =>
  evened(approvedOf(one)) === evened(approvedOf(other));

type Starts = Pick<FlowDefinition, "starts">;

function messageProblem(id: string, message: OwnMessage | undefined, { starts }: Starts): string | null {
  if (message === undefined) return `${id} sends a message that is not there`;
  const { kind, needsVisit, words } = message;
  // One start about a visit is enough: a person who came by another is written to from the visit they had. The code's
  // messages are written from no visit that was cancelled.
  const visits = starts.filter(({ event }) => startsAboutVisit(event));
  if (needsVisit && visits.every(({ event }) => event === "visit_cancelled")) {
    return `${id} is written from a visit, and the flow starts from ${visits.length === 0 ? "none" : "cancelled ones alone"}`;
  }
  if (words === null) return `${id} has words WhatsApp has not passed in both languages`;
  if (!mayGoAs(kind, words.category)) return `${id} has words filed as ${words.category}, under too low a consent`;
  if (kind === "promotional" && !words.hasStop) return `${id} is promotional, and has no button to stop it`;
  if (words.saysVisitDay && !isAboutVisit({ starts }))
    return `${id} says the day of a visit, and the flow is about none`;
  return null;
}

function callProblem(step: CallStep, approved: readonly CallWords[]): string | null {
  if (step.script.en.trim() === "" || step.script.hi.trim() === "") return `${step.id} has a language with no words`;
  return approved.some((words) => sameCallWords(step, words)) ? null : `${step.id} has words no one has approved`;
}

/** What is wrong with a step's words, for whoever mends it. */
export interface WordProblem {
  readonly step: string;
  readonly problem: string;
}

/** What is wrong with the words of a version's messages and calls, those switched off left out; empty where nothing is. */
export const wordProblems = (
  { steps, starts }: Pick<FlowDefinition, "steps" | "starts">,
  words: FlowWords,
): WordProblem[] =>
  steps.flatMap((step) => {
    if ((step.kind !== "message" && step.kind !== "call") || step.off === true) return [];
    if (step.kind === "message" && !isOwnMessage(step.template)) return [];
    const problem =
      step.kind === "call"
        ? callProblem(step, words.calls.get(step.id) ?? [])
        : messageProblem(step.id, words.messages.get(step.template), { starts });
    return problem === null ? [] : [{ step: step.id, problem }];
  });

/** Whether a step needs engine 3: a message ops wrote, or a call that says a first name, which engine 2 reads out as "{{1}}". */
const isOfThree = (step: FlowStep): boolean =>
  (step.kind === "message" && isOwnMessage(step.template)) ||
  (step.kind === "call" && (saysFirstName(step.script.en) || saysFirstName(step.script.hi)));

/** The first engine that can run a version: 2 where it calls, 3 where a step needs that, else 1. */
export function engineFor({ steps }: Pick<FlowDefinition, "steps">): 1 | 2 | 3 {
  if (steps.some(isOfThree)) return 3;
  return steps.some(({ kind }) => kind === "call") ? 2 : 1;
}
