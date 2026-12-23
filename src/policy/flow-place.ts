// Where a run stands in a version whose paths have fall-offs (docs/decisions/0440-flows-move-by-events.md), and how far it
// goes on from there as the facts stand. It moves by a fall-off of the path it is on, or else by its step: past a wait
// that has come, down the path a branch gives it, past a message that went or is too late. It stops at a wait to come, at
// a message to send or whose hour has not come, or at an end.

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
} from "./flow-walk.ts";
import { fallsOf, followsOf, reachedFrom, type Fall, type FlowDefinition, type FlowStep } from "./flows.ts";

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
function fallAt(flow: Placed, step: string, facts: RunNow["facts"], used: ReadonlySet<string>) {
  const on = pathsOf(flow).filter(({ own }) => own.has(step));
  const ofFlow = flow.falls.filter((fall) => !("next" in fall && on.some(({ own }) => own.has(fall.next))));
  return [...on.flatMap(({ falls }) => falls), ...ofFlow].find(
    (fall) => !used.has(fall.id) && hasCome(fall.happens, facts),
  );
}

/** Where someone goes back to: the check above the step they left, asked again, or that step where none is above it. */
function backTo(paths: readonly Path[], left: string | null, step: string): string {
  const were = left ?? step;
  return paths.find(({ own, check }) => check !== null && own.has(were))?.check ?? were;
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

/** The moment a wait in days comes before, by name; null for any other wait. */
const daysBefore = ({ until }: Wait): string | null =>
  "before" in until && typeof until.before === "string" && "days" in until.by && until.by.days !== 0
    ? until.before
    : null;

const isForMoment = ({ until }: Wait): boolean =>
  !("events" in until) && typeof ("before" in until ? until.before : until.after) === "string";

/** The moments a step comes a day or more ahead of: those of each such wait that leads to it past no other moment's. */
export function momentsAhead({ steps }: Placed, id: string): string[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  return steps.filter(isWait).flatMap((wait) => {
    const moment = daysBefore(wait);
    const reached = new Set([wait.next]);
    for (const each of reached) {
      const step = byId.get(each);
      if (step === undefined || (isWait(step) && isForMoment(step))) continue;
      for (const next of followsOf(step)) reached.add(next);
    }
    return moment !== null && reached.has(id) ? [moment] : [];
  });
}

type Act = "gone" | "open" | "stands" | "past";

/** Whether a step leads to another with nothing to wait for between them: no wait, and no call but one switched off. */
function leadsAtOnce({ steps }: Placed, from: string, to: string): boolean {
  const ids = new Set([from]);
  for (const id of ids) {
    if (id === to) return true;
    const step = steps.find((each) => each.id === id);
    if (step === undefined || isWait(step) || isEnd(step) || ("longest" in step && step.off !== true)) continue;
    for (const next of "longest" in step ? [step.if_none] : followsOf(step)) ids.add(next);
  }
  return false;
}

/**
 * The wait a step that does something is judged by, its `next` where the checks since begin: none at all from the last
 * call whose result led to it, or the first wait in the list that leads to it, however they came to it. With neither, it
 * goes at once; but a message no call is before goes from the write it tells of, and has none.
 */
function judgedBy(flow: Placed, step: Action, run: RunNow): Wait | undefined {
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
  const before = steps.find((each): each is Wait => isWait(each) && leadsAtOnce(flow, each.next, step.id));
  if (before !== undefined) return before;
  const byId = new Map(steps.map((each) => [each.id, each]));
  const isAfterCall = steps.some((each) => "longest" in each && reachedFrom(byId, each.id).has(step.id));
  if (step.kind === "message" && !isAfterCall) return undefined;
  const first = steps[0]?.id ?? step.id;
  return { ...atOnce("trigger", step.id), next: leadsAtOnce(flow, first, step.id) ? first : step.id };
}

/**
 * What a step that does something comes to, by the wait it is judged by. One about what was not there yet when that
 * wait's time came is not sent, and stands while it may still be about something else.
 */
function judge(flow: Placed, step: Action, run: RunNow, at: Clock): { readonly is: Act; readonly after: string } {
  const wait = judgedBy(flow, step, run);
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

/** The step after one done already; undefined for one not done. */
function pastDone(step: Action, run: RunNow): string | undefined {
  if (step.off === true) return step.if_none ?? step.next;
  const result = run.done.get(step.id)?.result;
  if (result === undefined) return undefined;
  return result === NOTHING_CAME ? (step.if_none ?? step.next) : step.next;
}

/**
 * Takes a run on from where it stands, one not looked at yet from the flow's first step. One that stood at a message has
 * the checks since the wait before it asked again: what they found may have changed while it waited for its hour.
 */
export function settle(flow: Placed, run: RunNow, place: Place, at: Clock): Reached {
  const paths = pathsOf(flow);
  const used = new Set<string>();
  const gone: string[] = [];
  const stoodAt = place.step === null ? undefined : (passedOver(flow, place.step) ?? place.step);
  let id = stoodAt ?? flow.steps[0]?.id ?? "";
  let { left } = place;
  let fell = false;
  let toAskAgain = place.step;
  const stop = (more: Partial<Reached> = {}): Reached => ({ step: id, left, gone, open: null, ended: null, ...more });
  for (;;) {
    const step = flow.steps.find((each) => each.id === id);
    if (step === undefined) return stop();
    if (isEnd(step)) return stop({ step: null, left: null, ended: fell ? "left" : step.outcome });
    const fall = fallAt(flow, id, run.facts, used);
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
    fell = false;
    if (isBranch(step)) {
      id = step.paths.find(({ when }) => when.some((each) => isMet(each, run, at.now)))?.next ?? step.otherwise;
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
      id = done;
      continue;
    }
    if (run.waiting.has(id)) return stop();
    if (id === toAskAgain) {
      toAskAgain = null;
      id = judgedBy(flow, action, run)?.next ?? id;
      continue;
    }
    const { is, after } = judge(flow, action, run, at);
    if (is === "stands") return stop();
    if (is === "open") return stop({ open: { step: action, after } });
    if (is === "gone") gone.push(id);
    id = action.next;
  }
}
