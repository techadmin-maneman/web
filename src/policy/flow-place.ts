// Where a run stands in a version whose paths have fall-offs (docs/decisions/0440-flows-move-by-events.md), and how far it
// goes on from there as the facts stand. It moves by a fall-off of the path it is on, or else by its step: past a wait
// that has come, down the path a branch gives it, past a message that went or is too late. It stops at a wait to come, at
// a message to send or whose hour has not come, or at an end.

import { NOT_CALLED } from "./calls.ts";
import { cameAt, cameIfBefore, hadCome, openSpan } from "./flow-times.ts";
import { hasCome } from "./flow-changes.ts";
import {
  atOnce,
  isBranch,
  isEnd,
  isMet,
  isWait,
  momentOf,
  NOTHING_CAME,
  type Action,
  type Clock,
  type RunNow,
  type Wait,
  type Walkable,
} from "./flow-walk.ts";
import {
  conditionsOf,
  fallsOf,
  followsOf,
  reachedFrom,
  type Fall,
  type FlowDefinition,
  type FlowStep,
} from "./flows.ts";

/** A version that holds each run at a place. */
type Placed = Pick<FlowDefinition, "steps" | "asides"> & { readonly falls: readonly Fall[] };

export interface Place {
  /** The step they stand at; null before the first look. */
  readonly step: string | null;
  /** The step a fall-off took them from, for the way back to it. */
  readonly left: string | null;
}

interface Reached extends Place {
  /** The message or call to do now, and the wait it is judged by. */
  readonly open: { readonly step: Action; readonly after: string } | null;
  /** The steps whose message went outside this run. */
  readonly gone: readonly string[];
  /** The steps gone past undone, off or too late, that a later wait counts from: it counts from when they were. */
  readonly passed: readonly Action[];
  readonly ended: Extract<FlowStep, { kind: "end" }>["outcome"] | "left" | null;
}

/** A path with fall-offs: the steps that are its own, and the check it comes from; null for one only a fall-off leads to. */
interface Path {
  readonly own: ReadonlySet<string>;
  readonly falls: readonly Fall[];
  readonly check: string | null;
}

/** Whether a version holds each run at a place. */
export const holdsPlace = <Flow extends { readonly falls?: readonly Fall[] | undefined }>(
  flow: Flow,
): flow is Flow & Placed => flow.falls !== undefined;

const found = new WeakMap<Placed, readonly Path[]>();
/** Every path of a version, the smallest first, so that of those a step is on the innermost comes first. */
function pathsOf(flow: Placed): readonly Path[] {
  const paths = found.get(flow) ?? readPaths(flow);
  found.set(flow, paths);
  return paths;
}

function readPaths({ steps, asides = [] }: Placed): Path[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const from = (id: string): ReadonlySet<string> => new Set([id, ...reachedFrom(byId, id)]);
  const without = (own: ReadonlySet<string>, others: readonly ReadonlySet<string>[]) =>
    new Set([...own].filter((id) => !others.some((other) => other.has(id))));
  const branches = steps.filter(isBranch).flatMap((branch) => {
    const ways = [...branch.paths, { next: branch.otherwise, falls: branch.else_falls }];
    const reach = ways.map(({ next }) => from(next));
    return ways.map(({ falls = [] }, index) => {
      const others = reach.filter((_, other) => other !== index);
      return { own: without(from(ways[index]?.next ?? ""), others), falls, check: branch.id };
    });
  });
  const [first] = steps;
  const main = first === undefined ? new Set<string>() : from(first.id);
  const aside = asides.map(({ next, falls }) => ({ own: without(from(next), [main]), falls, check: null }));
  return [...branches, ...aside].toSorted((a, b) => a.own.size - b.own.size);
}

/** The first fall-off of where they stand that has come about and was not used in this look. */
function fallAt(flow: Placed, step: string, run: RunNow, used: ReadonlySet<string>) {
  const on = pathsOf(flow).filter(({ own }) => own.has(step));
  const ofFlow = flow.falls.filter((fall) => !("next" in fall && on.some(({ own }) => own.has(fall.next))));
  return [...on.flatMap(({ falls }) => falls), ...ofFlow].find(
    (fall) => !used.has(fall.id) && hasCome(fall.happens, run),
  );
}

/** Where someone goes back to: the check above the step they left, asked again, or that step where none is above it. */
function backTo(paths: readonly Path[], left: string | null, step: string): string {
  const were = left ?? step;
  return paths.find(({ own, check }) => check !== null && own.has(were))?.check ?? were;
}

/**
 * Whether something has come that takes someone at this step off a path aside, back to the step a fall-off took them from,
 * which only their place says. A path under a check needs none, as it asks that check again.
 */
export function isTakenBack(flow: Placed, step: string, run: RunNow): boolean {
  const fall = fallAt(flow, step, run, new Set());
  if (fall === undefined || !("back" in fall)) return false;
  return pathsOf(flow).some(({ falls, check }) => check === null && falls.includes(fall));
}

/** Whether something may take a run at this step back to a check, and so to a message before it. */
export const mayReturn = (flow: Placed, step: string): boolean =>
  pathsOf(flow)
    .filter(({ own }) => own.has(step))
    .flatMap(({ falls }) => falls)
    .some((fall) => "back" in fall || flow.steps.some((each) => each.id === fall.next && isBranch(each)));

/** When the message a wait counts from went in an earlier run; null for one before the wait in this run, not sent yet. */
function sentBefore({ steps }: Placed, wait: Wait, message: string, run: RunNow): Date | null {
  const isBefore = reachedFrom(new Map(steps.map((step) => [step.id, step])), message).has(wait.id);
  return isBefore ? null : run.sentAt(message);
}

/** The step after a wait that has come; null for one still to come, or whose moment is not known. */
function pastWait(flow: Placed, wait: Wait, run: RunNow, at: Clock): string | null {
  const { until } = wait;
  if ("events" in until) return null;
  const from = "before" in until ? until.before : until.after;
  const moment = momentOf(wait, run) ?? (typeof from === "string" ? null : sentBefore(flow, wait, from.step, run));
  if (moment === null) return null;
  if (until.if_past !== undefined && run.since !== null && hadCome(wait, moment, run.since, at.valueOf))
    return until.if_past;
  const before = cameIfBefore(wait, at.now, at.valueOf);
  return before !== null && moment.toISOString() < before ? wait.next : null;
}

/**
 * The wait to ask again for someone at a step only its `if_past` leads to: what the flow is about may turn out to have
 * been there before that wait's time after all, as a free visit given back was.
 */
function passedOver(flow: Placed, step: string): string | null {
  const [only, ...others] = flow.steps.filter((each) => followsOf(each).includes(step));
  if (only === undefined || others.length > 0 || !isWait(only) || only.next === step) return null;
  const isFallen = fallsOf({ ...flow, falls: [...flow.falls] }).some((fall) => "next" in fall && fall.next === step);
  return isFallen || "events" in only.until ? null : only.id;
}

type Act = "gone" | "open" | "stands" | "past";

/** Whether a step leads to another with nothing to wait for between them: no wait, and no call but one switched off. */
function leadsAtOnce({ steps }: Pick<Walkable, "steps">, from: string, to: string): boolean {
  const ids = new Set([from]);
  for (const id of ids) {
    if (id === to) return true;
    const step = steps.find((each) => each.id === id);
    if (step === undefined || isWait(step) || isEnd(step) || ("longest" in step && step.off !== true)) continue;
    if (isBranch(step)) for (const next of [...step.paths.map((path) => path.next), step.otherwise]) ids.add(next);
    else ids.add("longest" in step ? (step.if_none ?? step.next) : step.next);
  }
  return false;
}

/**
 * The waits that lead at once to a step that does something, in the list's order: of those that come at one time the
 * first alone, and none that counts from the step itself, which waits for it to go again.
 */
export function waitsBefore(flow: Pick<Walkable, "steps">, id: string): Wait[] {
  const leading = flow.steps.filter(
    (step): step is Wait => isWait(step) && countsFromStep(step) !== id && leadsAtOnce(flow, step.next, id),
  );
  const timeOf = ({ until }: Wait) => JSON.stringify("events" in until ? until : { ...until, if_past: undefined });
  return leading.filter((wait, at) => leading.findIndex((each) => timeOf(each) === timeOf(wait)) === at);
}

function isAfterCall({ steps }: Pick<FlowDefinition, "steps">, id: string): boolean {
  const byId = new Map(steps.map((step) => [step.id, step]));
  return steps.some((each) => "longest" in each && reachedFrom(byId, each.id).has(id));
}

/** Whether the engine sends a message, after a wait or a call; one after neither goes from the write it tells of alone. */
export const isTimed = (flow: Pick<FlowDefinition, "steps">, id: string): boolean =>
  waitsBefore(flow, id).length > 0 || isAfterCall(flow, id);

/** The step a wait counts from; null for one that counts from a time, or waits for an event. */
export function countsFromStep({ until }: Wait): string | null {
  if ("events" in until) return null;
  const from = "before" in until ? until.before : until.after;
  return typeof from === "string" ? null : from.step;
}

/**
 * Of the waits before a step, the one a run is judged by: where they come at different times the last to have come, as
 * which one the run passed is not kept.
 */
function lastCome(waits: readonly Wait[], run: RunNow, at: Clock): Wait | undefined {
  const came = waits.flatMap((wait) => {
    const moment = momentOf(wait, run);
    const time = moment === null ? null : cameAt(wait, moment, at.valueOf);
    return time === null ? [] : [{ wait, time }];
  });
  const [last] = came.filter(({ time }) => time <= at.now).toSorted((a, b) => b.time.getTime() - a.time.getTime());
  return last?.wait ?? came[0]?.wait ?? waits[0];
}

/**
 * The wait a step that does something is judged by, its `next` where the checks since begin: none at all from the last
 * call whose result led to it, or the wait before it, however they came to it (`lastCome`). With neither, it goes at
 * once; but a message no call is before goes from the write it tells of, and has none.
 */
function judgedBy(flow: Placed, step: Action, run: RunNow, at: Clock): Wait | undefined {
  const { steps } = flow;
  const [last] = steps
    .flatMap((each) => {
      const settled = run.done.get(each.id);
      const next = "longest" in each ? pastDone(each, run) : undefined;
      if (settled === undefined || next === undefined || !leadsAtOnce(flow, next, step.id)) return [];
      return [{ wait: { ...atOnce({ step: each.id }, step.id), next }, at: settled.at.getTime() }];
    })
    .toSorted((a, b) => b.at - a.at);
  if (last !== undefined) return last.wait;
  const before = lastCome(waitsBefore(flow, step.id), run, at);
  if (before !== undefined) return before;
  if (step.kind === "message" && !isAfterCall(flow, step.id)) return undefined;
  const first = steps[0]?.id ?? step.id;
  return { ...atOnce("trigger", step.id), next: leadsAtOnce(flow, first, step.id) ? first : step.id };
}

/**
 * What a step that does something comes to, by the wait it is judged by. One about what was not there yet when that
 * wait's time came is not sent, and stands while it may still be about something else.
 */
function judge(flow: Placed, step: Action, run: RunNow, at: Clock): { readonly is: Act; readonly after: string } {
  const wait = judgedBy(flow, step, run, at);
  if (wait === undefined) return { is: "past", after: step.id };
  const moment = momentOf(wait, run);
  if (moment === null) return { is: "stands", after: wait.id };
  const came = cameAt(wait, moment, at.valueOf);
  if (came !== null && run.gone(step.id, came)) return { is: "gone", after: wait.id };
  const following = flow.steps.find(({ id }) => id === step.next);
  const next = following !== undefined && isWait(following) ? following : undefined;
  const span = openSpan({ wait, late: step.late ?? "any", next }, at.now, at.valueOf);
  if (span === null) return { is: "stands", after: wait.id };
  const instant = moment.toISOString();
  if (span.from !== null && instant < span.from) return { is: "past", after: wait.id };
  const isTooNew = "if_past" in wait.until && run.since !== null && hadCome(wait, moment, run.since, at.valueOf);
  return { is: instant < span.to && !isTooNew ? "open" : "stands", after: wait.id };
}

/** The step after the last done of those that led at once to this one, with nothing waited for since; undefined for none. */
function sinceLastDone(flow: Placed, step: Action, run: RunNow): string | undefined {
  const done = flow.steps.flatMap((each) => {
    const settled = run.done.get(each.id);
    if (settled === undefined || isBranch(each) || isWait(each) || isEnd(each)) return [];
    const next = pastDone(each, run);
    if (next === undefined || !leadsAtOnce(flow, next, step.id)) return [];
    return [{ id: each.id, next, at: settled.at.getTime() }];
  });
  const [last] = done
    .filter(({ next }) => !done.some((other) => leadsAtOnce(flow, next, other.id)))
    .toSorted((a, b) => b.at - a.at);
  return last?.next;
}

/**
 * Where the checks before a step it has stood at are asked again from: after the last step done since, as a check above a
 * message that went would find that message, or else since the wait; the step itself where its waits lead to different
 * ones, as it is not known which.
 */
function askedFrom(flow: Placed, step: Action, run: RunNow, at: Clock): string {
  const since = sinceLastDone(flow, step, run);
  if (since !== undefined) return since;
  const nexts = new Set(waitsBefore(flow, step.id).map(({ next }) => next));
  const wait = judgedBy(flow, step, run, at);
  return wait === undefined || (nexts.size > 1 && nexts.has(wait.next)) ? step.id : wait.next;
}

/** The step after one done already; undefined for one not done. */
function pastDone(step: Action, run: RunNow): string | undefined {
  const result = run.done.get(step.id)?.result;
  if (result === NOT_CALLED) return step.next;
  if (step.off === true) return step.if_none ?? step.next;
  if (result === undefined) return undefined;
  return result === NOTHING_CAME ? (step.if_none ?? step.next) : step.next;
}

/** Whether a wait after a step not done counts from it. One no wait is before goes from its own write, and may still. */
function isCountedFrom(flow: Placed, step: Action, run: RunNow, at: Clock): boolean {
  if (run.done.has(step.id) || judgedBy(flow, step, run, at) === undefined) return false;
  const after = reachedFrom(new Map(flow.steps.map((each) => [each.id, each])), step.id);
  return flow.steps.some((each) => isWait(each) && countsFromStep(each) === step.id && after.has(each.id));
}

type Branch = Extract<FlowStep, { kind: "branch" }>;

/** The step a check sends them to, as things stand. */
const wayOf = (branch: Branch, run: RunNow, at: Clock): string =>
  branch.paths.find(({ when }) => when.some((each) => isMet(each, run, at.now)))?.next ?? branch.otherwise;

/** Whether one of these checks is met on their own way from `start`, and leads on to this step from there. */
function isPastOneOf(
  checks: readonly Branch[],
  { start, id }: { readonly start: string; readonly id: string },
  { flow, run, at }: { readonly flow: Placed; readonly run: RunNow; readonly at: Clock },
): boolean {
  const every = new Map(flow.steps.map((step) => [step.id, step]));
  const theirs = new Map(
    flow.steps.map((step) => [
      step.id,
      isBranch(step) ? { ...step, paths: [], otherwise: wayOf(step, run, at) } : step,
    ]),
  );
  const met = new Set([start, ...reachedFrom(theirs, start)]);
  return checks.some((check) => {
    const way = wayOf(check, run, at);
    return met.has(check.id) && (way === id || reachedFrom(every, way).has(id));
  });
}

type Call = Extract<FlowStep, { kind: "call" }>;

interface Look {
  readonly flow: Placed;
  readonly run: RunNow;
  readonly at: Clock;
}

const uncalledOf = (flow: Placed, run: RunNow): Call[] =>
  flow.steps.filter((step): step is Call => step.kind === "call" && run.done.get(step.id)?.result === NOT_CALLED);

/**
 * How this step stands to a call that was not made, for one who came by it: from there on nothing is done until a check
 * asks whether they were called, as what follows a call may say that we rang. Null for a step that is not after it.
 */
function afterUncalled(call: Call, id: string, { flow, run, at }: Look): "ends" | "goes_on" | null {
  const asks = (step: FlowStep): step is Branch =>
    isBranch(step) &&
    conditionsOf(step).some((each) => "result" in each && each.step === call.id && each.result === NOT_CALLED);
  const passable = flow.steps.filter((step) => !asks(step) && !run.done.has(step.id));
  const byId = new Map(passable.map((step) => [step.id, step]));
  const here = byId.get(id);
  if (here === undefined || !(id === call.next || reachedFrom(byId, call.next).has(id))) return null;
  if (isPastOneOf(flow.steps.filter(asks), { start: call.next, id }, { flow, run, at })) return "goes_on";
  if ((here.kind === "message" || here.kind === "call") && here.off !== true) return "ends";
  const ahead = reachedFrom(byId, id);
  return flow.steps.some((step) => ahead.has(step.id) && asks(step)) ? "goes_on" : "ends";
}

/** Whether a check asks what a call came to, or what it found out. */
const readsCall = (check: Branch, { id }: Call): boolean =>
  conditionsOf(check).some((each) => "step" in each && each.step === id);

/**
 * The calls not made that someone at this step may have come by. Nobody who did stands where their run would have ended,
 * so one who does was taken off the call by a fall-off, and has what follows it like anyone.
 */
const cameBy = (id: string, look: Look): Set<Call> =>
  new Set(uncalledOf(look.flow, look.run).filter((call) => afterUncalled(call, id, look) === "goes_on"));

/** What a run did, but for the calls not made that it did not come by. */
function doneBy(flow: Placed, run: RunNow, came: ReadonlySet<Call>): RunNow {
  const others = new Set(uncalledOf(flow, run).flatMap((call) => (came.has(call) ? [] : call.id)));
  return others.size === 0 ? run : { ...run, done: new Map([...run.done].filter(([id]) => !others.has(id))) };
}

/**
 * Takes a run on from where it stands, one not looked at yet from the flow's first step. One that stood at a message has
 * the checks since the step or the wait before it asked again: what they found may have changed while it waited for its
 * hour.
 */
export function settle(flow: Placed, run: RunNow, place: Place, at: Clock): Reached {
  const paths = pathsOf(flow);
  const used = new Set<string>();
  const gone: string[] = [];
  const passed: Action[] = [];
  const stoodAt = place.step === null ? undefined : (passedOver(flow, place.step) ?? place.step);
  let id = stoodAt ?? flow.steps[0]?.id ?? "";
  let { left } = place;
  let fell = false;
  let toAskAgain = place.step;
  const look = { flow, run, at };
  let came = cameBy(id, look);
  const stop = (more: Partial<Reached> = {}): Reached => ({
    step: id,
    left,
    gone,
    passed,
    open: null,
    ended: null,
    ...more,
  });
  for (;;) {
    const step = flow.steps.find((each) => each.id === id);
    if (step === undefined) return stop();
    if (isEnd(step)) return stop({ step: null, left: null, ended: fell ? "left" : step.outcome });
    const fall = fallAt(flow, id, run, used);
    if (fall !== undefined) {
      used.add(fall.id);
      fell = true;
      if ("back" in fall) {
        id = backTo(paths, left, id);
        left = null;
        continue;
      }
      const leadsBack = paths.some(({ own, falls }) => own.has(fall.next) && falls.some((each) => "back" in each));
      if (leadsBack) left = id;
      id = fall.next;
      continue;
    }
    if (fell) came = cameBy(id, look);
    fell = false;
    // One who comes to what a call found out has come by it, whichever way.
    for (const call of uncalledOf(flow, run))
      if (step === call || (isBranch(step) && readsCall(step, call))) came.add(call);
    if ([...came].some((call) => afterUncalled(call, id, look) === "ends"))
      return stop({ step: null, left: null, ended: "left" });
    if (isBranch(step)) {
      id = wayOf(step, run, at);
      continue;
    }
    if (isWait(step)) {
      const next = pastWait(flow, step, run, at);
      if (next === null) return stop();
      id = next;
      continue;
    }
    const action: Action = step;
    const done = pastDone(action, run);
    if (done !== undefined) {
      if (isCountedFrom(flow, action, run, at)) passed.push(action);
      id = done;
      continue;
    }
    if (run.waiting.has(id)) return stop();
    if (id === toAskAgain) {
      toAskAgain = null;
      id = askedFrom(flow, action, doneBy(flow, run, came), at);
      continue;
    }
    const { is, after } = judge(flow, action, run, at);
    if (is === "stands") return stop();
    if (is === "open") return stop({ open: { step: action, after } });
    if (is === "gone") gone.push(id);
    else if (isCountedFrom(flow, action, run, at)) passed.push(action);
    id = action.next;
  }
}
