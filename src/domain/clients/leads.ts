// Who is a lead, and who in Growth has them, in SQL (docs/decisions/0413-leads-for-growth.md): anyone who reached us, is
// not marked not a client, and has never been fitted. The Growth team are the active staff holding a Growth role, given
// nationally (src/policy/roles.ts GROWTH_ROLES). Where a lead stands is ../leads/lead-steps.ts's.

import { GROWTH_ROLES } from "../../policy/roles.ts";
import { fittedSql } from "./fitted.ts";
import { notAClientSql } from "./not-a-client.ts";

/** That the person `alias` names is a lead: on record, not marked not a client, and never fitted. */
export const leadSql = (alias: string): string =>
  `(${alias}.erased_at IS NULL AND NOT ${notAClientSql(alias)} AND NOT ${fittedSql(`${alias}.id`)})`;

/**
 * That the person whose ID `person` is asked us not to contact them, and has not agreed to it since, which makes them
 * contactable.
 */
export const askedNotSql = (person: string): string => `EXISTS (SELECT 1 FROM person_attribution asked JOIN people asker
  ON asker.id = asked.person_id WHERE asked.person_id = ${person} AND asked.lost_no_contact = 1 AND asker.contactable = 0)`;

/** Whether the person asked so, and it stands. */
export const askedNot = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 WHERE ${askedNotSql("?1")}`)
    .bind(personId)
    .first()) !== null;

/** Whether the person is a lead. */
export const isLead = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 FROM people p WHERE p.id = ?1 AND ${leadSql("p")}`)
    .bind(personId)
    .first()) !== null;

/** That the person at `email` is on the Growth team: holds a Growth role, given nationally. */
export const onGrowthTeam = (email: string): string =>
  `EXISTS (SELECT 1 FROM staff_roles growth WHERE growth.email = ${email} AND growth.geography = 'national'
     AND (growth.role IN (${GROWTH_ROLES.map((role) => `'${role}'`).join(", ")}) OR EXISTS (SELECT 1 FROM role_levels l
       WHERE l.role_id = growth.role AND l.area = 'growth' AND l.level IN ('act', 'manage'))))`;

/** That there is a Growth team at all. */
export const GROWTH_IS_STAFFED = `EXISTS (SELECT 1 FROM staff s WHERE s.active = 1 AND ${onGrowthTeam("s.email")})`;

/** That the person whose ID `person` is is a lead somebody in Growth has, who answers their chat and their calls. */
export const growthHasSql = (person: string): string => `EXISTS (SELECT 1 FROM lead_owners had JOIN people held
  ON held.id = had.person_id WHERE had.person_id = ${person} AND had.email IS NOT NULL AND ${leadSql("held")})`;
