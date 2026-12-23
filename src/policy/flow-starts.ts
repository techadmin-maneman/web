// What may start a flow, and when two flows start from the same thing (docs/decisions/0436-flows-as-data.md).

import { FLOW_EVENTS, type FlowDefinition, type OnlyFor } from "./flows.ts";

type FlowEvent = (typeof FLOW_EVENTS)[number];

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

type Started = Pick<FlowDefinition, "starts" | "only_for">;

/** The events that start both of two flows for the same person; none where nobody can be both they are for. */
export function sharedStarts(one: Started, other: Started): FlowEvent[] {
  if (!mayBothTake(one.only_for, other.only_for)) return [];
  const events = new Set(other.starts.map(({ event }) => event));
  return one.starts.flatMap(({ event }) => (events.has(event) ? [event] : []));
}
