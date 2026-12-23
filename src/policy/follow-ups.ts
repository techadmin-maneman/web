// What follows a visit on WhatsApp (src/domain/visits/follow-ups.ts): the check-ins after a fit or a replacement, on
// these days until ops change their flow's.

export const CHECK_IN_KEYS = ["first", "second"] as const;
/** How many days after a fit or a replacement the client is asked how it is: first, and second. */
export type CheckInDays = Readonly<Record<(typeof CHECK_IN_KEYS)[number], number>>;

/** As late as ops may set the second. */
export const CHECK_IN_DAYS_AT_MOST = 90;

export const CHECK_IN_DAYS: CheckInDays = { first: 2, second: 21 };

/** How many days after a fit its review is asked for, between the two: the `fit` flow's own wait (migrations/0314_flows.sql). */
export const REVIEW_REQUEST_DAY = 7;

/** The first check-in comes before the second. */
export const checkInConflicts = (days: CheckInDays): (readonly [string, string])[] =>
  days.first >= days.second ? [["first", "second"]] : [];

/** How long after a visit what follows it within hours may still go, its flow's wait and lateness together. */
export const FOLLOW_UP_WITHIN_HOURS = 48;
