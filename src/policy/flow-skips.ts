// The waits whose skip passes over other steps than it did (./flow-diff.ts): it leads where it led, so its own way says
// nothing, yet whoever that wait is past for misses a step put between. So of one whose wait there was taken out, which
// leads to what came after it.

import { textOf } from "./flow-edits.ts";
import { followsOf, reachedFrom, type FlowDefinition, type FlowStep } from "./flows.ts";

type Steps = ReadonlyMap<string, FlowStep>;
const stepsById = ({ steps }: FlowDefinition): Steps => new Map(steps.map((step) => [step.id, step]));

interface Skip {
  readonly next: string;
  readonly to: string;
}

/** Where a wait skips to, and what follows it; null for one that does not. */
function skipOf(steps: Steps, id: string): Skip | null {
  const step = steps.get(id);
  if (step?.kind !== "wait" || "events" in step.until) return null;
  const to = step.until.if_past;
  return to === undefined || to === step.next ? null : { next: step.next, to };
}

/** A step, or what came after it where it was taken out, and those passed on the way there. */
function keptFrom(old: Steps, held: Steps, from: string): { readonly to: string; readonly gone: ReadonlySet<string> } {
  const gone = new Set<string>();
  let to = from;
  for (let step = old.get(to); step !== undefined && !held.has(to) && !gone.has(to); step = old.get(to)) {
    if (step.kind === "end") break;
    gone.add(to);
    to = step.kind === "branch" ? step.otherwise : step.next;
  }
  return { to, gone };
}

/**
 * The steps between a wait and where it skips to, which are those nobody comes to from there: where each leads, and what
 * a branch asks. How long a wait is and when a message goes are no matter, as those who skip came to neither. `gone`
 * are those taken out from where it skipped to.
 */
function between(steps: Steps, { next, to }: Skip, gone: ReadonlySet<string> = new Set()): string {
  const beyond = reachedFrom(steps, to);
  const placeOf = (id: string): string => {
    const step = steps.get(id);
    if (id === to || gone.has(id)) return "there";
    if (step?.kind === "end") return `end ${step.outcome}`;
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
    // One that leaves the flow misses all there is, as it did.
    if (before === null || after === null || (old.get(before.to)?.kind ?? "end") === "end") return false;
    const { to, gone } = keptFrom(old, held, before.to);
    return to === after.to && between(old, { ...before, to }, gone) !== between(held, after);
  };
  return new Set(now.steps.map(({ id }) => id).filter(isOther));
}
