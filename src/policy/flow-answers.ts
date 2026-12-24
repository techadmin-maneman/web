// What a flow can be asked about the people in it: the facts its source reads (src/domain/flows/pass.ts). One it does not
// read would count as not so, and send everyone the other way, so an edit may not ask it.

import { factsBehind, FLOW_CHANGES, type FlowChange } from "./flow-changes.ts";
import { MADE_FLOW_FACTS, START_EVENTS } from "./flow-starts.ts";
import type { FlowFact } from "./flow-walk.ts";
import { fallsOf, FLOW_AUDIENCE, type FlowDefinition, type FlowStep } from "./flows.ts";

/** Read for everyone, whatever flow they are in. */
const CONSENTS = ["agreed_to_launches", "agreed_to_visits"] as const satisfies readonly FlowFact[];

/** What is read besides for each timed flow, however its runs started. */
const READ: Readonly<Record<string, readonly FlowFact[]>> = {
  day: ["demo", "own_patch_service", "questions_left", "visit_cancelled"],
  after: ["demo_lost", "fit_was_booked", "fit_booked", "on_order", "own_patch", "own_patch_welcomed"],
  fit: ["replacement", "review_asked"],
  service: [],
  own: ["own_patch", "visit_booked_or_own_service_done", "person_lost"],
  next: ["booked_since", "service_overdue"],
  credits: ["credits_used"],
};

/**
 * The flows a release brought whose messages all go at once and that ops may add to: whoever got one goes on to the steps
 * after it as in a flow ops made (src/domain/flows/after-messages.ts), so the same is known of them.
 */
const GOES_ON: ReadonlySet<string> = new Set(["tryon", "waitlist", "booking", "site", "recall", "moves", "referrals"]);

/** The facts a branch of a flow may ask: `MADE_FLOW_FACTS` in one ops made; none in a locked one, which nobody adds to. */
export const answersOf = (flow: string, isMade = false): readonly FlowFact[] => {
  if (isMade || GOES_ON.has(flow)) return MADE_FLOW_FACTS;
  const read = READ[flow];
  return read === undefined ? [] : [...CONSENTS, ...read];
};

const toldBy = (answers: readonly FlowFact[]): readonly FlowChange[] =>
  FLOW_CHANGES.filter((change) => factsBehind(change).every((fact) => answers.includes(fact)));
const MADE_FLOW_CHANGES: readonly FlowChange[] = toldBy(MADE_FLOW_FACTS);

/** The changes a fall-off of a flow may watch for: those told by facts it reads. */
export function changesOf(flow: string, isMade = false): readonly FlowChange[] {
  if (isMade) return MADE_FLOW_CHANGES;
  const answers = answersOf(flow);
  return answers.length === 0 ? [] : toldBy(answers);
}

function conditionsOf(step: FlowStep) {
  if (step.kind === "branch") return step.paths.flatMap(({ when }) => when);
  return step.kind === "message" ? (step.unless ?? []) : [];
}
const factsIn = ({ steps }: FlowDefinition): string[] =>
  steps.flatMap(conditionsOf).flatMap((each) => {
    if ("fact" in each) return [each.fact];
    return "not" in each ? [each.not] : [];
  });

const notKnown = (asked: string): string => `${asked} is not known in this flow`;

/** What a version asks, or watches for, that is in neither. */
const askedBeside = (now: FlowDefinition, facts: ReadonlySet<string>, changes: ReadonlySet<string>): string[] => [
  ...factsIn(now).filter((fact) => !facts.has(fact)),
  ...fallsOf(now).flatMap(({ happens }) => (changes.has(happens) ? [] : [happens])),
];

/** What an edit of a flow asks, or watches for, that nothing there can tell; what stood before it is not asked again. */
export const unansweredIn = (flow: string, was: FlowDefinition, now: FlowDefinition): string[] =>
  askedBeside(
    now,
    new Set([...answersOf(flow), ...factsIn(was)]),
    new Set([...changesOf(flow), ...fallsOf(was).map(({ happens }) => happens)]),
  ).map(notKnown);

/** The same of a flow ops made, with what starts it, whom it is for and what ends it early, which are theirs to change. */
export function unansweredInMade(now: FlowDefinition): string[] {
  const facts: ReadonlySet<string> = new Set(MADE_FLOW_FACTS);
  const people: ReadonlySet<string> = new Set([...MADE_FLOW_FACTS, ...FLOW_AUDIENCE]);
  const events: ReadonlySet<string> = new Set(START_EVENTS);
  return [
    ...now.starts.flatMap(({ event }) => (events.has(event) ? [] : [`${event} starts no flow`])),
    ...[
      ...now.only_for.flatMap((each) => (typeof each === "string" && !people.has(each) ? [each] : [])),
      ...now.leaves.filter((fact) => !facts.has(fact)),
      ...askedBeside(now, facts, new Set(MADE_FLOW_CHANGES)),
    ].map(notKnown),
  ];
}
