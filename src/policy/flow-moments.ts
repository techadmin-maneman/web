// Which moments someone in a flow has, by what started it for them: a client marked as wearing another brand's hair patch
// has no visit to count from, and a wait there that counted from one would never end.

import { pathsOf } from "./flow-place.ts";
import { dayOfStart } from "./flow-starts.ts";
import { followsOf, type Fall, type FlowDefinition, type FlowStep } from "./flows.ts";

type Branch = Extract<FlowStep, { kind: "branch" }>;
type Until = Exclude<Extract<FlowStep, { kind: "wait" }>["until"], { events: unknown }>;
type Moment = Extract<Until, { after: unknown }>["after"];
type Named = Extract<Moment, string>;

/** What a wait counts from; null for one that waits for an event. */
function momentOf(step: FlowStep): Moment | null {
  if (step.kind !== "wait" || "events" in step.until) return null;
  return "before" in step.until ? step.until.before : step.until.after;
}

interface Led {
  readonly place: string;
  readonly next: string;
}
const byFalls = (falls: readonly Fall[] = []): Led[] =>
  falls.flatMap((fall) => ("next" in fall ? [{ place: `fall:${fall.id}`, next: fall.next }] : []));

/** The paths of a branch that someone an event started may take. */
function pathsFor({ id, paths, otherwise, else_falls }: Branch, event: string): Led[] {
  const led: Led[] = [];
  for (const [at, { when, next, falls }] of paths.entries()) {
    if (when.every((each) => "event" in each && each.event !== event)) continue;
    led.push({ place: `path:${id}:${String(at)}`, next }, ...byFalls(falls));
    if (when.some((each) => "event" in each && each.event === event)) return led;
  }
  return [...led, { place: `path:${id}:else`, next: otherwise }, ...byFalls(else_falls)];
}

const ledFrom = (step: FlowStep, event: string): Led[] =>
  step.kind === "branch" ? pathsFor(step, event) : followsOf(step).map((next) => ({ place: step.id, next }));

/**
 * The places someone an event started may come to: steps by their ID, and paths and fall-offs as the console names them. A
 * step a path alone leads to is watched by its fall-offs, whichever way they came to it: asked of flows ops made, and of
 * any edit.
 */
function placesOf(flow: FlowDefinition, event: string, isWatched = false): ReadonlySet<string> {
  const watched = isWatched ? pathsOf({ ...flow, falls: flow.falls ?? [] }) : [];
  const steps = new Map(flow.steps.map((step) => [step.id, step]));
  const places = new Set<string>(["start"]);
  const left: Led[] = [
    ...flow.steps.slice(0, 1).map(({ id }) => ({ place: "start", next: id })),
    ...byFalls(flow.falls),
  ];
  for (let led = left.pop(); led !== undefined; led = left.pop()) {
    places.add(led.place);
    const step = steps.get(led.next);
    if (step === undefined || places.has(step.id)) continue;
    places.add(step.id);
    left.push(...ledFrom(step, event));
    for (const { own, falls } of watched) if (own.has(step.id)) left.push(...byFalls(falls));
    for (const aside of flow.asides ?? [])
      if (aside.next === step.id)
        left.push({ place: `path:aside:${aside.id}`, next: aside.next }, ...byFalls(aside.falls));
  }
  return places;
}

/** The moments known of whoever an event started, by the waits a flow has for them. */
const knownIn = (flow: FlowDefinition, places: ReadonlySet<string>): ReadonlySet<Named> =>
  new Set(
    flow.steps.flatMap((step) => {
      const moment = places.has(step.id) ? momentOf(step) : null;
      return typeof moment === "string" ? moment : [];
    }),
  );

/** What a start of a flow ops made brings: its own time, and its day where it has one. */
function broughtBy(event: string): ReadonlySet<Named> {
  const day = dayOfStart(event);
  return new Set<Named>(day === null ? ["trigger"] : ["trigger", day]);
}

/**
 * The moments that everyone who may come to a place of a flow has: in a release's, those its other waits count from; in
 * one ops made, those its starts bring, whatever waits it has.
 */
export function momentsAt(flow: FlowDefinition, place: string, isMade = false): Named[] {
  const known = flow.starts
    .map(({ event }) => ({ event, places: placesOf(flow, event, isMade) }))
    .filter(({ places }) => places.has(place))
    .map(({ event, places }) => (isMade ? broughtBy(event) : knownIn(flow, places)));
  const [first, ...others] = known;
  return [...(first ?? [])].filter((moment) => others.every((each) => each.has(moment)));
}

/** The waits of a flow ops made that count from a day which not everyone who comes to them brought with their start. */
export function daylessIn(flow: FlowDefinition): string[] {
  const without = flow.starts.flatMap(({ event }) => {
    const places = placesOf(flow, event, true);
    const day = dayOfStart(event);
    return flow.steps.filter((step) => {
      const moment = places.has(step.id) ? momentOf(step) : null;
      return typeof moment === "string" && moment !== "trigger" && moment !== day;
    });
  });
  return [...new Set(without.map(({ id }) => id))];
}

/** Whether everyone who may come to a place has a day of their own there, such as their visit's. */
export const haveDayAt = (flow: FlowDefinition, place: string, isMade = false): boolean =>
  flow.starts.every(({ event }) => {
    const places = placesOf(flow, event, isMade);
    const had = isMade ? broughtBy(event) : knownIn(flow, places);
    return !places.has(place) || [...had].some((moment) => moment !== "trigger");
  });

/** The messages on that may go until a day which not everyone who comes to them has. */
export const endlessIn = (flow: FlowDefinition, isMade: boolean): string[] =>
  flow.steps.flatMap((step) => {
    const goesUntilDay = step.kind === "message" && step.late === "until_moment" && step.off !== true;
    return goesUntilDay && !haveDayAt(flow, step.id, isMade) ? [step.id] : [];
  });

/** The waits an edit leaves counting from a moment someone who comes to them has not. */
export function momentless(was: FlowDefinition, now: FlowDefinition): string[] {
  const without = now.starts.flatMap(({ event }) => {
    const known = knownIn(was, placesOf(was, event, true));
    const places = placesOf(now, event, true);
    return now.steps.filter((step) => {
      const moment = places.has(step.id) ? momentOf(step) : null;
      return typeof moment === "string" && moment !== "trigger" && !known.has(moment);
    });
  });
  return [...new Set(without.map(({ id }) => id))];
}
