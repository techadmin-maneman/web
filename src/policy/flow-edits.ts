// What an edit of a flow may not do (docs/decisions/0437-locked-flows.md): what starts it and whom it is for stay as they
// are, a message added is one ops wrote and none is given another text, a call says only words approved for it, none is
// left to go in the night, and a locked step keeps what its lock names. A time its words deny is told before it is
// published (./flow-timing.ts).

import { beyondCode, codeWaitsLost } from "./flow-after-messages.ts";
import { isLinkedSetting, linkedIn, minutesAfter } from "./flow-lengths.ts";
import { momentless } from "./flow-moments.ts";
import { countsFromStep, isTimed, waitsBefore } from "./flow-place.ts";
import type { Wait } from "./flow-walk.ts";
import { fallsOf, reachedFrom, type FlowDefinition, type FlowStep, type StepLocks } from "./flows.ts";
import { isOwnMessage } from "./own-messages.ts";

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

/** What a call says, its kind and what it finds out, which only its words change, and how it is tried, approved with them. */
const SAID_BY_CALL: ReadonlySet<string> = new Set(["script", "asks", "call_kind"]);
const WORDS_OF_CALL: ReadonlySet<string> = new Set([...SAID_BY_CALL, "tries", "hours_apart", "longest"]);

const without = (step: FlowStep, open: ReadonlySet<string>, ofCall: ReadonlySet<string>): object =>
  Object.fromEntries(
    Object.entries(step).filter(([key]) => !open.has(key) && !(step.kind === "call" && ofCall.has(key))),
  );
const inPlace = (step: FlowStep): object => without(step, OPEN_IN_PLACE, WORDS_OF_CALL);
/** What decides when the step after it is come to: a call's tries do, and its script does not. */
const onTheWay = (step: FlowStep): object => without(step, OPEN_IN_PLACE, SAID_BY_CALL);

/**
 * All that decides whether and when a step is come to: each step before it, a branch by what it asks and which way leads
 * there, and each fall-off that does.
 */
function wayTo(flow: FlowDefinition, id: string): string {
  const { steps, asides = [] } = flow;
  const byId = new Map(steps.map((step) => [step.id, step]));
  const leads = (from: string): boolean => from === id || reachedFrom(byId, from).has(id);
  const way = steps.flatMap((step): [string, unknown][] => {
    if (step.id === id || !leads(step.id)) return [];
    if (step.kind !== "branch") return [[step.id, onTheWay(step)]];
    return [[step.id, [step.paths.map(({ when, next }) => [when, leads(next)]), leads(step.otherwise)]]];
  });
  const falls = fallsOf(flow).filter((fall) => "next" in fall && leads(fall.next));
  return textOf([Object.fromEntries(way), falls, asides.filter(({ next }) => leads(next)).map((aside) => aside.id)]);
}

type Says = Pick<Extract<FlowStep, { kind: "call" }>, "script" | "asks">;
/** What a call says, and asks where it has no kind to say that. */
const callSays = ({ script, asks }: Says, { call_kind: kind }: { readonly call_kind?: string | undefined }): string =>
  textOf(kind === undefined ? [script, asks] : [script]);

/** The words a step sends or says; null for one that reaches nobody. */
function saysOf(step: FlowStep): string | null {
  if (step.kind === "message") return step.template;
  return step.kind === "call" ? callSays(step, step) : null;
}

/** What each call may newly say and ask, by its step: the words approved for it. */
export type CallsMaySay = ReadonlyMap<string, readonly Says[]>;
const NONE_NEW: CallsMaySay = new Map();

/**
 * Whether a step new to a flow may stand in its draft while its words wait: a message ops wrote, or a call that says
 * nothing yet. Neither is published before its words are approved (./flow-words.ts).
 */
const mayWait = (step: FlowStep): boolean =>
  step.kind === "message"
    ? isOwnMessage(step.template)
    : step.kind === "call" &&
      step.script.en === "" &&
      step.script.hi === "" &&
      (step.call_kind !== undefined || step.asks.length === 0);

/** Whether a step says what the flow did not, and what no one has approved for it. */
function isUnheard(step: FlowStep, was: FlowStep | undefined, calls: CallsMaySay): boolean {
  if (step.kind === "message") return step.template !== (was && saysOf(was)) && !(was === undefined && mayWait(step));
  if (step.kind !== "call" || (was === undefined && mayWait(step))) return false;
  const heard = [...(was?.kind === "call" ? [was] : []), ...(calls.get(step.id) ?? [])];
  return !heard.some((said) => callSays(said, step) === callSays(step, step));
}

/** All a step is of its own: what a call of a kind finds out is its kind's, which is no change to the step. */
const ofItsOwn = (step: FlowStep): FlowStep =>
  step.kind === "call" && step.call_kind !== undefined ? { ...step, asks: [] } : step;

function lockedProblems(was: FlowDefinition, now: FlowDefinition, locks: StepLocks): string[] {
  return Object.entries(locks).flatMap(([id, lock]) => {
    const old = was.steps.find((step) => step.id === id);
    const kept = now.steps.find((step) => step.id === id);
    if (old === undefined) return [];
    if (kept === undefined) return [`${id} is locked and missing`];
    const its = lock === "all" ? ofItsOwn : inPlace;
    const same = textOf(its(old)) === textOf(its(kept));
    const moved = wayTo(was, id) !== wayTo(now, id);
    return [...(same ? [] : [`${id} is locked and changed`]), ...(moved ? [`${id} is locked and moved`] : [])];
  });
}

/** More than any flow needs, so that no draft grows without end: of steps, of ways through it, and of its whole text. */
const MOST_STEPS = 150;
const MOST_WAYS = 200;
const MOST_TEXT = 60_000;

/** Whether a flow is larger than any needs to be. Every check walks it, some of them once for each of its parts. */
function isTooLarge(flow: FlowDefinition): boolean {
  const paths = flow.steps.reduce((sum, step) => sum + (step.kind === "branch" ? step.paths.length : 0), 0);
  const ways = paths + fallsOf(flow).length + (flow.asides ?? []).length;
  return flow.steps.length > MOST_STEPS || ways > MOST_WAYS || JSON.stringify(flow).length > MOST_TEXT;
}

/** What no page could draw nor pass walk, so a draft may not hold it even unfinished. */
function shapeProblems({ steps, asides = [] }: FlowDefinition): string[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  return [
    ...(byId.size === steps.length ? [] : ["two steps have one ID"]),
    ...(new Set(asides.map(({ id }) => id)).size === asides.length ? [] : ["two paths aside have one ID"]),
    // The page names everyone else's path so.
    ...(asides.some(({ id }) => id === "else") ? ["a path aside may not be else"] : []),
    ...steps.filter(({ id }) => reachedFrom(byId, id).has(id)).map(({ id }) => `${id} leads back to itself`),
  ];
}

/** The messages an edit leaves no wait before: nothing would send them. */
const unsent = (was: FlowDefinition, now: FlowDefinition): FlowStep[] =>
  now.steps.filter(({ kind, id }) => kind === "message" && isTimed(was, id) && !isTimed(now, id));

/** Whether a wait surely ends later than one in days before it: it counts from a step after that one, or longer from one time. */
function endsAfter({ steps }: FlowDefinition, wait: Wait, inDays: Wait): boolean {
  const from = countsFromStep(wait);
  if (from !== null) return reachedFrom(new Map(steps.map((step) => [step.id, step])), inDays.id).has(from);
  const after = minutesAfter(wait, inDays, () => null);
  return after !== null && after >= 0;
}

/**
 * The waits in days whose end, midnight, may be when a wait ends: its own where it has no time of day, or that of one
 * before it, as a wait whose time has come already is gone straight past. `known` holds each wait's once found, as many ways may lead to one.
 */
function midnightsOf(flow: FlowDefinition, wait: Wait, known: Map<string, readonly Wait[]>): readonly Wait[] {
  const found = known.get(wait.id);
  if (found !== undefined) return found;
  // One that leads back to itself adds nothing, and is refused for that.
  known.set(wait.id, []);
  if ("events" in wait.until) return [];
  const before =
    "days" in wait.until.by && wait.until.at === undefined
      ? [wait]
      : [...new Set(waitsBefore(flow, wait.id).flatMap((each) => midnightsOf(flow, each, known)))];
  const its = before.filter((inDays) => inDays === wait || !endsAfter(flow, wait, inDays));
  known.set(wait.id, its);
  return its;
}

/**
 * A flow with each call as a check of what it came to: one that can ring nobody ends as it is come to, so what follows
 * goes then, whatever the hour.
 */
const withCallsOver = (flow: FlowDefinition): FlowDefinition => ({
  ...flow,
  steps: flow.steps.map((step) => {
    if (step.kind !== "call" || step.off === true) return step;
    return { id: step.id, kind: "branch", paths: [{ when: [], next: step.next }], otherwise: step.if_none };
  }),
});

/**
 * The messages that would go at once as a wait in days with no time of day is over, which is as its day begins, at
 * midnight, straight after it or a call that follows it.
 */
function inTheNight(given: FlowDefinition): string[] {
  const flow = withCallsOver(given);
  const known = new Map<string, readonly Wait[]>();
  return flow.steps.flatMap((step) => {
    if (step.kind !== "message" || step.goes !== "any_time") return [];
    return waitsBefore(flow, step.id).some((wait) => midnightsOf(flow, wait, known).length > 0) ? [step.id] : [];
  });
}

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

const untilsOf = ({ steps }: FlowDefinition): Wait["until"][] =>
  steps.flatMap((step) => (step.kind === "wait" ? [step.until] : []));

/** The waits with no longest that the version in force, where there is one, does not have: whoever came to one could stay in it for good. */
function endless(was: FlowDefinition | null, now: FlowDefinition): string[] {
  const had = new Set(was === null ? [] : untilsOf(was).map(textOf));
  const isEndless = ({ until }: Wait) => "events" in until && until.longest === null && !had.has(textOf(until));
  return now.steps.flatMap((step) => (step.kind === "wait" && isEndless(step) ? [step.id] : []));
}

/**
 * The waits said to send who came too late for them where all go on to: that holds the messages there back from them,
 * which no change says. The page says it only where a wait or an end is next, which holds nothing back.
 */
function pastToNext(was: FlowDefinition, now: FlowDefinition): string[] {
  const saysNext = (step: FlowStep): boolean =>
    step.kind === "wait" && "if_past" in step.until && step.until.if_past === step.next;
  const had = new Set(was.steps.filter(saysNext).map(({ id }) => id));
  const held = new Set(now.steps.filter(({ kind }) => kind !== "wait" && kind !== "end").map(({ id }) => id));
  return now.steps.flatMap((step) =>
    saysNext(step) && !had.has(step.id) && "next" in step && held.has(step.next) ? [step.id] : [],
  );
}

/** The longest name of a path aside, as its box on the page holds it to too. */
export const LONGEST_NAME = 60;
const namedLong = ({ asides = [] }: FlowDefinition): string[] =>
  asides.filter(({ name }) => name.length > LONGEST_NAME).map(({ id }) => `${id} has too long a name`);

/** Whether whom a flow is for says one thing twice, or two links: nobody came by both, and each is a value its read binds. */
function repeatsWhom({ only_for: only }: FlowDefinition): boolean {
  const kinds = only.map((each) => (typeof each === "string" ? each : "a link"));
  return new Set(kinds).size < kinds.length;
}

/**
 * The same of a flow ops made: what starts it, whom it is for and its messages are theirs to change. A call says what the
 * version in force has it say, null before the first, or words approved for it.
 */
export function madeEditProblems(
  now: FlowDefinition,
  was: FlowDefinition | null = null,
  calls: CallsMaySay = NONE_NEW,
): string[] {
  if (isTooLarge(now)) return ["it is too large"];
  const links = linkedIn(now).filter(({ setting }) => !isLinkedSetting(setting));
  const before = new Map(was?.steps.map((step) => [step.id, step]));
  const spoken = now.steps.filter((step) => step.kind === "call" && isUnheard(step, before.get(step.id), calls));
  return [
    ...shapeProblems(now),
    ...namedLong(now),
    ...links.map(({ setting }) => `it links to ${setting}, which no flow may`),
    ...spoken.map(({ id }) => `${id} has words no one approved`),
    ...(repeatsWhom(now) ? ["it is only for the same people twice, or for two links"] : []),
    ...inTheNight(now).map((id) => `${id} goes at once after a wait in days`),
    ...endless(null, now).map((id) => `${id} waits with no longest`),
  ];
}

/** Why an edit of a version may not be kept; empty where it may. Locks that cannot be read, null, let nothing be. */
export function editProblems(
  was: FlowDefinition,
  now: FlowDefinition,
  locks: StepLocks | null,
  calls: CallsMaySay = NONE_NEW,
): string[] {
  if (locks === null) return ["its locks cannot be read"];
  if (isTooLarge(now)) return ["it is too large"];
  // A setting's figure is shown on the page and waited by, so an edit may link to none the flow did not.
  const linked = new Set(linkedIn(was).map(textOf));
  const links = linkedIn(now).filter((link) => !linked.has(textOf(link)));
  const asked = (["starts", "only_for", "leaves"] as const).filter((part) => textOf(was[part]) !== textOf(now[part]));
  const before = new Map(was.steps.map((step) => [step.id, step]));
  const spoken = now.steps.filter((step) => isUnheard(step, before.get(step.id), calls));
  return [
    ...shapeProblems(now),
    ...namedLong(now),
    ...asked.map((part) => `its ${part} may not be changed`),
    // Whether it has the list says how the flow is run.
    ...((was.falls === undefined) === (now.falls === undefined) ? [] : ["its falls may not be brought or dropped"]),
    ...links.map(({ setting }) => `it links to ${setting}, which the flow did not`),
    ...spoken.map(({ id }) => `${id} has words the flow did not have`),
    ...unsent(was, now).map(({ id }) => `${id} has no wait before it`),
    ...newInTheNight(was, now).map((id) => `${id} goes at once after a wait in days`),
    ...pastToNext(was, now).map((id) => `${id} says past what follows it anyway`),
    ...endless(was, now).map((id) => `${id} waits with no longest`),
    ...momentless(was, now).map((id) => `${id} counts from what not everyone there has`),
    ...beyondCode(was, now).map((id) => `${id} comes after what only the code goes past`),
    ...codeWaitsLost(was, now).map((id) => `${id} is what the code waits for, and missing`),
    ...lockedProblems(was, now, locks),
  ];
}
