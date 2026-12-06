// The milestones from our own records that PostHog hears of (docs/posthog/DESIGN.md): a client's way through booking,
// fitting, paying and coming back, and Growth's messages to a cohort, each recorded beside the write that brings it about
// (src/domain/attribution/usage-events.ts), as migrations/0261_usage_events_cohort_message.sql allows them.

export const SERVER_USAGE_EVENTS = [
  "consultation_booked",
  "consultation_done",
  "fit_booked",
  "fit_done",
  "first_fit_paid",
  "service_paid",
  "refunded",
  "visit_missed",
  "issue_raised",
  "cohort_message_sent",
] as const;

export type ServerUsageEvent = (typeof SERVER_USAGE_EVENTS)[number];
