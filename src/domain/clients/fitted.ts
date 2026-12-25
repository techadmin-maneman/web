import { statusNotIn, VISIT_CALLED_OFF } from "../../config/statuses.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";

/**
 * A service of a patch we did not supply, which fits nobody (docs/decisions/0406-service-your-own-patch.md). An old
 * visit's tier is null, so it is compared with IS.
 */
const ownPatch = (visit: string): string => `(${visit}.type = 'service' AND ${visit}.tier IS '${OWN_PATCH_TIER}')`;
const OWN_PATCH = ownPatch("a");

/**
 * Whether the visit `visit` names, done, makes its client an existing customer: a first fit, a service of any patch, or a
 * replacement. A consultation and fit in one visit closed with neither a decision nor a piece recorded fitted nobody that
 * we know of, so it does not. As SQL.
 */
export const servesSql = (visit: string): string => `${visit}.deleted_at IS NULL
  AND ${visit}.window_start IS NOT NULL AND ${visit}.window_end IS NOT NULL AND ${visit}.status = 'completed'
  AND ${visit}.type IN ('first_fit', 'service', 'replacement')
  AND NOT (${visit}.one_visit IS 'booked'
    AND NOT EXISTS (SELECT 1 FROM pieces undecided
      WHERE undecided.person_id = ${visit}.person_id AND undecided.appointment_id = ${visit}.id))`;

/** Whether the visit `visit` names, done, means its client has been fitted: a first fit, or any visit after one. As SQL. */
export const fitsSql = (visit: string): string => `${servesSql(visit)} AND NOT ${ownPatch(visit)}`;

/** Whether the visit `visit` names is a service of a patch we did not supply, done. As SQL. */
export const servicedSql = (visit: string): string => `${servesSql(visit)} AND ${ownPatch(visit)}`;

/** Whether the person `person` names is an existing customer: fitted, or their own patch serviced, by us. As SQL. */
export const servedSql = (person: string): string => `EXISTS (SELECT 1 FROM appointments a
  WHERE a.person_id = ${person} AND ${servesSql("a")})`;

/** Whether the client `person` names has been fitted: a first fit, or any visit after one, has been done. As SQL. */
export const fittedSql = (person: string): string => `EXISTS (SELECT 1 FROM appointments a
  WHERE a.person_id = ${person} AND ${fitsSql("a")})`;

/** Whether the client ?1 has been fitted. */
export const FITTED = fittedSql("?1");

/** That a visit of the client ?1 is done, any of these kinds, as SQL. */
const DONE = `SELECT 1 FROM appointments a
  WHERE a.person_id = ?1 AND a.deleted_at IS NULL
  AND a.window_start IS NOT NULL AND a.window_end IS NOT NULL AND a.status = 'completed'
  AND a.type IN ('consultation', 'first_fit', 'service', 'replacement')`;

/** Whether the client ?1 may refer: a consultation, a service of any patch, or a first fit or later visit, has been done. */
export const REFERS = `EXISTS (${DONE})`;

/**
 * Whether the client ?1 is given prices (docs/decisions/0361-prices-after-the-consultation.md): once a consultation or a
 * later visit is done, a service of a patch we did not supply being neither, or, in a one visit still under way, once
 * the technician has sent the hair system chosen, whose price is then on Home.
 */
export const CONSULTED = `(EXISTS (${DONE} AND NOT ${OWN_PATCH}) OR EXISTS (SELECT 1 FROM fit_approvals f JOIN appointments a ON a.id = f.appointment_id
  WHERE a.person_id = ?1 AND a.deleted_at IS NULL))`;

/**
 * India's day another brand's hair patch falls due to be replaced, the first of its month, for a person `person` whose
 * own we have serviced: our first fit then follows as a replacement does. Null for one we fitted. As SQL.
 */
export const theirsDueOnSql = (
  person: string,
): string => `(SELECT theirs.ends_month || '-01' FROM current_patches theirs
  WHERE theirs.person_id = ${person} AND theirs.replaced_at IS NULL AND theirs.kind <> 'none'
    AND theirs.ends_month IS NOT NULL AND ${servedSql(person)} AND NOT ${fittedSql(person)})`;

/** Whether the person has had a visit booked since an instant, or finished since, that was not called off. */
export const hasVisitSince = async (db: D1Database, personId: string, since: string): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 FROM appointments a WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND ${statusNotIn("a.status", VISIT_CALLED_OFF)}
         AND (COALESCE(a.first_seen_at, a.synced_at) > ?2 OR (a.status = 'completed'
           AND COALESCE((SELECT MAX(o.ended_at) FROM visit_outcomes o WHERE o.appointment_id = a.id), a.window_start) > ?2)) LIMIT 1`,
    )
    .bind(personId, since)
    .first()) !== null;
