// What a flow can be asked about the people in it: the facts its source reads (src/domain/flows/pass.ts). One it does not
// read would count as not so, and send everyone the other way, so an edit may not ask it.

import { factsBehind, FLOW_CHANGES, type FlowChange } from "./flow-changes.ts";
import type { FlowFact } from "./flow-walk.ts";
import { fallsOf, type FlowDefinition, type FlowStep } from "./flows.ts";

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

/** The facts a branch of a flow may ask; none in a flow whose messages go at once, where nobody waits to be asked of. */
export const answersOf = (flow: string): readonly FlowFact[] => {
  const read = READ[flow];
  return read === undefined ? [] : [...CONSENTS, ...read];
};

/** The changes a fall-off of a flow may watch for: those told by facts it reads. */
export function changesOf(flow: string): readonly FlowChange[] {
  const answers = answersOf(flow);
  if (answers.length === 0) return [];
  return FLOW_CHANGES.filter((change) => factsBehind(change).every((fact) => answers.includes(fact)));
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

/** What an edit of a flow asks, or watches for, that nothing there can tell; what stood before it is not asked again. */
export function unansweredIn(flow: string, was: FlowDefinition, now: FlowDefinition): string[] {
  const facts = new Set<string>([...answersOf(flow), ...factsIn(was)]);
  const changes = new Set<string>([...changesOf(flow), ...fallsOf(was).map(({ happens }) => happens)]);
  return [
    ...factsIn(now).filter((fact) => !facts.has(fact)),
    ...fallsOf(now).flatMap(({ happens }) => (changes.has(happens) ? [] : [happens])),
  ].map((asked) => `${asked} is not known in this flow`);
}
