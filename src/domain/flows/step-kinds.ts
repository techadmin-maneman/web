// What a run can do (docs/decisions/0439-the-flow-engine.md): each kind of step that reaches a person behind one small
// interface, which the pass (./pass.ts) asks and starts without knowing what it is. The messages are one such kind.

import type { MessageKind } from "../../config/message-kinds.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { GOOGLE_REVIEW_LINK } from "../../config/reviews.ts";
import type { Action } from "../../policy/flow-walk.ts";
import { PROMOTIONAL_STEPS } from "../messages/promotions.ts";
import { awaitingOf } from "../messages/template-rows.ts";

/**
 * The kind each template of a timed step is written as. Several texts may be one kind, and what is once a visit or a
 * client is once by kind, whichever text went.
 */
export const TIMED_KINDS = {
  own_patch_reminder_v1: "visit_reminder",
  visit_reminder_questions_v1: "visit_reminder",
  visit_reminder_v1: "visit_reminder",
  consultation_soon_v1: "consultation_soon",
  consultation_follow_up_v3: "consultation_follow_up",
  fit_nudge_v1: "fit_nudge",
  fit_last_nudge_v1: "fit_last_nudge",
  fit_aftercare_v4: "fit_aftercare",
  first_check_in_v1: "first_check_in",
  review_request_v1: "review_request",
  second_check_in_v3: "second_check_in",
  referral_nudge_v1: "referral_nudge",
  own_patch_nudge_v1: "own_patch_nudge",
  own_patch_care_v1: "own_patch_care",
  next_visit_due_v1: "next_service_reminder",
  next_visit_overdue_v1: "next_service_reminder",
  credits_expiring_v2: "credits_expiring",
} as const satisfies Partial<Record<TemplateName, MessageKind>>;
type TimedTemplate = keyof typeof TIMED_KINDS;

const isTimed = (template: string | undefined): template is TimedTemplate =>
  template !== undefined && Object.hasOwn(TIMED_KINDS, template);

/** The kind of message a step sends; null for one that sends none, or whose text is no timed one. */
export const messageKindOf = (step: Pick<Action, "template">): MessageKind | null =>
  isTimed(step.template) ? TIMED_KINDS[step.template] : null;

/** Whether a step sends a promotional message: under the launch alert's consent, a visit's being for the rest. */
export function isPromotional(step: Pick<Action, "template">): boolean {
  const kind = messageKindOf(step);
  return kind !== null && PROMOTIONAL_STEPS.has(kind);
}

/** Whether and how a person can be reached now, asked before every step that reaches one. */
interface Reach {
  readonly erased: boolean;
  readonly hasNumber: boolean;
  readonly askedNot: boolean;
  /** Whether no STOP of a call stands. */
  readonly mayBeCalled: boolean;
  /** Their latest word on WhatsApp about their visits, and about launches. */
  readonly agreedToVisits: boolean;
  readonly agreedToLaunches: boolean;
  /** Whether the reminder hour has come where they are. */
  readonly hourCame: boolean;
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
 * who may not be called has it failed, and no call is kept.
 */
export const callStep: StepKind = {
  ask: (_, { erased, hasNumber, askedNot, mayBeCalled }) =>
    !erased && hasNumber && !askedNot && mayBeCalled ? "goes" : "not",
  start: (_, answer) => (answer === "goes" ? "waits" : { result: "failed", message: null }),
};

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

/**
 * A message. Its row is written without consent or a number too, and the consumer skips it: the client's app is told by
 * that row, and what is once a client counts it. One who asked not to be contacted is still told of their visits; the
 * messages they are not sent say so in their own flow.
 */
export function messageStep(db: D1Database, held: Held = {}): StepKind {
  const { reviewLink = GOOGLE_REVIEW_LINK } = held;
  let awaited: Promise<ReadonlySet<TemplateName>> | undefined;
  const awaiting = () =>
    (awaited ??= held.awaiting === undefined ? awaitingOf(db, HELD_FOR_APPROVAL) : Promise.resolve(held.awaiting));
  return {
    ask: async (step, reach) => {
      const { template } = step;
      if (!isTimed(template)) return "held";
      if (step.goes !== "any_time" && !reach.hourCame) return "held";
      if (template === "review_request_v1" && reviewLink === null) return "held";
      if (isHeldForApproval(template) && (await awaiting()).has(template)) return "held";
      const agreed = isPromotional(step) ? reach.agreedToLaunches : reach.agreedToVisits;
      return agreed && reach.hasNumber && !reach.erased ? "goes" : "not";
    },
    start: (step, answer) => ({ result: answer === "goes" ? "sent" : "not_sent", message: messageKindOf(step) }),
  };
}
