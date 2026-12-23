// The messages a flow sends in its own time: the kind each template is written as, and which go under the consent to
// launches. They are the ones a flow may be copied with, too.

import type { MessageKind } from "../config/message-kinds.ts";
import type { TemplateName } from "../config/message-templates.ts";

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
export type TimedTemplate = keyof typeof TIMED_KINDS;

export const isTimed = (template: string | undefined): template is TimedTemplate =>
  template !== undefined && Object.hasOwn(TIMED_KINDS, template);

/** Those written from no visit of the flow's own: the service to come, the credits, or the person alone. */
const FROM_NO_VISIT: ReadonlySet<MessageKind> = new Set<MessageKind>([
  "next_service_reminder",
  "credits_expiring",
  "own_patch_nudge",
]);
/** Whether a template is written from the visit its flow is about, so it goes in no flow that starts from none. */
export const needsVisit = (template: string | null): boolean =>
  template !== null && isTimed(template) && !FROM_NO_VISIT.has(TIMED_KINDS[template]);

/** The messages the launch alert's consent is asked for; a visit's is for the rest. */
export const UNDER_LAUNCHES: ReadonlySet<MessageKind> = new Set<MessageKind>([
  "fit_nudge",
  "fit_last_nudge",
  "review_request",
  "referral_nudge",
  "own_patch_nudge",
]);
