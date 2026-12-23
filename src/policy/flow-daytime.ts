// The times of day a flow keeps to (./flows.ts): no wait of ours ends in the night, and a call goes within the hours ops
// set for all of them.

import { CALL_HOURS, type CallTimes } from "./calls.ts";
import type { FlowDefinition } from "./flows.ts";

const hour = (of: number): string => `${String(of).padStart(2, "0")}:00`;
const [FROM, TO] = [hour(CALL_HOURS.from), hour(CALL_HOURS.to)];

/** A wait's own time of day, one stored outside those hours as the nearest within them. */
export function inDaytime(at: string): string {
  if (at < FROM) return FROM;
  return at > TO ? TO : at;
}

/** The waits that end at night, which no draft may hold. One already in force is held to the day instead of stopped. */
export const nightProblems = ({ steps }: Pick<FlowDefinition, "steps">): string[] =>
  steps.flatMap((step) => {
    const at = step.kind !== "wait" || "events" in step.until ? undefined : step.until.at;
    return at === undefined || inDaytime(at) === at ? [] : [`${step.id} ends outside ${FROM} to ${TO}`];
  });

/** As much of a step as that asks: a call alone has hours. */
interface MayRing {
  readonly id: string;
  readonly hours?: { readonly from: number; readonly to: number } | undefined;
  readonly off?: true | undefined;
}

/** The calls whose own hours never meet those ops set, so nobody is ever rung. */
export const neverRungIn = (
  { steps }: { readonly steps: readonly MayRing[] },
  { opens, closes }: CallTimes,
): string[] =>
  steps.flatMap(({ id, hours, off }) =>
    hours !== undefined && off !== true && Math.max(60 * hours.from, opens) >= Math.min(60 * hours.to, closes)
      ? [id]
      : [],
  );
