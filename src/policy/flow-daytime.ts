// The times of day a wait may end at (./flows.ts): nothing of ours is timed for the night.

import { CALL_HOURS } from "./calls.ts";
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
