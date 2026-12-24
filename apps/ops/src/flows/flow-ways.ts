// The ways through a flow, for an edit to lead elsewhere (./flow-edit.ts): what a step takes with it when it moves, and
// the places a step can be put. A place is "start", a step's ID for right after it, "path:" with a path's ID for the
// first on it, or "fall:" with a fall-off's for the first of its own steps.

import { fallsOf, followsOf, reachedFrom, type Fall, type FlowDefinition, type FlowStep } from "@rules/policy/flows.ts";
import { otherWay, stopsHere, treeOf, type Path, type TreeNode } from "./flow-tree.ts";
import type { FlowRead } from "./step-words.ts";

type Wait = Extract<FlowStep, { kind: "wait" }>;
type Branch = Extract<FlowStep, { kind: "branch" }>;

/** One way out of a step, by the key its path has in the tree. */
export interface Way {
  readonly step: string;
  readonly key: string;
}
type Lead = (way: Way, now: string) => string;

const stepsById = ({ steps }: FlowDefinition) => new Map(steps.map((step) => [step.id, step]));

/** A wait whose time was already past, sent on elsewhere; where that is what follows it anyway, nothing is said of it. */
function waitLed(step: Wait, next: string, lead: Lead): Wait {
  const other = otherWay(step);
  const past = other === null ? undefined : lead({ step: step.id, key: "past" }, other);
  if ("events" in step.until) return { ...step, next, until: { ...step.until, if_none: past ?? step.until.if_none } };
  const { if_past: _, ...until } = step.until;
  return { ...step, next, until: past === undefined || past === next ? until : { ...until, if_past: past } };
}

const branchLed = (step: Branch, lead: Lead): Branch => ({
  ...step,
  paths: step.paths.map((path, at) => ({ ...path, next: lead({ step: step.id, key: String(at) }, path.next) })),
  otherwise: lead({ step: step.id, key: "else" }, step.otherwise),
});

function stepLed(step: FlowStep, lead: Lead): FlowStep {
  if (step.kind === "end") return step;
  if (step.kind === "branch") return branchLed(step, lead);
  const next = lead({ step: step.id, key: "0" }, step.next);
  if (step.kind === "wait") return waitLed(step, next, lead);
  if (step.kind === "message") return { ...step, next };
  return { ...step, next, if_none: lead({ step: step.id, key: "past" }, step.if_none) };
}

/** The flow with each way out of a step led where `lead` says. */
export const withWays = (flow: FlowDefinition, lead: Lead): FlowDefinition => ({
  ...flow,
  steps: flow.steps.map((step) => stepLed(step, lead)),
});

/** The flow with each fall-off as `change` leaves it, given the path it watches, "flow" for the whole of it. */
export function withFalls(
  flow: FlowDefinition,
  change: (falls: readonly Fall[], at: string) => Fall[],
): FlowDefinition {
  // A path that had no list of fall-offs, and is given none, goes without one still.
  const kept = (falls: readonly Fall[] | undefined, at: string): Fall[] | undefined => {
    const now = change(falls ?? [], at);
    return now.length === 0 ? undefined : now;
  };
  return {
    ...flow,
    ...(flow.falls === undefined ? {} : { falls: change(flow.falls, "flow") }),
    ...(flow.asides === undefined
      ? {}
      : { asides: flow.asides.map((each) => ({ ...each, falls: change(each.falls, `aside:${each.id}`) })) }),
    steps: flow.steps.map((step) => {
      if (step.kind !== "branch") return step;
      const { else_falls, ...rest } = step;
      const ofRest = kept(else_falls, `${step.id}:else`);
      return {
        ...rest,
        paths: step.paths.map(({ falls, ...path }, at) => {
          const ofPath = kept(falls, `${step.id}:${String(at)}`);
          return ofPath === undefined ? path : { ...path, falls: ofPath };
        }),
        ...(ofRest === undefined ? {} : { else_falls: ofRest }),
      };
    }),
  };
}

const leadFall = (flow: FlowDefinition, is: (fall: Fall) => boolean, next: string): FlowDefinition =>
  withFalls(flow, (falls) => falls.map((fall) => (is(fall) ? { id: fall.id, happens: fall.happens, next } : fall)));

/** Where the ways that part at a step meet again, as the page draws it; null where each ends. */
function meetingOf(nodes: readonly TreeNode[], id: string, after: string | null = null): string | null | undefined {
  for (const [at, node] of nodes.entries()) {
    const follows = nodes[at + 1]?.id ?? after;
    if (node.kind !== "step") continue;
    if (node.id === id) return stopsHere([node]) ? null : follows;
    for (const path of node.paths) {
      const found = meetingIn(path, id, follows);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}
function meetingIn({ steps, falls }: Path, id: string, after: string | null): string | null | undefined {
  const found = meetingOf(steps, id, after);
  if (found !== undefined) return found;
  const own = falls.map((drop) => meetingOf(drop.steps ?? [], id));
  return own.find((each) => each !== undefined);
}

/** A step with all that stands on its paths, and what follows it; `follows` is null where every path ends. */
export interface Block {
  readonly ids: ReadonlySet<string>;
  readonly follows: string | null;
  /** The ways out of it to what follows. */
  readonly exits: readonly Way[];
}

export function blockOf(flow: FlowRead, id: string): Block | null {
  const steps = stepsById(flow.definition);
  const step = steps.get(id);
  if (step === undefined || step.kind === "end") return null;
  if (step.kind !== "branch") return { ids: new Set([id]), follows: step.next, exits: [{ step: id, key: "0" }] };
  const tree = treeOf(flow);
  const asides = tree.asides.map((path) => meetingIn(path, id, null));
  const ofFalls = tree.falls.map((drop) => meetingOf(drop.steps ?? [], id));
  const follows = [meetingOf(tree.steps, id), ...asides, ...ofFalls].find((each) => each !== undefined) ?? null;
  const beyond = follows === null ? new Set<string>() : new Set([follows, ...reachedFrom(steps, follows)]);
  const ids = new Set([id, ...[...reachedFrom(steps, id)].filter((each) => !beyond.has(each))]);
  const exits: Way[] = [];
  withWays(flow.definition, (way, now) => {
    if (now === follows && ids.has(way.step)) exits.push(way);
    return now;
  });
  return { ids, follows, exits };
}

export const isWay = (ways: readonly Way[], { step, key }: Way): boolean =>
  ways.some((way) => way.step === step && way.key === key);

const leadWays = (flow: FlowDefinition, ways: readonly Way[], to: string): FlowDefinition =>
  withWays(flow, (way, now) => (isWay(ways, way) ? to : now));

/** The flow with a step first, which is where it starts. */
export function startingAt(flow: FlowDefinition, id: string): FlowDefinition {
  const first = flow.steps.filter((step) => step.id === id);
  return { ...flow, steps: [...first, ...flow.steps.filter((step) => step.id !== id)] };
}

/** A path aside begins elsewhere, and what falls off to it goes there with it. */
export function asideAt(flow: FlowDefinition, from: string, to: string): FlowDefinition {
  if (flow.asides?.some(({ next }) => next === from) !== true) return flow;
  const asides = flow.asides.map((each) => (each.next === from ? { ...each, next: to } : each));
  return leadFall({ ...flow, asides }, (fall) => "next" in fall && fall.next === from, to);
}

/** A place in a flow: the step that stands there now, and the flow with another led to instead. */
export interface Opening {
  readonly now: string;
  readonly lead: (flow: FlowDefinition, to: string) => FlowDefinition;
}

function openingOfPath(flow: FlowDefinition, id: string): Opening | null {
  if (id.startsWith("aside:")) {
    const aside = flow.asides?.find((each) => `aside:${each.id}` === id);
    return aside === undefined ? null : { now: aside.next, lead: (was, to) => asideAt(was, aside.next, to) };
  }
  const isIt = ({ step, key }: Way): boolean => `${step}:${key}` === id;
  const led: string[] = [];
  withWays(flow, (way, to) => {
    if (isIt(way)) led.push(to);
    return to;
  });
  const [now] = led;
  return now === undefined ? null : { now, lead: (was, to) => withWays(was, (way, at) => (isIt(way) ? to : at)) };
}

/** The place by its key; null for one that is not there, or that nobody comes to, as after a branch whose paths all end. */
export function openingAt(flow: FlowRead, place: string): Opening | null {
  const { definition } = flow;
  const [first] = definition.steps;
  if (place === "start") return first === undefined ? null : { now: first.id, lead: startingAt };
  if (place.startsWith("path:")) return openingOfPath(definition, place.slice("path:".length));
  if (place.startsWith("fall:")) {
    const id = place.slice("fall:".length);
    const fall = fallsOf(definition).find((each) => each.id === id);
    if (fall === undefined || !("next" in fall)) return null;
    return { now: fall.next, lead: (was, to) => leadFall(was, (each) => each.id === id, to) };
  }
  const block = blockOf(flow, place);
  const follows = block?.follows ?? null;
  if (block === null || follows === null) return null;
  return { now: follows, lead: (was, to) => leadWays(was, block.exits, to) };
}

/** Whether a place is where a step stands now: all who come to it come that way, whatever falls off to it. */
export function standsAt(flow: FlowRead, id: string, place: string): boolean {
  const opening = openingAt(flow, place);
  if (opening?.now !== id) return false;
  if (place === "start") return true;
  const its = blockOf(flow, id)?.ids;
  const led = opening.lead(flow.definition, "");
  const others = [led.steps[0]?.id, ...(led.asides ?? []).map(({ next }) => next)];
  withWays(led, ({ step }, to) => {
    if (its?.has(step) !== true) others.push(to);
    return to;
  });
  return !others.includes(id);
}

/** The wait every way on from a step meets first; undefined where they meet different ones, or one of them meets none. */
export function waitAhead(flow: FlowDefinition, from: string): string | undefined {
  const steps = stepsById(flow);
  const met = new Set<string>();
  const left = new Set([from]);
  for (const id of left) {
    const step = steps.get(id);
    if (step === undefined || step.kind === "wait" || step.kind === "end") met.add(id);
    else for (const next of followsOf(step)) left.add(next);
  }
  const [first] = met;
  return met.size === 1 && steps.get(first ?? "")?.kind === "wait" ? first : undefined;
}

/**
 * What a fall-off can watch: the whole flow, a path aside or a branch's path. The whole of one whose messages go at once
 * has none: nobody is in it before its message.
 */
export function watchable(flow: FlowDefinition): string[] {
  const places: string[] = [];
  withFalls(flow, (falls, at) => {
    places.push(at);
    return [...falls];
  });
  return places;
}

/** Whether a fall-off leads to a path, so that one of its own may take them back where they were. */
export function comesByFall(flow: FlowDefinition, at: string): boolean {
  const first = openingOfPath(flow, at)?.now;
  return first !== undefined && fallsOf(flow).some((fall) => "next" in fall && fall.next === first);
}

/** A fall-off that watches another part of the flow, and leads where it did. */
export function fallMoved(flow: FlowDefinition, id: string, to: string): FlowDefinition | null {
  const its = fallsOf(flow).find((fall) => fall.id === id);
  if (its === undefined || ("back" in its && !comesByFall(flow, to))) return null;
  return withFalls(flow, (falls, at) =>
    at === to
      ? [...falls.filter((fall) => fall.id !== id), falls.find((fall) => fall.id === id) ?? its]
      : falls.filter((fall) => fall.id !== id),
  );
}

/** The steps someone can come to: from the start, by a fall-off of the whole flow, or by one of a branch they come to. */
function comeTo(flow: FlowDefinition): ReadonlySet<string> {
  const steps = stepsById(flow);
  const wide = [...(flow.falls ?? []), ...(flow.asides ?? []).flatMap(({ falls }) => falls)];
  const nextOf = (falls: readonly Fall[]): string[] => falls.flatMap((fall) => ("next" in fall ? [fall.next] : []));
  const left = [...flow.steps.slice(0, 1).map(({ id }) => id), ...nextOf(wide)];
  const come = new Set<string>();
  for (let id = left.pop(); id !== undefined; id = left.pop()) {
    const step = steps.get(id);
    if (step === undefined || come.has(id)) continue;
    come.add(id);
    const falls =
      step.kind === "branch" ? [...step.paths.flatMap((path) => path.falls ?? []), ...(step.else_falls ?? [])] : [];
    left.push(...followsOf(step), ...nextOf(falls));
  }
  return come;
}

/** The flow without the steps nothing leads to any more, nor the paths aside nothing falls off to. */
export function pruned(flow: FlowDefinition): FlowDefinition {
  const falls = fallsOf(flow);
  const led = flow.asides?.filter(({ next }) => falls.some((fall) => "next" in fall && fall.next === next));
  const tidy = led === undefined ? flow : { ...flow, asides: led };
  const come = comeTo(tidy);
  const steps = tidy.steps.filter(({ id }) => come.has(id));
  if (steps.length === flow.steps.length && led?.length === flow.asides?.length) return flow;
  return pruned({ ...tidy, steps });
}
