// What follows a message that goes at once, in a flow a release brought: the steps ops added there, and those of the
// release's own that only its code takes, which no run goes past (src/domain/flows/after-messages.ts).

import type { FlowEvent } from "./flow-starts.ts";
import { reachedFrom, type FlowDefinition, type FlowStep } from "./flows.ts";

/** A wait for something only the code is told of, which sends what follows it from a write of its own. */
const isForCode = (step: FlowStep): boolean => step.kind === "wait" && "events" in step.until;

const byId = ({ steps }: Pick<FlowDefinition, "steps">) => new Map(steps.map((step) => [step.id, step]));

/** The step a run begins at once this message has gone; null where nothing was added after it. */
export function stepAfterMessage(flow: Pick<FlowDefinition, "steps">, message: string): string | null {
  const steps = byId(flow);
  const sent = steps.get(message);
  const next = sent?.kind === "message" ? steps.get(sent.next) : undefined;
  return next === undefined || next.kind === "end" || isForCode(next) ? null : next.id;
}

/** What started whoever is sent this message: the event a branch on the way asks for, or the one no branch does. */
export function eventBefore(flow: Pick<FlowDefinition, "steps" | "starts">, message: string): FlowEvent | null {
  const steps = byId(flow);
  const asked = flow.steps.flatMap((step) =>
    step.kind === "branch"
      ? step.paths.flatMap(({ when, next }) =>
          when.flatMap((each) => ("event" in each ? [{ event: each.event, next }] : [])),
        )
      : [],
  );
  const on = asked.find(({ next }) => next === message || reachedFrom(steps, next).has(message));
  if (on !== undefined) return on.event;
  return flow.starts.find(({ event }) => !asked.some((each) => each.event === event))?.event ?? null;
}

/** A version as a run after a message walks it: it ends where only the code goes on. */
export const endingAtCode = <Flow extends FlowDefinition>(flow: Flow): Flow => ({
  ...flow,
  falls: flow.falls ?? [],
  steps: flow.steps.map((step): FlowStep => (isForCode(step) ? { id: step.id, kind: "end", outcome: "done" } : step)),
});

/** The steps an edit puts after what only the code goes past: nobody would come to them. */
export function beyondCode(was: FlowDefinition, now: FlowDefinition): string[] {
  const steps = byId(now);
  const had = byId(was);
  const beyond = new Set(now.steps.filter(isForCode).flatMap(({ id }) => [...reachedFrom(steps, id)]));
  return now.steps.filter(({ id }) => !had.has(id) && beyond.has(id)).map(({ id }) => id);
}
