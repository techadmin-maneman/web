// What may start a flow, and when two flows start from the same thing (docs/decisions/0436-flows-as-data.md).

import type { FlowFact } from "./flow-walk.ts";
import { FLOW_EVENTS, type FlowDefinition, type OnlyFor } from "./flows.ts";

export type FlowEvent = (typeof FLOW_EVENTS)[number];

/** A sign-in code and a request about someone's data have one answer each, and start nothing else. */
const STARTS_NOTHING_ELSE = [
  "code_asked",
  "concern_raised",
  "concern_answered",
  "deletion_asked",
  "deletion_ruled",
] as const satisfies readonly FlowEvent[];
export type StartEvent = Exclude<FlowEvent, (typeof STARTS_NOTHING_ELSE)[number]>;

/** What ops may start a flow from. */
export const START_EVENTS: readonly StartEvent[] = FLOW_EVENTS.filter(
  (event): event is StartEvent => !STARTS_NOTHING_ELSE.some((each) => each === event),
);

/** What a flow ops made may ask of someone: of the person, and of the visit it is about, where it is about one. */
export const MADE_FLOW_FACTS = [
  "agreed_to_launches",
  "agreed_to_visits",
  "booked_since",
  "fit_booked",
  "fit_was_booked",
  "visit_booked_or_own_service_done",
  "on_order",
  "own_patch",
  "own_patch_welcomed",
  "questions_left",
  "person_lost",
  "review_asked",
  "demo",
  "demo_lost",
  "replacement",
  "own_patch_service",
  "visit_cancelled",
  "second_service",
  "service_overdue",
  "credits_used",
] as const satisfies readonly FlowFact[];
export type MadeFact = (typeof MADE_FLOW_FACTS)[number];

/** The starts about no visit of the person's own. */
const NO_VISIT: ReadonlySet<string> = new Set([
  "number_left",
  "messaged_us",
  "tryon_done",
  "area_not_served",
  "area_opened",
  "site_booking_answered",
  "booking_given_back",
  "payment_asked",
  "payment_made",
  "refund_made",
  "friend_fitted",
  "referral_ruled",
  "own_patch_marked",
  "batch_recalled",
] satisfies StartEvent[]);

/** The day a start brings with it, besides its own time, that a wait may count from; null for one that brings none. */
export function dayOfStart(event: string): "visit" | "service_due" | "credits_end" | null {
  if (event === "service_due") return event;
  if (event === "credits_ending") return "credits_end";
  return NO_VISIT.has(event) ? null : "visit";
}

/** Of each of these, one at most is true at a time. */
const ONE_OF: readonly (readonly OnlyFor[])[] = [
  ["lead", "consulted", "fitted", "active"],
  ["demo", "a_fit", "a_service"],
];

/** Whether one person may be who two flows are both for. They count on one campaign link at most (ADR 0421). */
export function mayBothTake(one: readonly OnlyFor[], other: readonly OnlyFor[]): boolean {
  const all = [...one, ...other];
  const links = new Set(all.flatMap((each) => (typeof each === "string" ? [] : each.came_by)));
  if (links.size > 1) return false;
  return ONE_OF.every((group) => new Set(all.filter((each) => group.includes(each))).size <= 1);
}

interface Started {
  readonly starts: readonly Pick<FlowDefinition["starts"][number], "event">[];
  readonly only_for: readonly OnlyFor[];
}

/** The events that start both of two flows for the same person; none where nobody can be both they are for. */
export function sharedStarts(one: Started, other: Started): FlowEvent[] {
  if (!mayBothTake(one.only_for, other.only_for)) return [];
  const events = new Set(other.starts.map(({ event }) => event));
  return one.starts.flatMap(({ event }) => (events.has(event) ? [event] : []));
}
