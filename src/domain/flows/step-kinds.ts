// What a run can do (docs/decisions/0439-the-flow-engine.md): each kind of step that reaches a person behind one small
// interface, which the pass (./pass.ts) asks and starts without knowing what it is. The messages are one such kind.

import { waitsForCalls, type MessageKind } from "../../config/message-kinds.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { GOOGLE_REVIEW_LINK } from "../../config/reviews.ts";
import { NOT_CALLED } from "../../policy/calls.ts";
import { actionsAfter, isWait, type Action, type Walkable } from "../../policy/flow-walk.ts";
import { isTimed, TIMED_KINDS, UNDER_LAUNCHES, type TimedTemplate } from "../../policy/timed-messages.ts";
import { awaitingOf } from "../messages/template-rows.ts";

/** The kind of message a step sends; null for one that sends none, or whose text is neither a timed one nor ops' own. */
export function messageKindOf({ template, own }: Pick<Action, "template" | "own">): MessageKind | null {
  if (own?.copiedFrom === null) return "flow_message";
  const timed = own?.copiedFrom ?? template;
  return isTimed(timed) ? TIMED_KINDS[timed] : null;
}

/** What a step's message is once by: its kind, but by its step for ops' own, whose messages are all of one kind. */
export function onceBy(step: Pick<Action, "id" | "template" | "own">): string | null {
  const kind = messageKindOf(step);
  return kind === "flow_message" ? `${kind} ${step.id}` : kind;
}

/** That of a message `m` that went, in SQL, as `onceBy` has it. */
export const onceBySql = (m: string): string =>
  `IIF(${m}.kind = 'flow_message', ${m}.kind || ' ' || ${m}.flow_step, ${m}.kind)`;

/** Worked out once a version, as each run a pass reads asks it. */
const IN_PLACE = new WeakMap<Walkable, ReadonlyMap<string, readonly string[]>>();

/**
 * The messages that go the days before a visit, each by its step, with itself and those another path has in its place
 * after the same wait. One that goes before or after it on the same path is another message, not one in its place.
 */
export function inPlaceOf(version: Walkable): ReadonlyMap<string, readonly string[]> {
  const kept = IN_PLACE.get(version);
  if (kept !== undefined) return kept;
  const { steps } = version;
  const found = new Map<string, readonly string[]>();
  IN_PLACE.set(version, found);
  for (const wait of steps.filter(isWait)) {
    const { until } = wait;
    if (!("before" in until) || until.before !== "visit" || !("days" in until.by)) continue;
    const messages = actionsAfter(steps, wait).filter((step) => messageKindOf(step) !== null);
    const leadsTo = (from: Action, to: Action) => actionsAfter(steps, { ...wait, next: from.next }).includes(to);
    for (const step of messages) {
      const others = messages.filter((other) => !leadsTo(step, other) && !leadsTo(other, step));
      found.set(step.id, [...(found.get(step.id) ?? []), ...others.map(({ id }) => id)]);
    }
  }
  return found;
}

/** Whether a step sends a promotional message: one under the launch alert's consent, or that ops say is. */
export function isPromotional(step: Pick<Action, "template" | "own">): boolean {
  const kind = messageKindOf(step);
  return kind === "flow_message" ? step.own?.kind === "promotional" : kind !== null && UNDER_LAUNCHES.has(kind);
}

/** The message that tells of tomorrow's visit. */
export const REMINDER = "visit_reminder" satisfies MessageKind;

/** Whether a step's message tells of a visit ahead: the reminder, or ops' own words but for those that promote. */
export function tellsOfVisit(step: Pick<Action, "template" | "own">): boolean {
  const kind = messageKindOf(step);
  return kind === REMINDER || (kind === "flow_message" && !isPromotional(step));
}

const REMINDERS = Object.keys(TIMED_KINDS).filter((template) => messageKindOf({ template }) === REMINDER);
const REMINDERS_SQL = `(${REMINDERS.map((template) => `'${template}'`).join(", ")})`;

/** The same of the step `s`, a row of a version's steps, in SQL; not of one that is off. */
export const tellsOfVisitSql = (s: string): string =>
  `(${s}.value ->> '$.kind' = 'message' AND ${s}.value ->> '$.off' IS NULL AND (
     ${s}.value ->> '$.template' IN ${REMINDERS_SQL} OR EXISTS (SELECT 1 FROM flow_messages own
       WHERE own.id = ${s}.value ->> '$.template'
         AND (own.copied_from IN ${REMINDERS_SQL} OR (own.copied_from IS NULL AND own.kind <> 'promotional')))))`;

/** Whether and how a person can be reached now, asked before every step that reaches one. */
interface Reach {
  readonly erased: boolean;
  readonly hasNumber: boolean;
  readonly askedNot: boolean;
  /** Whether no STOP of a call stands. */
  readonly mayBeCalled: boolean;
  /** Whether a call of ours to them, not read yet, may hold a wish that we stop. */
  readonly heldByCall: boolean;
  /** Whether the run is about a visit that stands and is still to come. */
  readonly visitAhead: boolean;
  /** Whether ops' own about their visits goes to them, by what the run is about (../privacy/own-visit-messages.ts). */
  readonly hearsOfVisits: boolean;
  /** Whether they said no to messages about their visits, which alone stops one of the code's. */
  readonly saidNoToVisits: boolean;
  /** Whether a stop said on a call stands over both, but for what is about a visit booked. */
  readonly stoppedOnCall: boolean;
  /** Their latest word on news of launches. */
  readonly agreedToLaunches: boolean;
  /** Whether the reminder hour has come where they are. */
  readonly hourCame: boolean;
  /** Whether it comes there only once the day's promotional messages are over (src/policy/promotion-times.ts). */
  readonly hourTooLate: boolean;
}

/** Whether a step goes now, is looked at again at the next pass, or is let go. */
type Answer = "goes" | "held" | "not";

/** What a step came to at once, with the message it writes; or that it waits for a result, by the step's `longest`. */
type Started = { readonly result: string; readonly message: MessageKind | null } | "waits";

export interface StepKind {
  readonly ask: (step: Action, reach: Reach) => Answer | Promise<Answer>;
  readonly start: (step: Action, answer: Exclude<Answer, "held">) => Started;
  /** Reaches the person, for a step that waits: called once a step, by the pass whose row of it was written. */
  readonly begun?: (begun: { readonly runId: string; readonly step: string; readonly madeId: string }) => Promise<void>;
}

/**
 * A call. It waits for its result, and is placed by its own job (../calls/placing-calls.ts), which keeps its hours; one
 * who may not be called as they come to it was not called, and no call is kept.
 */
export const callStep: StepKind = {
  ask: (_, { erased, hasNumber, askedNot, mayBeCalled }) =>
    !erased && hasNumber && !askedNot && mayBeCalled ? "goes" : "not",
  start: (_, answer) => (answer === "goes" ? "waits" : { result: NOT_CALLED, message: null }),
};

/** What a step comes to that was never begun, as its time was over: one that waits for a result is a call. */
export const passedAs = ({ longest }: Action): string => (longest === undefined ? "not_sent" : NOT_CALLED);

/** The messages not written while WhatsApp has yet to approve them. Every other is, and goes once it has. */
const HELD_FOR_APPROVAL = [
  "consultation_soon_v1",
  "fit_nudge_v1",
  "fit_last_nudge_v1",
  "review_request_v1",
  "referral_nudge_v1",
] as const satisfies readonly TimedTemplate[];
const isHeldForApproval = (template: TimedTemplate): boolean =>
  (HELD_FOR_APPROVAL as readonly TimedTemplate[]).includes(template);

/** What stands in the way of a message whoever it is to, as a test may give it. */
export interface Held {
  readonly awaiting?: ReadonlySet<TemplateName>;
  readonly reviewLink?: string | null;
}

/** What a step's message is, where ops wrote it, as src/config/message-kinds.ts asks. */
export const ownWordsOf = ({ own }: Pick<Action, "own">, { visitAhead }: Pick<Reach, "visitAhead">) =>
  own === undefined ? null : { kind: own.kind, visitAhead };

/**
 * Whether they agreed to a message: by whether it promotes. One of ops' own that does stops at a STOP too, and one that
 * `waits` for calls, as it is about no visit booked, at a stop said on a call.
 */
function agreesTo(step: Action, reach: Reach, waits: boolean): boolean {
  if (!isPromotional(step)) {
    const hears = step.own === undefined ? !reach.saidNoToVisits : reach.hearsOfVisits;
    return hears && !(waits && reach.stoppedOnCall);
  }
  return reach.agreedToLaunches && !(step.own?.copiedFrom === null && reach.askedNot);
}

/**
 * A message. Its row is written without consent or a number too, and the consumer skips it: the client's app is told by
 * that row, and what is once a client counts it. A wish not to be contacted takes back both consents, so
 * it stops what tells of their visits too, until they agree anew. A call that may hold that wish, and that nobody has
 * read, holds less: what is about a visit booked goes (src/config/message-kinds.ts).
 */
export function messageStep(db: D1Database, held: Held = {}): StepKind {
  const { reviewLink = GOOGLE_REVIEW_LINK } = held;
  let awaited: Promise<ReadonlySet<TemplateName>> | undefined;
  const awaiting = () =>
    (awaited ??= held.awaiting === undefined ? awaitingOf(db, HELD_FOR_APPROVAL) : Promise.resolve(held.awaiting));
  return {
    ask: async (step, reach) => {
      const { own } = step;
      const kind = messageKindOf(step);
      if (kind === null || own?.hasWords === false) return "held";
      if (step.goes !== "any_time" && !reach.hourCame) return "held";
      const template = own === undefined ? step.template : own.copiedFrom;
      if (template === "review_request_v1" && reviewLink === null) return "held";
      // A copy has words of its own, so it waits for no approval of the first's.
      if (own === undefined && isTimed(step.template) && isHeldForApproval(step.template)) {
        if ((await awaiting()).has(step.template)) return "held";
      }
      const waits = waitsForCalls(kind, ownWordsOf(step, reach));
      if (!agreesTo(step, reach, waits) || !reach.hasNumber || reach.erased) return "not";
      return reach.heldByCall && waits ? "held" : "goes";
    },
    start: (step, answer) => ({ result: answer === "goes" ? "sent" : "not_sent", message: messageKindOf(step) }),
  };
}
