// What of a flow is open for one run now (docs/decisions/0439-the-flow-engine.md). It is walked from its start at each
// pass, as the facts stand. Each message is judged by the wait before it alone, so one held back, or a wait that has not
// come, hides no later one. The way stops only at what cannot be known yet: an answer not in, or a step not done.

import { indiaDate } from "../lib/india-time.ts";
import { hadCome, openSpan, type ValueOf } from "./flow-times.ts";
import type { FLOW_EVENTS, FLOW_FACTS, FlowDefinition, FlowStep } from "./flows.ts";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;
type Wait = Of<"wait">;
type Condition = Of<"branch">["paths"][number]["when"][number];
export type FlowFact = (typeof FLOW_FACTS)[number];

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
  /** When the message of a step last went about the same subject, in any run or before runs were kept. */
  readonly sentAt: (step: string) => Date | null;
}

interface Walked {
  /** The messages that may go now, each with the wait it follows. */
  readonly open: { readonly step: Of<"message">; readonly wait: Wait }[];
  /** The first wait whose message is not settled; null where none is left. */
  readonly standsAt: string | null;
  /** The end reached, with every message on the way settled, one at least. */
  readonly ended: Of<"end">["outcome"] | null;
}

function isMet(condition: Condition, run: RunNow, now: Date, asGiven: ReadonlySet<FlowFact> = new Set()): boolean {
  if ("fact" in condition) return asGiven.has(condition.fact) || run.facts.has(condition.fact);
  if ("not" in condition) return !asGiven.has(condition.not) && !run.facts.has(condition.not);
  if ("event" in condition) return condition.event === run.event;
  if ("sent" in condition) {
    return condition.sent.some((step) => {
      const at = run.sentAt(step);
      return at !== null && isWithin(condition.within, at, now);
    });
  }
  if ("result" in condition) return run.done.get(condition.step)?.result === condition.result;
  // An answer's words, and how long since the event, are read by no flow whose messages wait for a time.
  return false;
}

/** One day is today. */
function isWithin(length: Extract<Condition, { sent: string[] }>["within"], at: Date, now: Date): boolean {
  if ("days" in length) return length.days === 1 && indiaDate(at) === indiaDate(now);
  if ("hours" in length)
    return typeof length.hours === "number" && now.getTime() - at.getTime() <= length.hours * 3_600_000;
  return typeof length.minutes === "number" && now.getTime() - at.getTime() <= length.minutes * 60_000;
}

/** The instant a wait counts from; null where it is not known yet. */
function momentOf({ until }: Wait, run: RunNow): Date | null {
  if ("events" in until) return null;
  const moment = "before" in until ? until.before : until.after;
  if (typeof moment === "string") return run.moments[moment] ?? null;
  const step = run.done.get(moment.step);
  return step?.result === "sent" ? step.at : null;
}

/** A message, the wait before it and the step after it. */
interface Placed {
  readonly step: Of<"message">;
  readonly wait: Wait;
  readonly following: FlowStep | undefined;
}

/** Whether a message may go now: its wait has come, it is not late, and nothing holds it back. */
function mayGo({ step, wait, following }: Placed, run: RunNow, at: Clock): boolean {
  const moment = momentOf(wait, run)?.toISOString();
  const next = following?.kind === "wait" ? following : undefined;
  const span = openSpan({ wait, late: step.late, next }, at.now, at.valueOf);
  if (moment === undefined || span === null || step.off === true) return false;
  const inTime = moment < span.to && (span.from === null || moment >= span.from);
  return inTime && !(step.unless ?? []).some((each) => isMet(each, run, at.now));
}

/** The time, and the settings as they stand. */
interface Clock {
  readonly now: Date;
  readonly valueOf: ValueOf;
}

/** Walks a run from the step `from`, or the flow's first. A message with no wait before it goes from the write it tells of. */
export function walk({ steps: list }: FlowDefinition, run: RunNow, at: Clock, from?: string): Walked {
  const steps = new Map(list.map((step) => [step.id, step]));
  const open: Walked["open"] = [];
  let standsAt: string | null = null;
  let messages = 0;
  let wait: Wait | null = null;
  let step = from === undefined ? list[0] : steps.get(from);
  while (step !== undefined) {
    if (step.kind === "end") return { open, standsAt, ended: standsAt === null && messages > 0 ? step.outcome : null };
    if (step.kind === "call") break;
    if (step.kind === "branch") {
      const path = step.paths.find(({ when }) => when.some((each) => isMet(each, run, at.now, CONSENTS)));
      step = steps.get(path?.next ?? step.otherwise);
      continue;
    }
    if (step.kind === "wait") {
      const moment = momentOf(step, run);
      if (moment === null) return { open, standsAt: standsAt ?? step.id, ended: null };
      const other = "events" in step.until ? undefined : step.until.if_past;
      const past = other !== undefined && run.since !== null && hadCome(step, moment, run.since, at.valueOf);
      if (!past) wait = step;
      step = steps.get(past ? other : step.next);
      continue;
    }
    if (wait !== null) {
      messages += 1;
      if (!run.done.has(step.id)) {
        standsAt ??= wait.id;
        if (mayGo({ step, wait, following: steps.get(step.next) }, run, at)) open.push({ step, wait });
      }
    }
    step = steps.get(step.next);
  }
  return { open, standsAt, ended: null };
}
