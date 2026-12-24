// What an edit of a flow may not do (docs/decisions/0437-locked-flows.md): what starts it and whom it is for stay as they
// are, a message is neither added nor given another text, none is left to go in the night or at a time its words deny,
// and a locked step keeps what its lock names.

import { isLinkedSetting, linkedIn, minutesAfter } from "./flow-lengths.ts";
import { momentless } from "./flow-moments.ts";
import { countsFromStep, isTimed, waitsBefore } from "./flow-place.ts";
import type { Wait } from "./flow-walk.ts";
import { fallsOf, reachedFrom, type FlowDefinition, type FlowStep, type StepLocks } from "./flows.ts";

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
    if (step.kind !== "branch") return [[step.id, inPlace(step)]];
    return [[step.id, [step.paths.map(({ when, next }) => [when, leads(next)]), leads(step.otherwise)]]];
  });
  const falls = fallsOf(flow).filter((fall) => "next" in fall && leads(fall.next));
  return textOf([Object.fromEntries(way), falls, asides.filter(({ next }) => leads(next)).map((aside) => aside.id)]);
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

/** The messages that would go at once as a wait in days with no time of day is over, which is as its day begins, at midnight. */
function inTheNight(flow: FlowDefinition): string[] {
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

/**
 * The messages whose words name a time, "tomorrow", "today", "soon" or "a few weeks on": at another they would be wrong,
 * or not sent, as the senders hold those of a day to it (../domain/messages/visit-messages.ts, ../domain/visits/follow-ups.ts).
 * Until ops can change words with a wait, the waits before one, the hour it goes from and how late it may go stay as
 * they are. This is the one place that says so.
 */
export const NAMES_A_TIME: ReadonlySet<string> = new Set([
  "visit_reminder_v1",
  "visit_reminder_questions_v1",
  "own_patch_reminder_v1",
  "consultation_soon_v1",
  "own_patch_care_v1",
  "second_check_in_v3",
]);

type Message = Extract<FlowStep, { kind: "message" }>;
const namingATime = ({ steps }: FlowDefinition): Message[] =>
  steps.filter((step): step is Message => step.kind === "message" && NAMES_A_TIME.has(step.template));

/**
 * The waits that say when a message goes: those it is judged by, and any other on the way that counts from something
 * else, as nothing says which of those ends last.
 */
function heldBy(flow: FlowDefinition, message: Message): Wait[] {
  const byId = new Map(flow.steps.map((step) => [step.id, step]));
  const before = waitsBefore(flow, message.id);
  const countsOf = ({ until }: Wait) => {
    if ("events" in until) return textOf(until.events);
    return textOf("before" in until ? until.before : until.after);
  };
  const from = new Set(before.map(countsOf));
  const others = flow.steps.filter(
    (step): step is Wait =>
      step.kind === "wait" && reachedFrom(byId, step.id).has(message.id) && !from.has(countsOf(step)),
  );
  return [...before, ...others];
}

/** When a message goes: its hour, how late it still may, and those waits. */
function goesBy(flow: FlowDefinition, message: Message): string {
  const times = heldBy(flow, message).map(({ until }) =>
    textOf("events" in until ? until : { ...until, if_past: undefined }),
  );
  return textOf([message.goes, message.late, [...new Set(times)].toSorted()]);
}

/** The messages that name a time and would go at another. */
function retimed(was: FlowDefinition, now: FlowDefinition): string[] {
  const old = new Map(namingATime(was).map((message) => [message.id, goesBy(was, message)]));
  return namingATime(now).flatMap((message) => {
    const before = old.get(message.id);
    return before === undefined || before === goesBy(now, message) ? [] : [message.id];
  });
}

/** Whether a wait is one a message that names a time goes by, for the page to say why it is fixed. */
export const isHeldToWords = (flow: FlowDefinition, wait: string): boolean =>
  namingATime(flow).some((message) => heldBy(flow, message).some(({ id }) => id === wait));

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

/** The same of a flow ops made: what starts it, whom it is for and its words are theirs to change. */
export function madeEditProblems(now: FlowDefinition): string[] {
  if (isTooLarge(now)) return ["it is too large"];
  const links = linkedIn(now).filter(({ setting }) => !isLinkedSetting(setting));
  return [
    ...shapeProblems(now),
    ...namedLong(now),
    ...links.map(({ setting }) => `it links to ${setting}, which no flow may`),
    ...(repeatsWhom(now) ? ["it is only for the same people twice, or for two links"] : []),
    ...inTheNight(now).map((id) => `${id} goes at once after a wait in days`),
    ...endless(null, now).map((id) => `${id} waits with no longest`),
  ];
}

/** Why an edit of a version may not be kept; empty where it may. Locks that cannot be read, null, let nothing be. */
export function editProblems(was: FlowDefinition, now: FlowDefinition, locks: StepLocks | null): string[] {
  if (locks === null) return ["its locks cannot be read"];
  if (isTooLarge(now)) return ["it is too large"];
  // A setting's figure is shown on the page and waited by, so an edit may link to none the flow did not.
  const linked = new Set(linkedIn(was).map(textOf));
  const links = linkedIn(now).filter((link) => !linked.has(textOf(link)));
  const asked = (["starts", "only_for", "leaves"] as const).filter((part) => textOf(was[part]) !== textOf(now[part]));
  const says = new Map(was.steps.map((step) => [step.id, saysOf(step)]));
  const spoken = now.steps.filter((step) => saysOf(step) !== null && says.get(step.id) !== saysOf(step));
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
    ...retimed(was, now).map((id) => `${id} names the time it goes, which may not change`),
    ...pastToNext(was, now).map((id) => `${id} says past what follows it anyway`),
    ...endless(was, now).map((id) => `${id} waits with no longest`),
    ...momentless(was, now).map((id) => `${id} counts from what not everyone there has`),
    ...lockedProblems(was, now, locks),
  ];
}
