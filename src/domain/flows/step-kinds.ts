// The messages the engine sends (docs/decisions/0439-the-flow-engine.md): the kind each template of a timed step is
// written as. Several texts may be one kind, and what is once a visit or a client is once by kind, whichever text went.

import type { MessageKind } from "../../config/message-kinds.ts";
import type { TemplateName } from "../../config/message-templates.ts";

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
