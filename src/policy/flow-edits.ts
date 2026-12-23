// What an edit of a flow may not do (docs/decisions/0437-locked-flows.md): what starts it and whom it is for stay as they
// are, a message is neither added nor given another text, none is left to go in the night, and a locked step keeps what
// its lock names.

import { momentless } from "./flow-moments.ts";
import { isTimed, waitsBefore } from "./flow-place.ts";
import { reachedFrom, type FlowDefinition, type FlowStep, type StepLocks } from "./flows.ts";

/** What a "place" lock leaves open: whether the step is on, and what follows it. */
const OPEN_IN_PLACE: ReadonlySet<string> = new Set(["off", "next"]);

/** A value as text, its keys in order, so two that say the same are the same. */
export function textOf(value: unknown): string {
  return JSON.stringify(value, (_, held: unknown) =>
    typeof held === "object" && held !== null && !Array.isArray(held)
      ? Object.fromEntries(Object.entries(held).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : held,
  );
}

const inPlace = (step: FlowStep): object =>
  Object.fromEntries(Object.entries(step).filter(([key]) => !OPEN_IN_PLACE.has(key)));

/** All that decides whether and when a step is come to: each step before it, a branch by what it asks and which way leads there. */
function wayTo({ steps }: FlowDefinition, id: string): string {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const leads = (from: string): boolean => from === id || reachedFrom(byId, from).has(id);
  const way = steps.flatMap((step): [string, unknown][] => {
    if (step.id === id || !leads(step.id)) return [];
    if (step.kind !== "branch") return [[step.id, inPlace(step)]];
    return [[step.id, [step.paths.map(({ when, next }) => [when, leads(next)]), leads(step.otherwise)]]];
  });
  return textOf(Object.fromEntries(way));
}

/** The words a step sends or says; null for one that reaches nobody. */
function saysOf(step: FlowStep): string | null {
  if (step.kind === "message") return step.template;
  return step.kind === "call" ? textOf([step.script, step.asks]) : null;
}

function lockedProblems(was: FlowDefinition, now: FlowDefinition, locks: StepLocks): string[] {
  return Object.entries(locks).flatMap(([id, lock]) => {
    const old = was.steps.find((step) => step.id === id);
    const kept = now.steps.find((step) => step.id === id);
    if (old === undefined) return [];
    if (kept === undefined) return [`${id} is locked and missing`];
    const same = lock === "all" ? textOf(old) === textOf(kept) : textOf(inPlace(old)) === textOf(inPlace(kept));
    const moved = wayTo(was, id) !== wayTo(now, id);
    return [...(same ? [] : [`${id} is locked and changed`]), ...(moved ? [`${id} is locked and moved`] : [])];
  });
}

/** More than any flow needs, so that no draft grows without end. */
const MOST_STEPS = 150;

/** What no page could draw nor pass walk, so a draft may not hold it even unfinished. */
function shapeProblems({ steps }: FlowDefinition): string[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  return [
    ...(steps.length > MOST_STEPS ? ["it has too many steps"] : []),
    ...(byId.size === steps.length ? [] : ["two steps have one ID"]),
    ...steps.filter(({ id }) => reachedFrom(byId, id).has(id)).map(({ id }) => `${id} leads back to itself`),
  ];
}

/** The messages an edit leaves no wait before: nothing would send them. */
const unsent = (was: FlowDefinition, now: FlowDefinition): FlowStep[] =>
  now.steps.filter(({ kind, id }) => kind === "message" && isTimed(was, id) && !isTimed(now, id));

/**
 * The messages that would go at once as a wait in days is over, which is as its day begins, at midnight. No wait has a
 * time of day of its own; one that had would let them.
 */
const inTheNight = (flow: FlowDefinition): string[] =>
  flow.steps.flatMap((step) => {
    if (step.kind !== "message" || step.goes !== "any_time") return [];
    const isInDays = waitsBefore(flow, step.id).some(({ until }) => "by" in until && "days" in until.by);
    return isInDays ? [step.id] : [];
  });

/** Those an edit leaves so; one the version in force already sent so stays. */
function newInTheNight(was: FlowDefinition, now: FlowDefinition): string[] {
  const before = new Set(inTheNight(was));
  return inTheNight(now).filter((id) => !before.has(id));
}

/** An edit with those sent from the reminder hour instead, the one other time they may go. */
export function fromTheHour(was: FlowDefinition, now: FlowDefinition): FlowDefinition {
  const late = new Set(newInTheNight(was, now));
  if (late.size === 0) return now;
  const steps = now.steps.map((step) =>
    step.kind === "message" && late.has(step.id) ? { ...step, goes: "from_reminder_hour" as const } : step,
  );
  return { ...now, steps };
}

/** The same of a flow ops made: what starts it, whom it is for and its words are theirs to change. */
export const madeEditProblems = (now: FlowDefinition): string[] => [
  ...shapeProblems(now),
  ...inTheNight(now).map((id) => `${id} goes at once after a wait in days`),
];

/** Why an edit of a version may not be kept; empty where it may. Locks that cannot be read, null, let nothing be. */
export function editProblems(was: FlowDefinition, now: FlowDefinition, locks: StepLocks | null): string[] {
  if (locks === null) return ["its locks cannot be read"];
  const asked = (["starts", "only_for", "leaves"] as const).filter((part) => textOf(was[part]) !== textOf(now[part]));
  const says = new Map(was.steps.map((step) => [step.id, saysOf(step)]));
  const spoken = now.steps.filter((step) => saysOf(step) !== null && says.get(step.id) !== saysOf(step));
  return [
    ...shapeProblems(now),
    ...asked.map((part) => `its ${part} may not be changed`),
    ...spoken.map(({ id }) => `${id} has words the flow did not have`),
    ...unsent(was, now).map(({ id }) => `${id} has no wait before it`),
    ...newInTheNight(was, now).map((id) => `${id} goes at once after a wait in days`),
    ...momentless(was, now).map((id) => `${id} counts from what not everyone there has`),
    ...lockedProblems(was, now, locks),
  ];
}
