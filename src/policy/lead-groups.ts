// The seven cohorts of people who reached us and have not booked (docs/decisions/0391-cohorts-before-a-booking.md),
// as Growth › Cohorts lists them. Each person is in one, the furthest they got.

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

/** A cohort's name, as an SQL expression over the column holding its ID. */
export const leadGroupNameSql = (column: string): string =>
  `CASE ${column} ${LEAD_GROUPS.map((group) => `WHEN '${group.id}' THEN '${group.name}'`).join(" ")} END`;

/**
 * How many days a person stays in their cohort after leaving us their details, or last writing, until ops say otherwise
 * in Settings › Growth › Cohorts (`lead_group_days`, ./ops-settings-clients.ts).
 */
export const LEAD_GROUP_DAYS = 30;
