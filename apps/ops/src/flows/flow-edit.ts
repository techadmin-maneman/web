// What ops change in a flow, each edit the whole flow as it then stands (docs/decisions/0436-flows-as-data.md). The
// server holds every one of them to the flow's locks as it is kept.

import { CALL_HOURS } from "@rules/policy/calls.ts";
import { textOf } from "@rules/policy/flow-edits.ts";
import { amountNow } from "@rules/policy/flow-lengths.ts";
import { haveDayAt, momentsAt } from "@rules/policy/flow-moments.ts";
import {
  reachedFrom,
  type Fall,
  type FlowDefinition,
  type FlowStep,
  type Length,
  type SettingAmount,
} from "@rules/policy/flows.ts";
import { otherWay, stepsIn, type Path } from "./flow-tree.ts";
import {
  asideAt,
  blockOf,
  isWay,
  openingAt,
  standsAt,
  pruned,
  startingAt,
  waitAhead,
  withFalls,
  withWays,
  type Block,
  type Way,
} from "./flow-ways.ts";
import type { FlowRead } from "./step-words.ts";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;
type Wait = Of<"wait">;
type Branch = Of<"branch">;
export type When = Branch["paths"][number]["when"];
/** Of what follows a new path or branch: a later step, or where the flow goes on. */
export const ON = "on";

const stepOf = ({ steps }: FlowDefinition, id: string): FlowStep | undefined => steps.find((step) => step.id === id);

const withStep = (flow: FlowDefinition, id: string, change: (step: FlowStep) => FlowStep): FlowDefinition => ({
  ...flow,
  steps: flow.steps.map((step) => (step.id === id ? change(step) : step)),
});

/** An ID no version of the flow has used, so that what is counted and named by a step's ID is never another's. */
export function freshId(
  kind: "message" | "wait" | "branch" | "end" | "fall",
  versions: readonly FlowDefinition[],
): string {
  const said = JSON.stringify(versions);
  let at = 1;
  while (said.includes(`added_${kind}_${String(at)}"`)) at += 1;
  return `added_${kind}_${String(at)}`;
}

/** A new call's ID. Its words are kept by it apart from the flow, so it is never one two people adding at once share. */
export const callId = (): string => `added_call_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

// ————— A message —————

export const messageGoes = (flow: FlowDefinition, id: string, goes: Of<"message">["goes"]): FlowDefinition =>
  withStep(flow, id, (step) => (step.kind === "message" ? { ...step, goes } : step));

export const messageLate = (flow: FlowDefinition, id: string, late: Of<"message">["late"]): FlowDefinition =>
  withStep(flow, id, (step) => (step.kind === "message" ? { ...step, late } : step));

type Late = Extract<Of<"message">["late"], string>;
/**
 * How late a message may be let go where it stands: until a wait only where there is one to end, and until the visit only
 * where everyone who comes there has one.
 */
export function latesOf(definition: FlowDefinition, id: string, isMade = false): Late[] {
  const { steps } = definition;
  const byId = new Map(steps.map((step) => [step.id, step]));
  const after = reachedFrom(byId, id);
  const waits = steps.filter((step) => step.kind === "wait");
  const comesDown = waits.some(({ id: wait, until }) => "before" in until && reachedFrom(byId, wait).has(id));
  return [
    "any",
    "same_day",
    ...(waits.some((wait) => after.has(wait.id)) ? (["until_next_wait"] as const) : []),
    ...(comesDown && haveDayAt(definition, id, isMade) ? (["until_moment"] as const) : []),
  ];
}

export const switched = (flow: FlowDefinition, id: string, isOn: boolean): FlowDefinition =>
  withStep(flow, id, (step) => {
    if (step.kind !== "message" && step.kind !== "call") return step;
    const { off: _, ...rest } = step;
    return isOn ? rest : { ...rest, off: true };
  });

// ————— A wait —————

/** What a wait counts from, and which side of it the wait ends. */
export interface Counted {
  readonly side: "before" | "after";
  readonly moment: Moment;
}
type Timed = Exclude<Wait["until"], { events: unknown }>;
type Moment = Extract<Timed, { after: unknown }>["after"];
export type Unit = "days" | "hours" | "minutes";
/** How long, as it is typed. */
export interface Typed {
  readonly unit: Unit;
  readonly many: number;
}
export type IfPast = "on" | "skip" | "end";

const lengthOf = ({ until }: Wait): Length | null => ("events" in until ? until.longest : until.by);
function partsOf(length: Length): { unit: Unit; amount: number | SettingAmount } {
  if ("days" in length) return { unit: "days", amount: length.days };
  return "hours" in length ? { unit: "hours", amount: length.hours } : { unit: "minutes", amount: length.minutes };
}
const lengthIn = ({ unit, many }: Typed): Length =>
  ({ days: { days: many }, hours: { hours: many }, minutes: { minutes: many } })[unit];

export function typedOf(flow: FlowRead, step: Wait): Typed | null {
  const length = lengthOf(step);
  if (length === null) return null;
  const valueOf = (link: { setting: string; key?: string }) =>
    flow.links.find(({ setting, key }) => setting === link.setting && key === link.key)?.value ?? null;
  const { unit, amount } = partsOf(length);
  const many = amountNow(amount, valueOf);
  return many === null ? null : { unit, many };
}

/** A wait as long as given; only one in days keeps the time of day it ends. */
function longer(wait: Wait, length: Length): Wait {
  if ("events" in wait.until) return { ...wait, until: { ...wait.until, longest: length } };
  const { at, ...until } = wait.until;
  return { ...wait, until: { ...until, by: length, ...(at !== undefined && "days" in length ? { at } : {}) } };
}

/** The days a wait stands past another whose setting it shared in the version a release brought; null where it shared none. */
function apart(release: FlowDefinition, one: string, other: string): number | null {
  const linkOf = (id: string): SettingAmount | null => {
    const step = stepOf(release, id);
    const length = step?.kind === "wait" ? lengthOf(step) : null;
    const amount = length === null ? 0 : partsOf(length).amount;
    return typeof amount === "number" ? null : amount;
  };
  const [mine, its] = [linkOf(one), linkOf(other)];
  if (mine === null || its === null) return null;
  if (mine.setting !== its.setting || mine.key !== its.key) return null;
  return (its.plus ?? 0) - (mine.plus ?? 0);
}

/**
 * A wait of another length. The waits that shared its setting go with it, as they did while the setting was theirs, but
 * for one ops have since set apart.
 */
export function waitOf(flow: FlowRead, release: FlowDefinition, id: string, typed: Typed): FlowDefinition {
  const was = stepOf(flow.definition, id);
  const before = was?.kind === "wait" ? typedOf(flow, was) : null;
  const steps = flow.definition.steps.map((step) => {
    if (step.kind !== "wait") return step;
    if (step.id === id) return longer(step, lengthIn(typed));
    const further = apart(release, id, step.id);
    const now = typedOf(flow, step);
    if (further === null || before === null || now?.unit !== before.unit) return step;
    if (now.many !== before.many + further) return step;
    const many = typed.many + further * (typed.unit === "days" ? 1 : 24);
    // None at all is a length a wait for a time may have, as its box allows.
    const least = "events" in step.until ? 1 : 0;
    return longer(step, lengthIn({ unit: typed.unit, many: Math.max(least, many) }));
  });
  return { ...flow.definition, steps };
}

export function waitFrom(flow: FlowDefinition, id: string, { side, moment }: Counted): FlowDefinition {
  return withStep(flow, id, (step) => {
    if (step.kind !== "wait" || "events" in step.until) return step;
    const { by, at, if_past } = step.until;
    const kept = { ...(at === undefined ? {} : { at }), ...(if_past === undefined ? {} : { if_past }) };
    return { ...step, until: { ...timed({ side, moment }, by), ...kept } };
  });
}

/** A wait in days ended at a time of day, "10:00"; null for as its day begins. */
export const waitEndsAt = (flow: FlowDefinition, id: string, at: string | null): FlowDefinition =>
  withStep(flow, id, (step) => {
    if (step.kind !== "wait" || "events" in step.until || !("days" in step.until.by)) return step;
    const { at: _, ...until } = step.until;
    return { ...step, until: at === null ? until : { ...until, at } };
  });

const timed = ({ side, moment }: Counted, by: Timed["by"]): Timed =>
  side === "before" ? { before: moment, by } : { after: moment, by };

/** The steps on the way to one, each before those it leads to: one ops added stands last in the flow's own list. */
export function stepsBefore({ steps }: FlowDefinition, id: string): FlowStep[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  return steps
    .map((step) => ({ step, after: reachedFrom(byId, step.id) }))
    .filter(({ after }) => after.has(id))
    .sort((one, other) => other.after.size - one.after.size)
    .map(({ step }) => step);
}

/**
 * What a wait at a place may count from: what the flow's other waits do, where everyone who comes there has it, and the
 * last message on the way to `at`, the step it comes after. In a flow ops made, also after its start, and either side of
 * the day that brings.
 */
export function countedAt(
  { definition, made }: Pick<FlowRead, "definition" | "made">,
  place: string,
  at = place,
): Counted[] {
  const { steps } = definition;
  const known = new Set(momentsAt(definition, place, made));
  const before = [...stepsBefore(definition, at), ...steps.filter((step) => step.id === at)];
  const last = before.findLast((step) => step.kind === "message" || step.kind === "call");
  const found = new Map<string, Counted>();
  for (const moment of made === true ? known : []) {
    if (moment !== "trigger") found.set(`before ${moment}`, { side: "before", moment });
    found.set(`after ${moment}`, { side: "after", moment });
  }
  for (const step of steps) {
    if (step.kind !== "wait" || "events" in step.until) continue;
    const { until } = step;
    const counted: Counted =
      "before" in until ? { side: "before", moment: until.before } : { side: "after", moment: until.after };
    if (typeof counted.moment === "string" && known.has(counted.moment))
      found.set(`${counted.side} ${counted.moment}`, counted);
  }
  return [...found.values(), ...(last === undefined ? [] : [{ side: "after" as const, moment: { step: last.id } }])];
}

/** Where someone goes whose time had come already: `skip` is the next wait, where every way on meets the same one. */
export function pastTo(flow: FlowDefinition, from: string, past: IfPast): string | undefined {
  if (past === "on") return undefined;
  if (past === "skip") return waitAhead(flow, from);
  return flow.steps.find((step) => step.kind === "end" && step.outcome === "done")?.id;
}

export const waitPast = (flow: FlowDefinition, id: string, past: IfPast): FlowDefinition =>
  pruned(
    withStep(flow, id, (step) => {
      if (step.kind !== "wait" || "events" in step.until) return step;
      const { if_past: _, ...until } = step.until;
      const to = pastTo(flow, step.next, past);
      return { ...step, until: to === undefined ? until : { ...until, if_past: to } };
    }),
  );

/** The same as a choice of a wait there now; null where there is nowhere so to go. */
export const pastPick = (flow: FlowDefinition, { id, next }: Wait, past: IfPast): FlowDefinition | null =>
  past !== "on" && pastTo(flow, next, past) === undefined ? null : waitPast(flow, id, past);

// ————— A step's place —————

/** Every way into a step led to what follows it, from outside what it takes with it. */
function takenOut(flow: FlowDefinition, id: string, block: Block): FlowDefinition {
  const { follows } = block;
  if (follows === null) return flow;
  const led = withWays(asideAt(flow, id, follows), ({ step }, now) =>
    now === id && !block.ids.has(step) ? follows : now,
  );
  return led.steps[0]?.id === id ? startingAt(led, follows) : led;
}

const leadOut = (flow: FlowDefinition, exits: readonly Way[], to: string): FlowDefinition =>
  withWays(flow, (way, now) => (isWay(exits, way) ? to : now));

/**
 * A step put elsewhere, with all that stands on its paths; null where it stands there now, can stand there no more than
 * here, or would take another step out of the flow, as one put on a path of its own would.
 */
export function moved(flow: FlowRead, id: string, place: string): FlowDefinition | null {
  const block = blockOf(flow, id);
  if (block === null) return null;
  if (block.follows === null || block.ids.has(place) || standsAt(flow, id, place)) return null;
  const out = { ...flow, definition: takenOut(flow.definition, id, block) };
  const opening = openingAt(out, place);
  if (opening === null) return null;
  const there = opening.lead(leadOut(out.definition, block.exits, opening.now), id);
  // One that skips to the next wait skips to the one next there; any other that would now go back goes straight on.
  const was = stepOf(flow.definition, id);
  const skips = was?.kind === "wait" && otherWay(was) === waitAhead(flow.definition, was.next);
  const goesBack = reachedFrom(new Map(there.steps.map((step) => [step.id, step])), id).has(id);
  const now = pruned(skips || goesBack ? waitPast(there, id, skips ? "skip" : "on") : there);
  const kept = new Set(now.steps.map((step) => step.id));
  const losesOne = flow.definition.steps.some((step) => step.kind !== "end" && !kept.has(step.id));
  return losesOne || textOf(now) === textOf(flow.definition) ? null : now;
}

/**
 * A step taken out, what led to it going on to what followed. Of a branch the path of everyone else stays, and the rest
 * go. A fall-off that led to it leads nowhere, for ops to say where instead.
 */
export function removed(flow: FlowDefinition, id: string): FlowDefinition {
  const step = stepOf(flow, id);
  if (step === undefined || step.kind === "end") return flow;
  const follows = step.kind === "branch" ? step.otherwise : step.next;
  const led = withWays(asideAt(flow, id, follows), (_, now) => (now === id ? follows : now));
  const first = led.steps[0]?.id === id ? startingAt(led, follows) : led;
  return pruned({ ...first, steps: first.steps.filter((each) => each.id !== id) });
}

const added = (flow: FlowRead, place: string, step: (now: string) => FlowStep): FlowDefinition | null => {
  const opening = openingAt(flow, place);
  if (opening === null) return null;
  const its = step(opening.now);
  return pruned(opening.lead({ ...flow.definition, steps: [...flow.definition.steps, its] }, its.id));
};

export type NewMessage = Pick<Of<"message">, "id" | "template" | "goes" | "late">;
export const messageAdded = (flow: FlowRead, place: string, message: NewMessage) =>
  added(flow, place, (next) => ({ ...message, kind: "message", next }));

export type NewCall = Pick<Of<"call">, "id" | "call_kind" | "tries" | "hours_apart" | "longest"> & {
  readonly name: string;
};
/** A call that says nothing yet, and finds out what its kind does: its words are put in it as they are approved. Without a result it goes on the same way. */
export const callAdded = (flow: FlowRead, place: string, call: NewCall) =>
  added(flow, place, (next) => ({
    ...{ ...call, kind: "call", script: { en: "", hi: "" }, hours: { ...CALL_HOURS } },
    asks: [...(flow.call_kinds?.find(({ id }) => id === call.call_kind)?.finds ?? [])],
    ...{ if_none: next, next },
  }));

export interface NewWait extends Typed {
  readonly id: string;
  readonly counted: Counted;
  readonly past: IfPast;
}
export const waitAdded = (flow: FlowRead, place: string, { id, counted, past, ...typed }: NewWait) =>
  added(flow, place, (next) => {
    const to = pastTo(flow.definition, next, past);
    const until = { ...timed(counted, lengthIn(typed)), ...(to === undefined || to === next ? {} : { if_past: to }) };
    return { id, kind: "wait", until, next };
  });

export interface NewPath {
  readonly when: When;
  readonly to: string;
}
export interface NewBranch {
  readonly id: string;
  readonly paths: readonly NewPath[];
  readonly otherwise: string;
}
export const branchAdded = (flow: FlowRead, place: string, { id, paths, otherwise }: NewBranch) =>
  added(flow, place, (now) => ({
    id,
    kind: "branch",
    paths: paths.map(({ when, to }) => ({ when, next: to === ON ? now : to })),
    otherwise: otherwise === ON ? now : otherwise,
  }));

/** The flow ended at a place: what only came after it goes. */
export function endedAt(flow: FlowRead, place: string, id: string): FlowDefinition | null {
  const has = flow.definition.steps.find((step) => step.kind === "end" && step.outcome === "done");
  const opening = openingAt(flow, place);
  if (opening === null) return null;
  const end: FlowStep = has ?? { id, kind: "end", outcome: "done" };
  const steps = has === undefined ? [...flow.definition.steps, end] : flow.definition.steps;
  return pruned(opening.lead({ ...flow.definition, steps }, end.id));
}

// ————— A branch's paths —————

const withBranch = (flow: FlowDefinition, id: string, change: (branch: Branch) => Branch): FlowDefinition =>
  withStep(flow, id, (step) => (step.kind === "branch" ? change(step) : step));

export const pathAsks = (flow: FlowDefinition, id: string, at: number, when: When): FlowDefinition =>
  withBranch(flow, id, (branch) => ({
    ...branch,
    paths: branch.paths.map((path, each) => (each === at ? { ...path, when } : path)),
  }));

export function pathAdded(flow: FlowRead, id: string, { when, to }: NewPath): FlowDefinition {
  const follows = blockOf(flow, id)?.follows ?? null;
  return withBranch(flow.definition, id, (branch) => ({
    ...branch,
    paths: [...branch.paths, { when, next: to === ON ? (follows ?? branch.otherwise) : to }],
  }));
}

export const pathRemoved = (flow: FlowDefinition, id: string, at: number): FlowDefinition =>
  pruned(withBranch(flow, id, (branch) => ({ ...branch, paths: branch.paths.filter((_, each) => each !== at) })));

/** A path asked one place earlier, or later. */
export const pathMoved = (flow: FlowDefinition, id: string, at: number, by: -1 | 1): FlowDefinition =>
  withBranch(flow, id, (branch) => {
    const path = branch.paths[at];
    const paths = branch.paths.filter((_, each) => each !== at);
    return path === undefined ? branch : { ...branch, paths: paths.toSpliced(at + by, 0, path) };
  });

/** Where a path leads once its steps are done. */
export function pathThen(flow: FlowRead, path: Path, to: string): FlowDefinition {
  const [step = ""] = path.id.split(":");
  const follows = blockOf(flow, step)?.follows ?? null;
  const target = to === ON ? follows : to;
  const last = path.steps.at(-1);
  const now = last === undefined || last.kind === "step" ? follows : last.id;
  if (target === null || now === null) return flow.definition;
  const within = new Set(stepsIn(path.steps).map(({ id }) => id));
  return pruned(
    withWays(flow.definition, (way, at) =>
      at === now && (within.has(way.step) || `${way.step}:${way.key}` === path.id) ? target : at,
    ),
  );
}

export const asideNamed = (flow: FlowDefinition, id: string, name: string): FlowDefinition =>
  flow.asides === undefined
    ? flow
    : { ...flow, asides: flow.asides.map((each) => (`aside:${each.id}` === id ? { ...each, name } : each)) };

// ————— Fall-offs —————

/** Where a fall-off leads besides a step: where they were, or to steps of its own. */
export const BACK = "back";
export const OWN = "own";
export interface NewFall {
  /** The path it watches, by its ID, or "flow". */
  readonly at: string;
  readonly happens: Fall["happens"];
  readonly to: string;
}

const fallOf = (id: string, { happens, to }: NewFall): Fall =>
  to === BACK ? { id, happens, back: true } : { id, happens, next: to };

/** A fall-off's own ID begins with that of the branch or the path aside it watches. */
const fallId = (at: string, id: string): string => {
  const [head = "", key = ""] = at.split(":");
  return at === "flow" ? id : `${head === "aside" ? key : head}.${id}`;
};

/** A fall-off added; one with steps of its own begins with an end, which steps are then put before. */
export function fallAdded(flow: FlowDefinition, fall: NewFall, ids: { fall: string; end: string }): FlowDefinition {
  const isOwn = fall.to === OWN;
  const end: FlowStep = { id: ids.end, kind: "end", outcome: "done" };
  const its = fallOf(fallId(fall.at, ids.fall), isOwn ? { ...fall, to: ids.end } : fall);
  const wide = isOwn ? { ...flow, steps: [...flow.steps, end] } : flow;
  return pruned(withFalls(wide, (falls, at) => (at === fall.at ? [...falls, its] : [...falls])));
}

export const fallRemoved = (flow: FlowDefinition, id: string): FlowDefinition =>
  pruned(withFalls(flow, (falls) => falls.filter((fall) => fall.id !== id)));

/** What a fall-off watches for, or where it leads, changed where it stands. */
export function fallChanged(flow: FlowDefinition, id: string, fall: NewFall, end: string): FlowDefinition {
  const isOwn = fall.to === OWN;
  const wide: FlowDefinition = isOwn
    ? { ...flow, steps: [...flow.steps, { id: end, kind: "end", outcome: "done" }] }
    : flow;
  const now = fallOf(id, isOwn ? { ...fall, to: end } : fall);
  return pruned(withFalls(wide, (falls) => falls.map((each) => (each.id === id ? now : each))));
}
