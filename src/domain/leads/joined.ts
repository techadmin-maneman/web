// The day someone joined: when they first reached us, as the Leads list and the cohorts both count it
// (docs/decisions/0423-cohorts-by-the-day-they-joined.md).

/** When the person `alias` names first reached us, in SQL: their first lead, else when we first had their details. */
export const joinedSql = (alias: string): string =>
  `COALESCE((SELECT MIN(j.created_at) FROM leads j WHERE j.person_id = ${alias}.id), ${alias}.created_at)`;

/**
 * That they joined within two instants, in SQL over the parameters holding them (instantsOf, src/lib/india-time.ts): the
 * second is the midnight after the last day, and a null one leaves that end open.
 */
export const joinedWithinSql = (alias: string, since: string, until: string): string =>
  `((${since} IS NULL OR ${joinedSql(alias)} >= ${since}) AND (${until} IS NULL OR ${joinedSql(alias)} < ${until}))`;
