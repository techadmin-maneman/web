// What of a flow is open for one run now (docs/decisions/0439-the-flow-engine.md). It is walked from its start at each
// pass, as the facts stand. Each step that does something is judged by the wait before it alone, so one held back, or a
// wait that has not come, hides no later one. The way stops only at what cannot be known yet: an answer not in, or a
// moment not known.

import { indiaDate } from "../lib/india-time.ts";
import { cameAt, cameIfBefore, hadCome, openSpan, type Late, type Length, type ValueOf } from "./flow-times.ts";
import type { Answers } from "./calls.ts";
import { hasReplied } from "./flow-changes.ts";
import type { FLOW_EVENTS, FLOW_FACTS, FlowStep } from "./flows.ts";
import type { OwnMessageKind } from "./own-messages.ts";
import type { TimedTemplate } from "./timed-messages.ts";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;
export type Wait = Of<"wait">;
type Branch = Of<"branch">;
type End = Of<"end">;
type Condition = Branch["paths"][number]["when"][number];
export type FlowFact = (typeof FLOW_FACTS)[number];

/** What a step's message is, where ops wrote it. */
export interface OwnStep {
  readonly kind: OwnMessageKind;
  /** The timed message it was copied from, whose kind it goes as; null for one of ops' own. */
  readonly copiedFrom: TimedTemplate | null;
  /** Whether WhatsApp has passed its words in both languages. */
  readonly hasWords: boolean;
}

/** A step that does something: a message, a call, or any other kind. One with `longest` waits for what comes of it. */
export interface Action {
  readonly id: string;
  readonly kind: string;
  /** A message's text, and the hours it goes in. */
  readonly template?: string | undefined;
  /** Put on the step as its flow is loaded (src/domain/flows/timed.ts). */
  readonly own?: OwnStep | undefined;
  readonly goes?: string | undefined;
  readonly late?: Late | undefined;
  readonly unless?: readonly Condition[] | undefined;
  readonly off?: true | undefined;
  /** A call's: the hours of the day it may be placed between. */
  readonly hours?: { readonly from: number; readonly to: number } | undefined;
  readonly longest?: Length | undefined;
  readonly if_none?: string | undefined;
  readonly next: string;
}
type Step = Wait | Branch | End | Action;

/** As much of a flow as a walk reads. */
export interface Walkable {
  /**
   * Whether what a run comes to is ops' own, as in a flow they made or after a message that goes at once: no write tells
   * of what it says, so a message no wait is before is due once a run comes to it.
   */
  readonly made?: true | undefined;
  readonly leaves: readonly FlowFact[];
  readonly steps: readonly Step[];
}

/** What a step that waited came to when nothing had come by its longest. */
export const NOTHING_CAME = "nothing_came";

/** What is kept of a wait as someone first comes to it by a way round the message or call it counts from. */
export const CAME_TO = "came_to";

/** Asked by the message itself, last, so a branch on one is walked as though they had agreed. */
const CONSENTS: ReadonlySet<FlowFact> = new Set<FlowFact>(["agreed_to_launches", "agreed_to_visits"]);

export interface RunNow {
  readonly event: (typeof FLOW_EVENTS)[number];
  /** The instants its waits count from, by name. */
  readonly moments: Readonly<Partial<Record<string, Date>>>;
  /** When what it is about was there, for a wait whose time had come before. */
  readonly since: Date | null;
  readonly facts: ReadonlySet<FlowFact>;
  readonly done: ReadonlyMap<string, { readonly result: string; readonly at: Date }>;
  /** The steps begun whose result is not in. */
  readonly waiting: ReadonlySet<string>;
  /** What the calls found out, by step. */
  readonly answers: ReadonlyMap<string, Answers>;
  /** When the message of a step last went about the same subject, in any run or before runs were kept. */
  readonly sentAt: (step: string) => Date | null;
  /** Whether what a step sends went outside this run, for a step whose time came at `came`. */
  readonly gone: (step: string, came: Date) => boolean;
  /** When they last wrote to us, whichever number they had; none for never. */
  readonly wroteAt?: Date | null;
  /** When they were entered in the flow. */
  readonly enteredAt?: Date | null;
  /** When they came to the message asked about again; none where a pass looks at them. */
  readonly reachedAt?: Date;
}

/** The time, and the settings as they stand. */
export interface Clock {
  readonly now: Date;
  readonly valueOf: ValueOf;
  /** India's day that what a step sends may first go on, once due; without it, the day it falls due. */
  readonly firstDay?: (step: Action, came: Date) => string;
}

/** What may be done now, with the wait it follows, or the step whose result let it go on, and when that came. */
export interface Open {
  readonly step: Action;
  readonly after: string;
  readonly came: Date | null;
}

interface Walked {
  readonly open: readonly Open[];
  /** The steps whose message went outside this run. */
  readonly gone: readonly string[];
  /** The first wait whose step is not settled, or else the first still to come; null where none is left. */
  readonly standsAt: string | null;
  /** The end reached, with every wait on the way come and every step settled, one at least; or left before it. */
  readonly ended: End["outcome"] | "left" | null;
}

export const isWait = (step: Step): step is Wait => step.kind === "wait";
export const isBranch = (step: Step): step is Branch => step.kind === "branch";
export const isEnd = (step: Step): step is End => step.kind === "end";

/** Whether a condition is met, `asGiven` the consents taken as given. */
export function isMet(
  condition: Condition,
  run: RunNow,
  now: Date,
  asGiven: ReadonlySet<FlowFact> = new Set(),
): boolean {
  if ("fact" in condition) return asGiven.has(condition.fact) || run.facts.has(condition.fact);
  if ("not" in condition) return !asGiven.has(condition.not) && !run.facts.has(condition.not);
  if ("event" in condition) return condition.event === run.event;
  if ("sent" in condition) {
    return condition.sent.some((step) => {
      const at = run.sentAt(step);
      return at !== null && isWithin(condition.within, at, now);
    });
  }
  // Kept as sent, since one replied to went too.
  if ("result" in condition && condition.result === "replied") return hasReplied(run, condition.step);
  if ("result" in condition) return run.done.get(condition.step)?.result === condition.result;
  if ("answer" in condition) {
    const answer = run.answers.get(condition.step)?.[condition.answer];
    return answer !== undefined && ("known" in condition || answer === condition.is);
  }
  // How long since the event is read by no flow whose messages wait for a time.
  return false;
}

/** One day is today. */
function isWithin(length: Length, at: Date, now: Date): boolean {
  if ("days" in length) return length.days === 1 && indiaDate(at) === indiaDate(now);
  if ("hours" in length)
    return typeof length.hours === "number" && now.getTime() - at.getTime() <= length.hours * 3_600_000;
  return typeof length.minutes === "number" && now.getTime() - at.getTime() <= length.minutes * 60_000;
}

/**
 * The instant a wait counts from; null where it is not known yet. One from a step this run never had counts from when they
 * came to it, where that is kept (`CAME_TO`).
 */
export function momentOf({ id, until }: Wait, run: RunNow): Date | null {
  if ("events" in until) return null;
  const moment = "before" in until ? until.before : until.after;
  if (typeof moment === "string") return run.moments[moment] ?? null;
  return (run.done.get(moment.step) ?? run.done.get(id))?.at ?? null;
}

/** No wait at all, from what started the run or from an earlier step's result: how a step with none before it is judged. */
export const atOnce = (from: "trigger" | { readonly step: string }, id: string): Wait => ({
  id,
  kind: "wait",
  until: { after: from, by: { minutes: 0 } },
  next: id,
});

/** A step, the wait before it with the moment that counts from, and the step after it. */
interface Placed {
  readonly step: Action;
  readonly wait: Wait;
  readonly moment: Date;
  readonly following: Step | undefined;
}

/**
 * Whether the run's own day, such as its visit, has begun for a message that may go until then after a wait that counts
 * from something else; null where the run has no such day. False for any other, as its wait's span says how late it is.
 */
export function hasDayGone({ late }: Action, { until }: Wait, { moments }: RunNow, now: Date): boolean | null {
  if (late !== "until_moment" || "before" in until) return false;
  const day = moments.visit ?? moments.service_due ?? moments.credits_end;
  return day === undefined ? null : day <= now;
}

/**
 * How late a step due at `came` may go. One for that day only whose day is over before it may first go, as a promotional
 * message due once the day's hours for those are, has the day it first may instead, until a visit it was ahead of begins,
 * or the free visits it was ahead of end.
 */
export function lateFrom(step: Action, came: Date | null, { moments, facts }: RunNow, at: Clock): Late {
  const { now, firstDay } = at;
  const late = step.late ?? "any";
  if (late !== "same_day" || came === null || firstDay === undefined) return late;
  // One called off never begins, and a service is due still once it has come to be.
  const day = facts.has("visit_cancelled") ? undefined : (moments.visit ?? moments.credits_end);
  if (day !== undefined && came < day && day <= now) return late;
  const first = firstDay(step, came);
  return first > indiaDate(came) && indiaDate(now) <= first ? "any" : late;
}

/** Whether a step may be done now: its wait has come, it is not late, and nothing holds it back. */
function mayGo({ step, wait, moment, following }: Placed, run: RunNow, at: Clock): boolean {
  if (run.waiting.has(step.id) || hasDayGone(step, wait, run, at.now) !== false) return false;
  const next = following !== undefined && isWait(following) ? following : undefined;
  const span = openSpan(
    { wait, late: lateFrom(step, cameAt(wait, moment, at.valueOf), run, at), next },
    at.now,
    at.valueOf,
  );
  if (span === null) return false;
  const instant = moment.toISOString();
  const inTime = instant < span.to && (span.from === null || instant >= span.from);
  return inTime && !(step.unless ?? []).some((each) => isMet(each, run, at.now));
}

function isGone({ step, wait, moment }: Placed, run: RunNow, at: Clock): boolean {
  const came = cameAt(wait, moment, at.valueOf);
  return came !== null && run.gone(step.id, came);
}

/** The steps that do something and are judged by a wait: those reached from it before another wait. */
export function actionsAfter(steps: Walkable["steps"], wait: Wait): Action[] {
  const found = new Map<string, Action>();
  const seen = new Set<string>();
  const toRead = [wait.next];
  for (const id of toRead) {
    const step = steps.find((each) => each.id === id);
    if (step === undefined || seen.has(id) || isWait(step) || isEnd(step)) continue;
    seen.add(id);
    if (isBranch(step)) toRead.push(step.otherwise, ...step.paths.map(({ next }) => next));
    else {
      found.set(id, step);
      toRead.push(step.next);
    }
  }
  return [...found.values()];
}

/** What a walk has found so far. */
interface Way {
  readonly steps: ReadonlyMap<string, Step>;
  readonly open: Open[];
  readonly gone: string[];
  standsAt: string | null;
  /** How many steps on the way are ones a run does. */
  actions: number;
  /** The first wait on the way still to come. */
  toCome: string | null;
  /** What the next step is judged by; null before any wait. */
  wait: Wait | null;
}

/** The step after a wait; null where its moment is not known yet. */
function pastWait(step: Wait, way: Way, run: RunNow, at: Clock): string | null {
  const moment = momentOf(step, run);
  if (moment === null) return null;
  const other = "events" in step.until ? undefined : step.until.if_past;
  if (other !== undefined && run.since !== null && hadCome(step, moment, run.since, at.valueOf)) return other;
  way.wait = step;
  const before = cameIfBefore(step, at.now, at.valueOf);
  if (before === null || moment.toISOString() >= before) way.toCome ??= step.id;
  return step.next;
}

/** The step after one that does something; null where the way waits for what comes of it. */
function pastAction(step: Action, way: Way, run: RunNow, at: Clock): string | null {
  if (step.off === true) return step.if_none ?? step.next;
  const following = way.steps.get(step.next);
  const wait = way.wait ?? (step.kind === "message" ? null : atOnce("trigger", step.id));
  // A message with no wait before it goes from the write it tells of.
  if (wait === null) return step.next;
  way.actions += 1;
  const settled = run.done.get(step.id);
  if (settled !== undefined) {
    if (step.longest === undefined) return step.next;
    way.wait = atOnce({ step: step.id }, step.id);
    return settled.result === NOTHING_CAME ? (step.if_none ?? step.next) : step.next;
  }
  const moment = momentOf(wait, run);
  if (moment !== null && isGone({ step, wait, moment, following }, run, at)) {
    way.gone.push(step.id);
    return step.next;
  }
  way.standsAt ??= wait.id;
  if (moment !== null && mayGo({ step, wait, moment, following }, run, at))
    way.open.push({ step, after: wait.id, came: cameAt(wait, moment, at.valueOf) });
  return step.longest === undefined ? step.next : null;
}

/** Walks a run from the step `from`, or the flow's first. */
export function walk(flow: Walkable, run: RunNow, at: Clock, from?: string): Walked {
  if (flow.leaves.some((fact) => run.facts.has(fact))) return { open: [], gone: [], standsAt: null, ended: "left" };
  const steps = new Map(flow.steps.map((step) => [step.id, step]));
  const way: Way = { steps, open: [], gone: [], standsAt: null, actions: 0, toCome: null, wait: null };
  const found = (ended: Walked["ended"]): Walked => ({
    open: way.open,
    gone: way.gone,
    standsAt: way.standsAt ?? way.toCome,
    ended,
  });
  let step = from === undefined ? flow.steps[0] : steps.get(from);
  while (step !== undefined) {
    if (isEnd(step))
      return found(way.standsAt === null && way.toCome === null && way.actions > 0 ? step.outcome : null);
    let next: string | null;
    if (isBranch(step)) {
      next =
        step.paths.find(({ when }) => when.some((each) => isMet(each, run, at.now, CONSENTS)))?.next ?? step.otherwise;
    } else if (isWait(step)) {
      next = pastWait(step, way, run, at);
    } else {
      next = pastAction(step, way, run, at);
    }
    if (next === null) {
      way.standsAt ??= step.id;
      return found(null);
    }
    step = steps.get(next);
  }
  return found(null);
}
