// The one rule for a message about a client's own visit, booking or order
// (docs/decisions/0478-told-of-their-own-visit.md): it goes unless they have said no. A no is a yes taken back, a no said to
// us, a STOP, or an ask not to be contacted; no answer is not one. Whatever sends, skips or shows such a message asks here.

import { statusNotIn, VISIT_CALLED_OFF } from "../../config/statuses.ts";
import { askedNotSql, cameBackSinceSql } from "../../lib/asked-not.ts";
import { FLOW_EVENTS } from "../../policy/flows.ts";
import { startsAboutVisit } from "../../policy/flow-words.ts";
import { latestConsentSql } from "./consents.ts";

const VISIT_STARTS = FLOW_EVENTS.filter(startsAboutVisit)
  .map((event) => `'${event}'`)
  .join(", ");

/** That a stop of theirs stands which left no answer about their visits, as one said on a call does. */
const stopStandsSql = (person: string): string => `EXISTS (SELECT 1 FROM call_stops stop
  WHERE stop.person_id = ${person} AND NOT ${cameBackSinceSql(person, "stop.at")})`;

/**
 * That the person whose ID `person` is said no to messages about their own visits, as SQL. Their latest word decides; where
 * they never gave one, an ask not to be contacted or a stop does.
 */
export const saidNoToVisitsSql = (person: string): string =>
  `(CASE ${latestConsentSql(person, "whatsapp_visits")} WHEN 1 THEN 0 WHEN 0 THEN 1
    ELSE ${askedNotSql(person)} OR ${stopStandsSql(person)} END)`;

/** That the person has something with us: a visit that stands or was done, a booking, or a hair patch being made. */
export const hasTheirOwnSql = (person: string): string => `(EXISTS (SELECT 1 FROM appointments own
    WHERE own.person_id = ${person} AND own.deleted_at IS NULL AND ${statusNotIn("own.status", VISIT_CALLED_OFF)})
  OR EXISTS (SELECT 1 FROM slot_holds own
    WHERE own.person_id = ${person} AND own.confirmed_at IS NOT NULL AND own.state <> 'released')
  OR EXISTS (SELECT 1 FROM custom_orders own
    WHERE own.person_id = ${person} AND own.state <> 'cancelled' AND own.refunded_at IS NULL)
  OR EXISTS (SELECT 1 FROM made_to_order_asks own WHERE own.person_id = ${person} AND own.settled_at IS NULL))`;

/**
 * That the person hears about what is theirs, as SQL, for a message that names no visit of its own: they said yes, or have
 * something with us and never said no. It keeps out a lead with no visit, and a number only typed on the site.
 */
export const hearsOfTheirOwnSql = (person: string): string =>
  `(${latestConsentSql(person, "whatsapp_visits")} IS 1 OR (NOT ${saidNoToVisitsSql(person)} AND ${hasTheirOwnSql(person)}))`;

/**
 * The same for the flow run `r` of the person `person`: one about a visit names it, so it goes unless they said no; one
 * about the person asks for something of theirs too.
 */
export const hearsOfRunSql = (r: string, person: string): string =>
  `(CASE WHEN ${r}.subject_kind = 'appointment' AND ${r}.event IN (${VISIT_STARTS})
    THEN NOT ${saidNoToVisitsSql(person)} ELSE ${hearsOfTheirOwnSql(person)} END)`;

const isSo = async (db: D1Database, rule: string, personId: string): Promise<boolean> =>
  (await db.prepare(`SELECT 1 WHERE ${rule}`).bind(personId).first()) !== null;

/** Whether they said no to messages about their own visits. */
export const saidNoToVisits = (db: D1Database, personId: string): Promise<boolean> =>
  isSo(db, saidNoToVisitsSql("?1"), personId);

/** Whether they hear about what is theirs, of a message that names no visit of its own. */
export const hearsOfTheirOwn = (db: D1Database, personId: string): Promise<boolean> =>
  isSo(db, hearsOfTheirOwnSql("?1"), personId);
