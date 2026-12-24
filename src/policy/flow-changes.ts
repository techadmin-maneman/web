// What may change about someone while they are in a flow, and move them (docs/decisions/0440-flows-move-by-events.md). Each is
// a question of the facts as they stand, so one told twice, late or out of order moves nobody who should not move, and
// one nobody told of is found at the next look.

import type { FlowFact } from "./flow-walk.ts";

export const FLOW_CHANGES = [
  "demo_lost",
  "demo_put_right",
  // A first fit booked at all since the demo, whether or not it was called off.
  "first_fit_booked",
  "fit_booked_or_ordered",
  "fit_or_order_called_off",
  "own_patch_marked",
  "own_patch_unmarked",
  "agreed_to_launches",
  "next_visit_booked",
  "next_visit_called_off",
  "visit_called_off",
  "questions_answered",
  "own_patch_visit_booked",
  "own_patch_visit_called_off",
  "lost_or_unmarked",
  "person_put_right",
  "credits_used",
  "credits_given_back",
] as const;
export type FlowChange = (typeof FLOW_CHANGES)[number];

type Is = (fact: FlowFact) => boolean;

const HOLDS: Readonly<Record<FlowChange, (is: Is) => boolean>> = {
  demo_lost: (is) => is("demo_lost"),
  demo_put_right: (is) => !is("demo_lost"),
  first_fit_booked: (is) => is("fit_was_booked"),
  fit_booked_or_ordered: (is) => is("fit_booked") || is("on_order"),
  fit_or_order_called_off: (is) => !is("fit_booked") && !is("on_order"),
  own_patch_marked: (is) => is("own_patch"),
  own_patch_unmarked: (is) => !is("own_patch"),
  agreed_to_launches: (is) => is("agreed_to_launches"),
  next_visit_booked: (is) => is("booked_since"),
  next_visit_called_off: (is) => !is("booked_since"),
  visit_called_off: (is) => is("visit_cancelled"),
  questions_answered: (is) => !is("questions_left"),
  own_patch_visit_booked: (is) => is("visit_booked_or_own_service_done"),
  own_patch_visit_called_off: (is) => !is("visit_booked_or_own_service_done"),
  lost_or_unmarked: (is) => is("person_lost") || !is("own_patch"),
  person_put_right: (is) => !is("person_lost") && is("own_patch"),
  credits_used: (is) => is("credits_used"),
  credits_given_back: (is) => !is("credits_used"),
};

/** The facts a change is told by. */
export function factsBehind(change: FlowChange): FlowFact[] {
  const asked = new Set<FlowFact>();
  // Asked with every fact so, then with none, so that no "or" or "and" stops short of one both times.
  for (const answer of [true, false])
    HOLDS[change]((fact) => {
      asked.add(fact);
      return answer;
    });
  return [...asked];
}

/** Whether a change has come about, by the facts as they stand. */
export const hasCome = (change: FlowChange, facts: ReadonlySet<FlowFact>): boolean =>
  HOLDS[change]((fact) => facts.has(fact));
