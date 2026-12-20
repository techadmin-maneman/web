import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";

/**
 * A service of a patch we did not supply, which fits nobody (docs/decisions/0406-service-your-own-patch.md). An old
 * visit's tier is null, so it is compared with IS.
 */
const ownPatch = (visit: string): string => `(${visit}.type = 'service' AND ${visit}.tier IS '${OWN_PATCH_TIER}')`;
const OWN_PATCH = ownPatch("a");

/** Whether the visit `visit` names, done, means its client has been fitted: a first fit, or any visit after one. As SQL. */
export const fitsSql = (visit: string): string => `${visit}.deleted_at IS NULL
  AND ${visit}.window_start IS NOT NULL AND ${visit}.window_end IS NOT NULL AND ${visit}.status = 'completed'
  AND ${visit}.type IN ('first_fit', 'service', 'replacement') AND NOT ${ownPatch(visit)}`;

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
