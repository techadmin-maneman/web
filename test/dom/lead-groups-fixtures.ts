// GET /api/lead-groups as the API answers it: all seven cohorts of people who have not booked yet, in the page's order,
// an empty one too (src/domain/leads/lead-groups.ts).

import { LEAD_GROUP_IDS, type LeadGroupId } from "../../src/policy/lead-groups.ts";

interface Figures {
  readonly leads: number;
  readonly joined_today: number;
  readonly newest_at: string | null;
}

/** Each cohort with the figures given for it, the rest with no one in them. */
export const leadGroups = (given: Readonly<Partial<Record<LeadGroupId, Figures>>> = {}) => ({
  groups: LEAD_GROUP_IDS.map((id) => ({ id, ...(given[id] ?? { leads: 0, joined_today: 0, newest_at: null }) })),
});
