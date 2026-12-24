// The waits whose skip passes over other steps than it did (./flow-diff.ts): it leads where it led, so its own way says
// nothing, yet whoever that wait is past for misses a step put between.

import { textOf } from "./flow-edits.ts";
import { followsOf, reachedFrom, type FlowDefinition, type FlowStep } from "./flows.ts";

type Steps = ReadonlyMap<string, FlowStep>;
const stepsById = ({ steps }: FlowDefinition): Steps => new Map(steps.map((step) => [step.id, step]));

/** Where a wait skips to, and what follows it; null for one that does not, or whose skip leaves the flow. */
function skipOf(steps: Steps, id: string): { readonly next: string; readonly to: string } | null {
  const step = steps.get(id);
  if (step?.kind !== "wait" || "events" in step.until) return null;
  const to = step.until.if_past;
  if (to === undefined || to === step.next || (steps.get(to)?.kind ?? "end") === "end") return null;
  return { next: step.next, to };
}

/**
 * The steps between a wait and where it skips to, which are those nobody comes to from there: where each leads, and what
 * a branch asks. How long a wait is and when a message goes are no matter, as those who skip came to neither.
 */
function between(steps: Steps, { next, to }: { readonly next: string; readonly to: string }): string {
  const beyond = reachedFrom(steps, to);
  const placeOf = (id: string): string => {
    const step = steps.get(id);
    if (step?.kind === "end") return `end ${step.outcome}`;
    if (id === to) return "there";
    return beyond.has(id) ? "beyond" : id;
  };
  const its = [...new Set([next, ...reachedFrom(steps, next)])].filter((id) => placeOf(id) === id).toSorted();
  const each = its.map((id) => {
    const step = steps.get(id);
    const asks = step?.kind === "branch" ? step.paths.map(({ when }) => when) : [];
    return [id, asks, step === undefined ? [] : followsOf(step).map(placeOf)];
  });
  return textOf([placeOf(next), each]);
}

/** Those waits, by their IDs. */
export function skipsOver(was: FlowDefinition, now: FlowDefinition): ReadonlySet<string> {
  const [old, held] = [stepsById(was), stepsById(now)];
  const isOther = (id: string): boolean => {
    const [before, after] = [skipOf(old, id), skipOf(held, id)];
    if (before === null || before.to !== after?.to) return false;
    return between(old, before) !== between(held, after);
  };
  return new Set(now.steps.map(({ id }) => id).filter(isOther));
}
