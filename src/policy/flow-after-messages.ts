// What follows a message that goes at once, in a flow a release brought: the steps ops added there, and those of the
// release's own that only its code takes, which no run goes past (src/domain/flows/after-messages.ts).

import { holdsPlace, isTimed } from "./flow-place.ts";
import type { FlowEvent } from "./flow-starts.ts";
import type { Wait, Walkable } from "./flow-walk.ts";
import { reachedFrom, type FlowDefinition, type FlowStep } from "./flows.ts";
import { isOwnMessage } from "./own-messages.ts";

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

/** Before the first step of ops' own a run comes to, by an ID no step of theirs can have. */
export const AT_THE_START = "_start";

/** A wait that is over as what it counts from is there. */
export const dueAtOnce = (id: string, after: "trigger" | { readonly step: string }, next: string): Wait => ({
  ...{ id, kind: "wait", until: { after, by: { minutes: 0 } } },
  next,
});

/** The steps, with the way for a wait whose time had gone by as they started due then too. */
export const withPastsDue = (steps: readonly FlowStep[]): FlowStep[] =>
  steps.flatMap((step): FlowStep[] => {
    if (step.kind !== "wait" || "events" in step.until || step.until.if_past === undefined) return [step];
    const past = `${AT_THE_START}_${step.id}`;
    return [{ ...step, until: { ...step.until, if_past: past } }, dueAtOnce(past, "trigger", step.until.if_past)];
  });

type Walked = Walkable & Partial<Pick<FlowDefinition, "falls">>;

/**
 * A version as a run begun by a message that goes at once walks it: as one of a flow ops made, which no write tells of,
 * whose start is that message.
 */
function fromTheMessage<Version extends Walked>(version: Version): Version {
  // One that holds no place has no steps of ops' own after such a message.
  if (!holdsPlace(version)) return version;
  const flow: Pick<FlowDefinition, "steps"> = version;
  const steps = flow.steps.flatMap((step): FlowStep[] => {
    if (step.kind !== "message" || isOwnMessage(step.template) || isTimed(flow, step.id)) return [step];
    const start = `${AT_THE_START}_${step.id}`;
    return [{ ...step, next: start }, dueAtOnce(start, { step: step.id }, step.next)];
  });
  return { ...version, made: true, steps: withPastsDue(steps) };
}

/** The versions of a flow as the runs read one way walk them. */
export const walkedBy = <Version extends Walked>(
  versions: ReadonlyMap<number, Version>,
  { afterMessages }: { readonly afterMessages?: true | undefined },
): ReadonlyMap<number, Version> =>
  afterMessages === true ? new Map([...versions].map(([id, version]) => [id, fromTheMessage(version)])) : versions;

/**
 * The steps an edit puts after what only the code goes past, with none of the code's messages between: nobody would come
 * to them. Whoever got one of those goes on to what follows it.
 */
export function beyondCode(was: FlowDefinition, now: FlowDefinition): string[] {
  const had = byId(was);
  const steps = new Map(
    now.steps.map((step): [string, FlowStep] => [
      step.id,
      step.kind === "message" && had.has(step.id) ? { id: step.id, kind: "end", outcome: "done" } : step,
    ]),
  );
  const beyond = new Set(now.steps.filter(isForCode).flatMap(({ id }) => [...reachedFrom(steps, id)]));
  return now.steps.filter(({ id }) => !had.has(id) && beyond.has(id)).map(({ id }) => id);
}

/** The waits only the code goes past that an edit leaves out: it goes past them still, which the flow would not say. */
export function codeWaitsLost(was: FlowDefinition, now: FlowDefinition): string[] {
  const steps = byId(now);
  return was.steps.filter((step) => isForCode(step) && !steps.has(step.id)).map(({ id }) => id);
}
