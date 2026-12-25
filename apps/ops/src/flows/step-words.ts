// What each step of a flow says on the page, put together from its row and the page's words (../content/flows.ts): how
// long a wait is, what a path is for, when a message goes and how late it still may.

import { rungBetween, type CallTimes } from "@rules/policy/calls.ts";
import type { Ask } from "@rules/policy/flow-asks.ts";
import { textOf } from "@rules/policy/flow-edits.ts";
import type { FlowDefinition, FlowStep, Length } from "@rules/policy/flows.ts";
import { dayClock } from "@maneman/web-kit/dates";
import {
  ASKS,
  ASKS_WITHIN,
  AUDIENCE,
  AWAITED,
  COUNTED_MESSAGE,
  COUNTED_VISIT,
  EVENTS,
  FACTS,
  MESSAGES,
  NOT_FACTS,
  OFTEN,
  ONCE_FOR,
  PLACES,
  RESULTS,
  STARTS_SHORT,
  flowPage,
  flows,
  steps as copy,
} from "../content/flows.ts";
import { editing } from "../content/flow-drawers.ts";
import { askedName, readsOf, type Reads } from "./branch-reads.ts";
import type { Counted } from "./flow-edit.ts";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;
type Condition = Of<"branch">["paths"][number]["when"][number];
type Timed = Exclude<Of<"wait">["until"], { events: unknown }>;
type Moment = Extract<Timed, { after: unknown }>["after"];

/** A flow as its steps' words read it: its version, and what the settings it links to stand at. */
export interface FlowRead {
  readonly id: string;
  readonly definition: FlowDefinition;
  readonly links: readonly { readonly setting: string; readonly key?: string; readonly value: number | null }[];
  readonly reminder_hour: number | null;
  /** The kinds a call may be of; none where they were not read. */
  readonly call_kinds?: readonly { readonly id: string; readonly name: string; readonly finds: readonly Ask[] }[];
  /** The times in Settings, which every call's own hours are cut to. */
  readonly call_hours: CallTimes;
  /** As a release last brought it, which the page's own names for its branches were written for. */
  readonly brought?: FlowDefinition | undefined;
  /** Whether ops made it, rather than a release: it may ask and count from more. */
  readonly made?: boolean;
  /** What its messages are called where ops wrote them. */
  readonly messages?: readonly { readonly template: string; readonly name: string | null }[];
}

/** For the start of a line. */
export const upper = (words: string): string => words.replace(/^./, (first) => first.toUpperCase());
/** For the middle of a line: "WhatsApp" and "UPI" keep their capitals. */
export const lower = (words: string): string =>
  words.replace(/^(?!WhatsApp)[A-Z](?=[a-z’ ])/, (first) => first.toLowerCase());

/** A length's unit and the number it stands at, its setting's where it links to one; null where that names none. */
function amountOf(flow: FlowRead, length: Length): { unit: keyof typeof copy.units; many: number | null } {
  const [unit, amount] = Object.entries(length)[0] as [keyof typeof copy.units, number | FlowAmount];
  if (typeof amount === "number") return { unit, many: amount };
  const value = flow.links.find((link) => link.setting === amount.setting && link.key === amount.key)?.value ?? null;
  return { unit, many: value === null ? null : value + (amount.plus ?? 0) };
}
interface FlowAmount {
  readonly setting: string;
  readonly key?: string;
  readonly plus?: number;
}

/** "3 hours", "1 day"; minutes that make whole hours are said in hours. */
function lengthWords(flow: FlowRead, length: Length): string {
  const { unit, many } = amountOf(flow, length);
  if (many === null) return copy.someTime;
  const inHours = unit === "minutes" && many > 0 && many % 60 === 0;
  const [one, several] = copy.units[inHours ? "hours" : unit];
  const said = inHours ? many / 60 : many;
  return `${String(said)} ${said === 1 ? one : several}`;
}

const visitOf = (flow: FlowRead, step: string): string =>
  COUNTED_VISIT[`${flow.id}.${step}`] ?? COUNTED_VISIT[flow.id] ?? copy.visit;

function momentWords(flow: FlowRead, step: string, moment: Moment): string {
  if (typeof moment === "object") {
    const isCall = flow.definition.steps.some(({ id, kind }) => id === moment.step && kind === "call");
    return COUNTED_MESSAGE[`${flow.id}.${moment.step}`] ?? (isCall ? copy.call : copy.message);
  }
  if (moment === "visit") return visitOf(flow, step);
  return { credits_end: copy.runOut, service_due: copy.due, trigger: copy.begins }[moment];
}

/** What a wait may count from, and which side of it, as its box offers it: "after the demo". */
export const countedWords = (flow: FlowRead, step: string, { side, moment }: Counted): string =>
  editing[side](momentWords(flow, step, moment));

/** The time of day a wait in days ends, "10 am"; null for one with none. */
export const endsAt = ({ until }: Of<"wait">): string | null =>
  "events" in until || until.at === undefined ? null : dayClock(until.at);

/** How long a wait is, and the time of day it ends: "The next day, from 10 am". */
export function waitWords(flow: FlowRead, step: Of<"wait">): string {
  const at = endsAt(step);
  const length = waitLength(flow, step);
  if (at === null || "events" in step.until) return length;
  const { until } = step;
  const isNextDay = "after" in until && until.after !== "visit" && amountOf(flow, until.by).many === 1;
  return copy.fromTime(isNextDay ? copy.nextDay : length, at);
}

/** How long a wait is, without the time of day it ends. */
export function waitLength(flow: FlowRead, { id, until }: Of<"wait">): string {
  if ("events" in until) {
    const [event] = until.events;
    if (event === undefined) return copy.someTime;
    const awaited = AWAITED[event] ?? copy.until(EVENTS[event]);
    return until.longest === null ? awaited : `${awaited}, ${copy.atMost(lengthWords(flow, until.longest))}`;
  }
  const isBefore = "before" in until;
  const moment = isBefore ? until.before : until.after;
  const what = momentWords(flow, id, moment);
  const { unit, many } = amountOf(flow, until.by);
  if (many === 0) {
    if (moment === "credits_end" || moment === "service_due") return copy.theDay(what);
    return copy.asSoonAs(moment === "visit" ? copy.starts(what) : what);
  }
  if (isBefore && moment === "visit" && unit === "days" && many === 1) return copy.dayBefore(what);
  return (isBefore ? copy.before : copy.after)(lengthWords(flow, until.by), what);
}

/** What a branch's condition says, as a path's label. */
function conditionWords(flow: FlowRead, asked: Condition): string {
  if ("fact" in asked) return FACTS[asked.fact];
  if ("not" in asked) return NOT_FACTS[asked.not] ?? copy.not(lower(FACTS[asked.not]));
  if ("event" in asked) return upper(EVENTS[asked.event]);
  if ("sent" in asked) {
    return "days" in asked.within ? copy.remindedToday : copy.toldWithin(lengthWords(flow, asked.within));
  }
  if ("within" in asked) return copy.within(lengthWords(flow, asked.within));
  if ("result" in asked) {
    const message = COUNTED_MESSAGE[`${flow.id}.${asked.step}`];
    if (asked.result === "not_sent" && message !== undefined) return copy.didntGo(upper(message));
    return RESULTS[asked.result] ?? asked.result;
  }
  const name = askedName(flow.definition, asked) ?? "";
  // What was asked says a yes by itself: "Ready to book".
  return "is" in asked && asked.is === true ? name : copy.answered(name, answerWords(asked));
}

const answerWords = (asked: Extract<Condition, { answer: unknown }>): string => {
  if ("known" in asked) return copy.known;
  if (typeof asked.is === "string") return asked.is;
  return asked.is ? copy.yes : copy.no;
};

/** Several things as one line: "A fit is booked, they’re lost or a patch is on order". */
export function eitherWords(all: readonly string[], joined: "or" | "and" = "or"): string {
  const said = all.map((words, at) => (at === 0 ? upper : lower)(words));
  const last = said.pop() ?? "";
  return said.length === 0 ? last : `${said.join(", ")} ${joined} ${last}`;
}

/** A path's conditions as one line. */
export const whenWords = (flow: FlowRead, when: readonly Condition[]): string =>
  eitherWords([...new Set(when.map((asked) => conditionWords(flow, asked)))]);

/** Whether a branch parts the flow by what started it: its first step, asking of nothing else. */
export const isByStart = ({ definition }: FlowRead, step: FlowStep): boolean =>
  step.kind === "branch" &&
  step.id === definition.steps[0]?.id &&
  step.paths.every(({ when }) => when.every((asked) => "event" in asked));

const withinOf = ({ paths }: Of<"branch">): Length | undefined =>
  paths.flatMap(({ when }) => when.flatMap((asked) => ("within" in asked ? [asked.within] : [])))[0];

/**
 * Whether a branch still asks all it asked as a release brought it, so that the page's own names for it hold: one ops
 * added, or whose condition they changed, is named by its conditions.
 */
export function asksAsBrought({ brought }: FlowRead, step: Of<"branch">): boolean {
  if (brought === undefined) return true;
  const was = brought.steps.find(({ id }) => id === step.id);
  const asked = new Set(step.paths.map(({ when }) => textOf(when)));
  return was?.kind === "branch" && was.paths.every(({ when }) => asked.has(textOf(when)));
}

/** What a branch reads of the steps before it, where that names it: the page's own name for one stands first. */
export function namedReads(flow: FlowRead, step: Of<"branch">): Reads | null {
  const key = `${flow.id}.${step.id}`;
  const isNamed = asksAsBrought(flow, step) && (ASKS[key] ?? ASKS_WITHIN[key]) !== undefined;
  return isNamed ? null : readsOf(flow.definition, step);
}

/** A path's conditions under its branch: of one that asks a single answer, the answer alone. */
export const pathWords = (flow: FlowRead, step: Of<"branch">, when: readonly Condition[]): string =>
  namedReads(flow, step)?.kind === "answer"
    ? eitherWords([...new Set(when.flatMap((asked) => ("answer" in asked ? [answerWords(asked)] : [])))])
    : whenWords(flow, when);

/** What a branch asks. */
export function askWords(flow: FlowRead, id: string): string {
  const step = flow.definition.steps.find((each) => each.id === id);
  if (step !== undefined && isByStart(flow, step)) return copy.whatStarted;
  const first = step?.kind === "branch" ? step.paths[0]?.when.slice(0, 1) : undefined;
  const reads = step?.kind === "branch" ? namedReads(flow, step) : null;
  if (reads !== null) return reads.kind === "answer" ? copy.asked(reads.name) : copy.reads[reads.kind];
  if (step?.kind === "branch" && first !== undefined && !asksAsBrought(flow, step))
    return copy.asked(whenWords(flow, first));
  const within = step?.kind === "branch" ? withinOf(step) : undefined;
  const timed = within === undefined ? undefined : ASKS_WITHIN[`${flow.id}.${id}`]?.(lengthWords(flow, within));
  return timed ?? ASKS[`${flow.id}.${id}`] ?? copy.which;
}

export function goesWords(flow: FlowRead, { goes }: Of<"message">): string {
  if (goes === "any_time") return copy.atOnce;
  if (flow.reminder_hour === null) return copy.fromReminderHour;
  return copy.fromHour(dayClock(`${String(flow.reminder_hour).padStart(2, "0")}:00`));
}

/** The waits nearest a step, before it or after it, each found by the way the steps lead. */
function nearestWait(
  flow: FlowRead,
  from: string,
  way: "before" | "after",
  counts: (wait: Of<"wait">) => boolean = () => true,
): Of<"wait"> | null {
  const { steps } = flow.definition;
  const leads = (step: FlowStep): string[] => {
    if (step.kind === "end") return [];
    return step.kind === "branch" ? [...step.paths.map(({ next }) => next), step.otherwise] : [step.next];
  };
  const seen = new Set<string>([from]);
  const left = [from];
  for (let id = left.shift(); id !== undefined; id = left.shift()) {
    const at = id;
    const here = steps.find((step) => step.id === at);
    const beside =
      way === "before"
        ? steps.filter((step) => leads(step).includes(at))
        : steps.filter((step) => here !== undefined && leads(here).includes(step.id));
    const wait = beside.find((step): step is Of<"wait"> => step.kind === "wait" && counts(step));
    if (wait !== undefined) return wait;
    for (const step of beside) if (!seen.has(step.id)) left.push(step.id);
    for (const step of beside) seen.add(step.id);
  }
  return null;
}

/** Till when a message may still go, as a line goes on: "until 2 days after the demo"; null where it always may. */
export function lateWords(flow: FlowRead, { id, late }: Of<"message">): string | null {
  if (late === "any") return null;
  if (late === "same_day") return copy.thatDay;
  if (late === "until_next_wait") {
    const next = nearestWait(flow, id, "after");
    return next === null ? null : lower(copy.until(lower(waitWords(flow, next))));
  }
  // Only a wait that counts down has its moment still to come.
  const before = nearestWait(flow, id, "before", ({ until }) => late !== "until_moment" || "before" in until);
  const until = before === null || "events" in before.until ? null : before.until;
  if (late === "until_moment") {
    if (before === null || until === null) return lower(copy.until(copy.starts(visitOf(flow, id))));
    const moment = "before" in until ? until.before : until.after;
    const what = momentWords(flow, before.id, moment);
    return lower(copy.until(moment === "visit" ? copy.starts(what) : what));
  }
  // Hours past a wait of hours after the visit are said from the visit, where the two make whole days.
  const more = amountOf(flow, late);
  if (before !== null && until !== null && "after" in until && more.unit === "hours" && more.many !== null) {
    const waited = amountOf(flow, until.by);
    const total = waited.unit === "hours" && waited.many !== null ? waited.many + more.many : null;
    if (total !== null && total % 24 === 0) {
      const what = momentWords(flow, before.id, until.after);
      return lower(copy.until(copy.after(lengthWords(flow, { days: total / 24 }), what)));
    }
  }
  return copy.orWithin(lengthWords(flow, late));
}

/** "3 messages, 2 calls": what reaches a client, counted together. */
export const reachWords = (steps: readonly { readonly kind: string }[]): string =>
  copy.reaches(
    steps.filter(({ kind }) => kind === "message").length,
    steps.filter(({ kind }) => kind === "call").length,
  );

/** The same of a whole flow, which one just added does not yet do. */
export const flowReaches = (steps: readonly { readonly kind: string }[]): string =>
  steps.some(({ kind }) => kind === "message" || kind === "call") ? reachWords(steps) : flows.firstPublish.empty;

/** What ops call a message or a call they wrote; undefined for one of the code's. */
const ownNameOf = ({ messages }: FlowRead, step: Of<"message"> | Of<"call">): string | undefined =>
  step.kind === "message"
    ? (messages?.find(({ template }) => template === step.template)?.name ?? undefined)
    : step.name;

/** A message's or a call's name; a step added since has none in the page's words, so its kind stands for it. */
export const nameWords = (flow: FlowRead, step: Of<"message"> | Of<"call">): string =>
  ownNameOf(flow, step) ?? MESSAGES[`${flow.id}.${step.id}`] ?? copy.unnamed[step.kind];

/** Whether a step is the first on a branch's path of these words: ops may have moved it since a release put it there. */
const isFirstOn = (flow: FlowRead, id: string, words: string): boolean =>
  flow.definition.steps.some(
    (step) =>
      step.kind === "branch" && step.paths.some(({ next, when }) => next === id && whenWords(flow, when) === words),
  );

/** Where a line leads, as a person would say it: a path's first wait by the path's own name, while it is that. */
export function placeWords(flow: FlowRead, id: string): string {
  const step = flow.definition.steps.find((each) => each.id === id);
  if (step === undefined) return copy.nowhere;
  if (step.kind === "end") return copy.ends[step.outcome];
  const aside = flow.definition.asides?.find(({ next }) => next === id);
  if (aside !== undefined) return aside.name;
  const named = PLACES[`${flow.id}.${id}`];
  if (named !== undefined && isFirstOn(flow, id, named)) return named;
  if (step.kind === "wait") return waitWords(flow, step);
  if (step.kind === "branch") return askWords(flow, id);
  return nameWords(flow, step);
}

/** What starts a flow, short enough for a row of the list. */
export const startsWords = (flow: { readonly id: string; readonly starts: readonly (keyof typeof EVENTS)[] }): string =>
  STARTS_SHORT[flow.id] ?? eitherWords(flow.starts.map((event) => EVENTS[event]));

/** How often a start takes someone: "Once a payment", by what it is about. */
export const oftenWords = ({ event, often }: FlowDefinition["starts"][number]): string =>
  (often === "once_a_subject" ? ONCE_FOR[event] : undefined) ?? OFTEN[often];

const onlyFor = (flow: FlowRead): { starts: string; who: string } | undefined => {
  const [only, ...others] = flow.definition.only_for;
  return typeof only === "string" && others.length === 0 && only in flowPage.onlyFor
    ? flowPage.onlyFor[only as keyof typeof flowPage.onlyFor]
    : undefined;
};

/** What starts a flow, at its head. */
export function startWords(flow: FlowRead): string {
  const [first, ...others] = flow.definition.starts;
  if (first === undefined || others.length > 0) return flowPage.waysIn(flow.definition.starts.length);
  return flowPage.startsWhen(onlyFor(flow)?.starts ?? EVENTS[first.event]);
}

function audienceWords(only: FlowDefinition["only_for"][number]): string {
  if (typeof only !== "string") return flowPage.cameByLink;
  return only in AUDIENCE ? AUDIENCE[only as keyof typeof AUDIENCE] : FACTS[only as keyof typeof FACTS];
}

/** Who a flow takes: all of these are true of them. */
export function whoWords(flow: FlowRead): string {
  const { only_for: only } = flow.definition;
  if (only.length === 0) return flowPage.everyone;
  return onlyFor(flow)?.who ?? eitherWords(only.map(audienceWords), "and");
}

/** When a message goes and how late it still may, on its card; null for one that always goes at once. */
export function timeWords(flow: FlowRead, step: Of<"message">): string | null {
  const late = lateWords(flow, step);
  if (late === null) return step.goes === "any_time" ? null : goesWords(flow, step);
  return `${goesWords(flow, step)}, ${late}`;
}

/** A minute of the day as it is said: 9 am, 9:30 am. */
const minuteWords = (minute: number): string =>
  dayClock([Math.floor(minute / 60), minute % 60].map((each) => String(each).padStart(2, "0")).join(":"));

/** When a call can really go: "10 am to 7 pm". */
export function callHoursWords({ call_hours }: FlowRead, { hours }: Of<"call">): string {
  const between = rungBetween(hours, call_hours);
  return between === null
    ? flowPage.outsideHours
    : flowPage.fromTo(minuteWords(between.opens), minuteWords(between.closes));
}

/** The first of what a message says, past its greeting, on one line. */
export const lineWords = (body: string): string =>
  upper(body.replace(/^Hi [^,\n]{1,40}, */, "").replace(/\s*\n\s*/g, " "));
