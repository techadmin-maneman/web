// The people behind one of the Marketing page's counts (docs/decisions/0425-the-marketing-page.md): those
// ./marketing.ts counts under a row, placed by the same rule, listed as Growth's Cohorts list them.

import type { LeadStep } from "../../policy/leads.ts";
import { COHORT_PERSON, type CohortPersonRow } from "../leads/cohort-person.ts";
import { cohortStatusSql } from "../leads/cohort-status.ts";
import { bookedSql } from "../leads/lead-groups.ts";
import { stepSql } from "../leads/lead-steps.ts";
import { namesOf, peopleIn, placer, type Days, type Person } from "./marketing.ts";

/** A count a row of the table shows that opens to its people. */
export type PeopleStep = "leads" | "booked" | "done" | "fits";

export interface MarketingPerson extends CohortPersonRow {
  readonly step: LeadStep;
}

const IN_STEP: Readonly<Record<PeopleStep, (person: Person) => boolean>> = {
  leads: () => true,
  booked: (person) => person.booked === 1,
  done: (person) => person.done === 1,
  fits: (person) => person.fit === 1,
};

const STATUS = cohortStatusSql({ booked: bookedSql("client.id"), since: "''" });

/** The people of ?1, a JSON list of IDs, as Cohorts lists them. */
const LISTED_PEOPLE = `SELECT ${COHORT_PERSON}, ${STATUS} AS status, ${stepSql("client.id", "pa.lost_reason")} AS step
  FROM people client LEFT JOIN person_attribution pa ON pa.person_id = client.id
  WHERE client.id IN (SELECT value FROM json_each(?1)) AND client.erased_at IS NULL
  ORDER BY joined_at DESC, client.name, client.id`;

/**
 * The people behind one of a row's counts in the days: `path` is the row's ID and those above it, the channel first, so
 * that each person is under exactly the row whose count holds them.
 */
export async function marketingPeople(
  db: D1Database,
  asked: {
    readonly days: Days;
    readonly path: readonly string[];
    readonly step: PeopleStep;
  },
): Promise<readonly MarketingPerson[]> {
  const [people, names] = await Promise.all([peopleIn(db, asked.days), namesOf(db)]);
  const placeOf = placer(names);
  const ids = people
    .filter((person) => {
      const { path } = placeOf(person);
      return IN_STEP[asked.step](person) && asked.path.every((id, depth) => path[depth] === id);
    })
    .map((person) => person.person_id);
  if (ids.length === 0) return [];
  const { results } = await db.prepare(LISTED_PEOPLE).bind(JSON.stringify(ids)).all<MarketingPerson>();
  return results;
}
