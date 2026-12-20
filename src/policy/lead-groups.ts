// The seven cohorts of people who reached us (docs/decisions/0391-cohorts-before-a-booking.md), as Growth › Cohorts
// lists them, and where each person in one stands. Each person is in one, the furthest they got.

/** Each cohort, in the order the page lists them, by its name there, in Activity and in a client's copy of their data. */
export const LEAD_GROUPS = [
  { id: "times", name: "Saw the times, picked none" },
  { id: "pincode", name: "Stopped at the pincode" },
  { id: "code", name: "Stopped at the WhatsApp code" },
  { id: "outside", name: "Outside our area" },
  { id: "look", name: "Tried a look" },
  { id: "wrote", name: "Wrote on WhatsApp" },
  { id: "met", name: "Met or called" },
] as const;

export type LeadGroupId = (typeof LEAD_GROUPS)[number]["id"];

export const LEAD_GROUP_IDS = LEAD_GROUPS.map((group) => group.id);

/** The cohorts Growth may message: all but the people we do not go to yet, whom a message to book would mislead. */
export const MESSAGED_LEAD_GROUPS = LEAD_GROUP_IDS.filter((id) => id !== "outside");

export type MessagedLeadGroupId = (typeof MESSAGED_LEAD_GROUPS)[number];

export const leadGroupNamed = (id: LeadGroupId): string => LEAD_GROUPS.find((group) => group.id === id)?.name ?? id;

/** The list across the cohorts, of everyone nobody has contacted, which a message or a call list may be for too. */
export const NOT_CONTACTED = "not_contacted";

/** The name of a cohort, or of the list across them, as an SQL expression over the column holding its ID. */
export const leadGroupNameSql = (column: string): string =>
  `CASE ${column} ${[...LEAD_GROUPS, { id: NOT_CONTACTED, name: "Not contacted" }]
    .map((group) => `WHEN '${group.id}' THEN '${group.name}'`)
    .join(" ")} END`;

/**
 * Where someone in a cohort stands, in the order its bar draws them: booked; contacted, by a call, a meeting, one of us
 * writing or a cohort's message; not contacted; not to be contacted, as nothing reaches them; or marked lost.
 */
export const COHORT_STATUSES = ["booked", "contacted", "not_contacted", "dont_contact", "lost"] as const;
export type CohortStatus = (typeof COHORT_STATUSES)[number];

/** Those a cohort's message or call list may be for. */
export const REACHED_STATUSES = ["not_contacted", "contacted"] as const satisfies readonly CohortStatus[];
export type ReachedStatus = (typeof REACHED_STATUSES)[number];

/**
 * The first whole day in India that how far each lead got, and each contact with them, was kept: before it, a cohort's
 * own figures would be wrong.
 */
export const STEPS_KEPT_FROM = "2026-12-16";
