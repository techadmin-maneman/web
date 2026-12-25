// One pass of a flow (docs/decisions/0439-the-flow-engine.md): it enters the runs due from the records, reads those
// whose wait may have come with every fact as it stands, walks each, and settles what may be done. Once is held by the
// writes (./runs.ts), so a pass may be made again, or by two at once.

import type { MessageKind } from "../../config/message-kinds.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { Logger } from "../../log.ts";
import { walkedBy } from "../../policy/flow-after-messages.ts";
import { cameIfBefore, openSpan, overAt, type Span, type ValueOf } from "../../policy/flow-times.ts";
import {
  actionsAfter,
  CAME_TO,
  isWait,
  walk,
  type Action,
  type RunNow,
  type Wait,
  type Walkable,
} from "../../policy/flow-walk.ts";
import { countsFromStep, holdsPlace, mayReturn, settle, type Place } from "../../policy/flow-place.ts";
import { aheadOf, callTimesNow, cannotRing } from "../../policy/flow-place-by.ts";
import type { FlowDefinition, FlowStep } from "../../policy/flows.ts";
import { PERSON_LIMITS } from "../../policy/person-limits.ts";
import type { PromotionTimes } from "../../policy/promotion-times.ts";
import { monthsBefore, SENT_MESSAGE_MONTHS } from "../../policy/retention.ts";
import { reminderHourCame, type ReminderHours } from "../cities/city-rules.ts";
import { RemindedToday } from "./once-an-evening.ts";
import { openRuns, type Bind, type Later, type OpenRun, type RunReads } from "./open-runs.ts";
import { closeRuns, enterRuns, letGoPastLongest, recordResult, writePass, type Starts } from "./runs.ts";
import { servedBy, sourcesOf } from "./served.ts";
import { answerOf, firstDayOf, isLookedAtAnyHour } from "./promotion-hours.ts";
import { inPlaceOf, isPromotional, messageKindOf, onceBy, type StepKind } from "./step-kinds.ts";

/** How many messages of a kind a pass writes, whichever waits they follow, well inside a cron run's 50 outside calls; one held back takes no place. */
const PER_PASS = 20;

/** The messages a client is sent one of a pass, whatever each is about: a second, about another visit, goes at the next. */
const ONE_A_PASS: ReadonlySet<MessageKind> = new Set<MessageKind>([
  "fit_nudge",
  "fit_last_nudge",
  "review_request",
  "referral_nudge",
  "own_patch_nudge",
]);
/** Ops' own promotional ones too, each by its step. */
function isOneAPass(step: Action): boolean {
  const kind = messageKindOf(step);
  return kind === "flow_message" ? step.own?.kind === "promotional" : kind !== null && ONE_A_PASS.has(kind);
}

/** The messages about tomorrow's visit: one of them holds back any other that day, though a visit moved has another run. */
const ONCE_A_VISIT_DAY: ReadonlySet<string> = new Set<MessageKind>(["visit_reminder"]);

/** A version as it is run: one with fall-offs holds each run at a place, and any other is walked from its start. */
type Version = Walkable & Partial<Pick<FlowDefinition, "falls" | "asides" | "starts" | "only_for">>;

/** A flow as it is run: its versions that came into force, and the one a run entered now starts on. */
export interface FlowToRun {
  readonly id: string;
  readonly version: number;
  readonly versions: ReadonlyMap<number, Version>;
}

/** What a pass is made with. */
export interface Pass {
  readonly db: D1Database;
  readonly now: Date;
  readonly log: Logger;
  readonly hours: ReminderHours;
  readonly valueOf: ValueOf;
  readonly kinds: Readonly<Partial<Record<string, StepKind>>>;
  /** How many promotional messages a person gets in a day, across every flow. */
  readonly promotionsADay?: number;
  readonly promotionTimes?: PromotionTimes;
}

/** What a job runs of a flow: the waits it serves, with those ops set near them (./served.ts), and how its runs are entered and read. */
export interface Source {
  readonly flow: string;
  readonly waits: readonly string[];
  /** `reach` is what a moment must be in for a message of its waits to go now. */
  readonly starts: (pass: Pass, reach: Span, flow: FlowToRun) => Starts | Promise<Starts>;
  readonly reads: (pass: Pass, bind: Bind) => RunReads;
  /** By how many days at most a run's moment may change once entered, where it may: open runs are then found by it as it stands now. */
  readonly momentMoves?: number;
  /** Whether a run goes on about a visit that is moved, where in any other flow that enters another run. */
  readonly followsVisits?: true;
  /** Whether its runs begin with a message that goes at once, as that is sent (./after-messages.ts). */
  readonly afterMessages?: true;
  /**
   * Whether what went before a step's time settles it: `ever` where a message about the same goes once, `since` where
   * one before the step's time does not count, `never` where the step's own `unless` holds it instead. One of the same
   * run and day settles it whichever this is.
   */
  readonly gone: "ever" | "since" | "never";
  /** Runs whose moment is before this are closed, or earlier where ops made a wait longer (`closingBefore`); null where none is closed by its moment. */
  readonly closesBefore: (pass: Pass) => Date | null;
}

/** A step a pass is about to start, and the run it is of. */
interface Taken {
  readonly run: OpenRun;
  readonly step: Action;
  readonly id: string;
  readonly answer: "goes" | "not";
}

/**
 * What a run's walk reads, `also` the steps this pass has done for it, and `wrote` the messages it wrote for them, by what
 * each is once by.
 */
export function nowOf(
  run: OpenRun,
  { flow, gone, now }: { readonly flow: Walkable; readonly gone: Source["gone"]; readonly now: Date },
  also: ReadonlyMap<string, string> = new Map(),
  wrote: ReadonlySet<string> = new Set(),
): RunNow {
  const kinds = new Map(flow.steps.map((step) => [step.id, onceBy(step as Action)]));
  const lastOf = (step: string) => run.lastSent.get(kinds.get(step) ?? "") ?? null;
  const isToday = (at: Date | null) => at !== null && indiaDate(at) === indiaDate(now);
  /** Whether this run wrote the last of a step's kind. */
  const isOfRun = (step: string) =>
    [...run.now.done].some(
      ([id, { at }]) => kinds.get(id) === kinds.get(step) && at.getTime() === lastOf(step)?.getTime(),
    );
  const hasAnyToday = [...run.lastSent.values()].some(isToday);
  const inPlace = hasAnyToday ? inPlaceOf(flow) : new Map<string, readonly string[]>();
  const wroteToday = (step: string) => {
    // However ops order the steps, a run sends one kind once a day: another step of it wrote the last, today.
    if (isToday(lastOf(step)) && (ONCE_A_VISIT_DAY.has(kinds.get(step) ?? "") || isOfRun(step))) return true;
    // One ops wrote is held by the visit as the code's are: another run, before the visit moved, sent it or one like it.
    return (inPlace.get(step) ?? []).some((other) => isToday(lastOf(other)) && !isOfRun(other));
  };
  const done = new Map(run.now.done);
  for (const [step, result] of also) done.set(step, { result, at: now });
  return {
    ...run.now,
    done,
    sentAt: (step) => (wrote.has(kinds.get(step) ?? "") ? now : lastOf(step)),
    gone: (step, came) => {
      const last = lastOf(step);
      const isSettled = last !== null && (gone === "ever" || (gone === "since" && last >= came));
      return isSettled || wroteToday(step);
    },
  };
}

/**
 * The steps taken by one pass: at most so many of a kind of message, or of a step that sends none, and one message of a
 * kind about the same thing, or to a client.
 */
class Taking {
  readonly taken: Taken[] = [];
  readonly #count = new Map<string, number>();
  readonly #once = new Set<string>();

  hasRoom(step: Action): boolean {
    return (this.#count.get(onceBy(step) ?? step.id) ?? 0) < PER_PASS;
  }

  /** Whether it was taken. */
  add(taken: Taken): boolean {
    const once = onceBy(taken.step);
    if (once !== null) {
      const key = `${once} ${isOneAPass(taken.step) ? taken.run.personId : taken.run.about.id}`;
      if (this.#once.has(key)) return false;
      this.#once.add(key);
    }
    const counted = once ?? taken.step.id;
    this.#count.set(counted, (this.#count.get(counted) ?? 0) + 1);
    this.taken.push(taken);
    return true;
  }
}

/** The promotional messages of one look, over those each person was sent before it. */
class Promotions {
  readonly #aDay: number;
  readonly #taken = new Map<string, number>();

  constructor(aDay: number) {
    this.#aDay = aDay;
  }

  /**
   * Whether a step is one too many for its person today, and dropped with no message at all, as one written would go; or
   * waits, as one from the day before may never go. Null for neither.
   */
  over({ personId, promotions, promotionsWaiting }: OpenRun, step: Action): "over" | "waits" | null {
    const count = promotions + (this.#taken.get(personId) ?? 0);
    if (!isPromotional(step) || count < this.#aDay) return null;
    return count - promotionsWaiting < this.#aDay ? "waits" : "over";
  }

  add({ personId }: OpenRun, step: Action): void {
    if (isPromotional(step)) this.#taken.set(personId, (this.#taken.get(personId) ?? 0) + 1);
  }
}

type Looked = Pick<ReturnType<typeof walk>, "open" | "gone" | "standsAt" | "ended"> &
  Pick<ReturnType<typeof settle>, "left" | "passed" | "cameTo">;

/** Where a run stands, and what this pass has done for it: each step's result, and the kinds written. */
interface SoFar {
  readonly place: Place & { readonly from: string | undefined };
  readonly gone: Source["gone"];
  readonly came: ReadonlyMap<string, string>;
  readonly wrote: ReadonlySet<string>;
}

/** What is open for a run and where it comes to stand, as its version is run; one not looked at yet begins at `from`. */
function lookAt(version: Version, open: OpenRun, pass: Pass, { place, gone, came, wrote }: SoFar): Looked {
  const { from } = place;
  const run = nowOf(open, { flow: version, gone, now: pass.now }, came, wrote);
  const at = { ...pass, firstDay: (step: Action, due: Date) => firstDayOf(step, due, open, pass) };
  if (!holdsPlace(version)) return { ...walk(version, run, at, from), left: null, passed: [], cameTo: [] };
  const { step, left, ...rest } = settle(version, run, { ...place, step: place.step ?? from ?? null }, at);
  return { ...rest, open: rest.open === null ? [] : [rest.open], standsAt: step, left };
}

/** Walks each run, does what is open after what `serves` names, and writes it. It answers the messages, for the queue. */
export async function doOpen(
  pass: Pass,
  loaded: FlowToRun,
  given: {
    readonly runs: readonly OpenRun[];
    readonly source: Pick<Source, "gone" | "afterMessages">;
    readonly serves: (after: string) => boolean;
    /** What the pass has taken for the waits before this one. */
    readonly taking?: Taking;
  },
): Promise<string[]> {
  const { now, kinds, promotionsADay = PERSON_LIMITS.promotions } = pass;
  const { source, taking = new Taking() } = given;
  const flow = { ...loaded, versions: walkedBy(loaded.versions, source) };
  const [promotions, reminded] = [new Promotions(promotionsADay), new RemindedToday(pass, flow.id, given.runs)];
  const settled: Parameters<typeof writePass>[1]["settled"][number][] = [];
  const begun: (NonNullable<Parameters<typeof writePass>[1]["begun"]>[number] & { readonly madeId: string })[] = [];
  const standing: NonNullable<Parameters<typeof writePass>[1]["standing"]>[number][] = [];
  const ended: NonNullable<Parameters<typeof writePass>[1]["ended"]>[number][] = [];
  for (const run of given.runs) {
    const own = flow.versions.get(run.version);
    // One on a version of a later release's goes on by the newest here, from its start, and keeps its place there.
    const steps = own ?? (run.version > flow.version ? flow.versions.get(flow.version) : undefined);
    if (steps === undefined) continue;
    // Where it was read to stand, which every write of one that holds a place is held to.
    const stood = holdsPlace(steps) ? { stood: { step: run.standsAt, told: run.told } } : {};
    const at = own === undefined ? { step: null, left: null } : { step: run.standsAt, left: run.left };
    const place = { ...at, from: run.from };
    const [came, wrote] = [new Map<string, string>(), new Set<string>()];
    const soFar = { place, gone: source.gone, came, wrote };
    const first = lookAt(steps, run, pass, soFar);
    const without = (letGo: ReadonlyMap<string, string>) =>
      lookAt(steps, run, pass, { ...soFar, came: new Map([...came, ...letGo]) }).open;
    // Another pass may have promoted to them since this one read, and then the step is still to do.
    const once: string[] = [];
    type Settled = (typeof settled)[number];
    const settles = (step: string, kind: Settled["kind"], result: string, message: Settled["message"] = null) => {
      settled.push({ runId: run.id, step, kind, result, message, ...stood });
      came.set(step, result);
    };
    for (const step of first.gone) settles(step, "message", "sent");
    for (const step of first.cameTo) settles(step, "wait", CAME_TO);
    for (const { id: step, kind, longest } of first.passed)
      settles(step, kind as FlowStep["kind"], longest === undefined ? "not_sent" : "failed");
    for (const { step, ...due } of first.open) {
      if (!given.serves(due.after) || !taking.hasRoom(step)) continue;
      const ringsNobody = (call: Action) => {
        const by = holdsPlace(steps) ? aheadOf(steps, call, run.now, pass.valueOf)?.by : undefined;
        return cannotRing(call, {
          now,
          by,
          times: callTimesNow(pass.valueOf),
          longest: overAt(call.longest ?? { days: 1 }, now, pass.valueOf),
        });
      };
      const answer = await answerOf({ step, came: due.came }, run, pass, { without, ringsNobody });
      if (answer === "held") continue;
      const said = answer === "goes" ? await reminded.by(run, step, steps.steps) : null;
      const over = answer === "goes" ? promotions.over(run, step) : null;
      if (said === "queued" || (said === null && over === "waits")) continue;
      if (over !== null || said === "sent" || answer === "let_go") {
        settles(step.id, "message", "not_sent");
        continue;
      }
      if (taking.add({ run, step, id: crypto.randomUUID(), answer }) && answer === "goes") promotions.add(run, step);
    }
    for (const { step, id, answer } of taking.taken.filter((each) => each.run === run)) {
      const started = kinds[step.kind]?.start(step, answer) ?? "waits";
      if (started === "waits") {
        const times = { dueAt: dueAt(step, pass), ...aheadIn(steps, step, run, pass) };
        begun.push({ runId: run.id, step: step.id, kind: step.kind, madeId: id, ...times, ...stood });
        continue;
      }
      const message = messageOf({ run, step, id }, started.message);
      settles(step.id, step.kind as FlowStep["kind"], started.result, message);
      if (answer === "goes" && isPromotional(step)) once.push(step.id);
      if (message !== null) wrote.add(onceBy(step) ?? message.kind);
    }
    const after = lookAt(steps, run, pass, { ...soFar, place: { ...place, step: first.standsAt, left: first.left } });
    if (first.ended !== null || after.ended !== null)
      ended.push({ runId: run.id, outcome: first.ended ?? after.ended ?? "done", once, ...stood });
    else if (
      own !== undefined &&
      after.standsAt !== null &&
      (after.standsAt !== run.standsAt || after.left !== run.left)
    )
      standing.push({ runId: run.id, step: after.standsAt, left: after.left, once, ...stood });
  }
  if (settled.length + begun.length + standing.length + ended.length === 0) return [];
  const { messages, made } = await writePass(pass.db, { settled, begun, standing, ended, promotionsADay }, now);
  for (const each of begun) if (made.has(each.madeId)) await kinds[each.kind]?.begun?.(each);
  return messages;
}

/** The message a step taken writes; null for one that writes none. */
const messageOf = ({ run, step, id }: Omit<Taken, "answer">, kind: MessageKind | null) =>
  kind === null ? null : { id, kind, subject: run.about, promotes: isPromotional(step) };

/** When a run goes on without a step's result. */
const dueAt = (step: Action, { now, valueOf }: Pass): string =>
  overAt(step.longest ?? { days: 1 }, now, valueOf).toISOString();

/** The last moment a step begun may reach them, and the time of the visit it is ahead of. */
function aheadIn(version: Version, step: Action, run: OpenRun, { valueOf }: Pass) {
  const ahead = holdsPlace(version) ? aheadOf(version, step, run.now, valueOf) : null;
  return { placeBy: ahead?.by.toISOString() ?? null, aheadOf: ahead?.visit?.toISOString() ?? null };
}

/** The widest span a wait's steps may go in, over the versions runs are on, each step then held to its own by the walk. */
export function spanOf(flow: FlowToRun, wait: string, { now, valueOf }: Pass): Span | null {
  const spans = [...flow.versions.values()].flatMap(({ steps }) => {
    const waited = steps.find((step) => step.id === wait);
    if (waited === undefined || !isWait(waited)) return [];
    return actionsAfter(steps, waited).flatMap((step) => {
      const next = steps.find((each) => each.id === step.next);
      const following = next !== undefined && isWait(next) ? next : undefined;
      // One of a promotional message's day only may go the next, held to that as its run is looked at (`firstDayOf`).
      const late = step.late === "same_day" && isPromotional(step) ? ({ days: 2 } as const) : (step.late ?? "any");
      return openSpan({ wait: waited, late, next: following }, now, valueOf) ?? [];
    });
  });
  return widest(spans);
}

/** What is judged by a wait, in any version. */
const doneAfter = (flow: FlowToRun, wait: string): Action[] =>
  [...flow.versions.values()].flatMap(({ steps }) => {
    const waited = steps.find((step) => step.id === wait);
    return waited === undefined || !isWait(waited) ? [] : actionsAfter(steps, waited);
  });

/** The steps a run stands at with a wait come or still to come: the wait, and what is judged by it. */
const standingAt = (flow: FlowToRun, wait: string): string[] => [
  ...new Set([wait, ...doneAfter(flow, wait).map(({ id }) => id)]),
];

/** The span that holds every one given; null for none. */
function widest(spans: readonly Span[]): Span | null {
  const froms = spans.flatMap(({ from }) => from ?? []).toSorted();
  const to = spans
    .map((span) => span.to)
    .toSorted()
    .at(-1);
  return to === undefined ? null : { from: froms.length < spans.length ? null : (froms[0] ?? null), to };
}

/**
 * The waits after `wait` in any version: a run at one has every step before it settled, so until one of them comes it has
 * nothing to do. One that counts from anything but the runs' own moment is left out, and so is one a run may come back
 * from, so the runs at it are read. Null where none is left.
 */
function laterThan(flow: FlowToRun, wait: string, moment: string, { now, valueOf }: Pass): Later | null {
  const later = [...flow.versions.values()].flatMap((version) => {
    const at = version.steps.findIndex((step) => step.id === wait);
    const waits = version.steps.filter((step, index): step is Wait => isWait(step) && index > at);
    return waits.flatMap((each) => {
      const before = countsFrom(each) === moment ? cameIfBefore(each, now, valueOf) : null;
      const isLeftOut = before === null || (holdsPlace(version) && mayReturn(version, each.id));
      return isLeftOut ? [] : [{ id: each.id, before }];
    });
  });
  const before = later
    .map((each) => each.before)
    .toSorted()
    .at(-1);
  return before === undefined ? null : { waits: later.map(({ id }) => id), before };
}

function countsFrom({ until }: Wait): unknown {
  if ("events" in until) return null;
  return "before" in until ? until.before : until.after;
}

/** How long a run is kept for a message that may go however late, once its wait has come, and for one after a call. */
const LATE_MS = 30 * 86_400_000;
const AFTER_CALL_MS = 2 * 86_400_000;

/**
 * The moment a flow's runs are closed before: its source's, or earlier where a message of a version runs are on may still
 * go to one from before that. A wait that counts from a step adds its own length, as that step went after its own wait.
 * No run is held open past the months a run ended is kept, however long the waits.
 */
export function closingBefore(pass: Pass, flow: FlowToRun, source: Source): Date | null {
  const { now, valueOf } = pass;
  const before = source.closesBefore(pass);
  if (before === null || before >= now) return before;
  const known = new Set(sourcesOf(source).map(({ reads }) => reads(pass, () => "NULL").known?.step));
  const longest = [...flow.versions].map(([number, version]) => {
    const alone = { ...flow, versions: new Map([[number, version]]) };
    const kept = version.steps.filter(isWait).flatMap((wait) => {
      const span = spanOf(alone, wait.id, pass);
      const came = cameIfBefore(wait, now, valueOf);
      if (span === null || came === null) return [];
      const from = span.from === null ? Date.parse(came) - LATE_MS : Date.parse(span.from);
      const step = countsFromStep(wait);
      return [{ ms: now.getTime() - from, adds: step !== null && !known.has(step) }];
    });
    const calls = version.steps.flatMap((step) =>
      "longest" in step ? Date.parse(dueAt(step, pass)) - now.getTime() + AFTER_CALL_MS : [],
    );
    const added = [...kept.flatMap(({ ms, adds }) => (adds ? ms : [])), ...calls];
    const first = Math.max(0, ...kept.flatMap(({ ms, adds }) => (adds ? [] : ms)));
    return added.reduce((sum, ms) => sum + ms, first);
  });
  const moves = (source.momentMoves ?? 0) * 86_400_000;
  const kept = Date.parse(monthsBefore(now, SENT_MESSAGE_MONTHS));
  return new Date(Math.max(kept, Math.min(before.getTime(), now.getTime() - Math.max(0, ...longest) - moves)));
}

/** What a start's moment must be in to be entered: none a pass would close at once, so none goes months late. */
export function enteredIn(pass: Pass, flow: FlowToRun, source: Source, { from, to }: Span): Span {
  const closing = closingBefore(pass, flow, source)?.toISOString() ?? null;
  return {
    from:
      [from, closing]
        .flatMap((each) => each ?? [])
        .toSorted()
        .at(-1) ?? null,
    to,
  };
}

/** Whether anything a source serves may go now: the reminder hour has come in some city, or a step of it asks for none. */
export function hasHourCome(pass: Pass, flow: FlowToRun | null, source: Source): boolean {
  const { city } = source.reads(pass, () => "NULL");
  if (reminderHourCame(city, 1, pass.hours, pass.now) !== null) return true;
  if (flow === null) return false;
  // A call is placed in hours of its own (../calls/placing-calls.ts).
  const asksNone = (step: Action) =>
    step.goes === "any_time" || step.kind === "call" || isLookedAtAnyHour(step, flow, pass);
  return servedBy(pass, flow, source).some(({ wait }) => doneAfter(flow, wait).some(asksNone));
}

/** One job's pass over a flow: the messages it wrote, for the queue. With nothing that may go yet it reads nothing. */
export async function serve(pass: Pass, flow: FlowToRun, source: Source): Promise<string[]> {
  if (!hasHourCome(pass, flow, source)) return [];
  const served = servedBy(pass, flow, source).flatMap(({ wait, by }) => {
    const span = spanOf(flow, wait, pass);
    return span === null ? [] : [{ wait, by, span }];
  });
  const reach = widest(served.flatMap(({ by, span }) => (by === "moment" ? span : [])));
  if (reach !== null) {
    const starts = await source.starts(pass, enteredIn(pass, flow, source, reach), flow);
    await enterRuns(pass.db, flow, starts, pass.now);
  }
  const written: string[] = [];
  const taking = new Taking();
  const { moment } = source.reads(pass, () => "NULL");
  for (const { wait, by, span } of served) {
    const later = laterThan(flow, wait, moment.name, pass);
    const moving = later === null ? "every" : { later };
    const within = source.momentMoves !== undefined ? moving : span;
    const runs = await openRuns(pass, source, by === "moment" ? within : { standing: standingAt(flow, wait) });
    written.push(...(await doOpen(pass, flow, { runs, source, serves: (after) => after === wait, taking })));
  }
  const before = closingBefore(pass, flow, source);
  if (before !== null) await closeRuns(pass.db, flow.id, before.toISOString(), pass.now);
  return written;
}

/** Whether a step follows a result, or a wait that counts from one, rather than a wait some job serves by its time. */
const followsResult =
  (served: readonly string[]) =>
  (after: string): boolean =>
    !served.includes(after);

/** The waits some job serves by their time. */
const servedByAny = (pass: Pass, flow: FlowToRun, sources: readonly Source[]): string[] =>
  sources.flatMap((source) => servedBy(pass, flow, source).map(({ wait }) => wait));

/** Does what follows a result, reading the runs each way the flow's sources do: each way finds its own kind of run. */
async function doFollowing(
  pass: Pass,
  flow: FlowToRun,
  sources: readonly Source[],
  which: { readonly run: string } | { readonly afterResults: readonly string[] },
): Promise<string[]> {
  const written: string[] = [];
  const ways = new Map(sources.map((source) => [source.reads, source]));
  const serves = followsResult(servedByAny(pass, flow, sources));
  for (const source of ways.values()) {
    const runs = await openRuns(pass, source, which);
    written.push(...(await doOpen(pass, flow, { runs, source, serves })));
  }
  return written;
}

/**
 * What a step that waits came to, and all that may follow at once. A result late, given twice, or for a step never
 * begun changes nothing. `sources` are all of the flow's.
 */
export async function resultCame(
  pass: Pass,
  flow: FlowToRun,
  sources: readonly Source[],
  came: { readonly runId: string; readonly step: string; readonly result: string },
): Promise<string[]> {
  if (!(await recordResult(pass.db, came, came.result, pass.now))) return [];
  return doFollowing(pass, flow, sources, { run: came.runId });
}

/** Lets each step go on that has waited its longest, in every flow. */
export const letGo = ({ db, now }: Pass): Promise<string[]> => letGoPastLongest(db, now);

/**
 * What follows a result and could not go as it came, such as a message whose hour had not: only of a flow with a step
 * that waits, so for any other nothing is read.
 */
export async function goOn(pass: Pass, flow: FlowToRun, sources: readonly Source[]): Promise<string[]> {
  const waits = [...flow.versions.values()].some(({ steps }) => steps.some((step) => "longest" in step));
  return waits ? doFollowing(pass, flow, sources, { afterResults: servedByAny(pass, flow, sources) }) : [];
}
