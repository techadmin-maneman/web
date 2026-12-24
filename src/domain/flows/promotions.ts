// The flows' promotional messages: those WhatsApp files as marketing, sent under the launch alert's consent
// (src/config/message-templates.ts, `STOP_LINKS`), and those ops wrote and say are. A cohort's message is Growth's own,
// and no flow's.

import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { isTimed, TIMED_KINDS, UNDER_LAUNCHES } from "../../policy/timed-messages.ts";
import { versionOf } from "./run-places.ts";

/** Those a flow's step sends, with the one that goes at once, whatever went before it. */
const PROMOTIONAL = [...UNDER_LAUNCHES, "own_patch_welcome"].map((kind) => `'${kind}'`).join(", ");

/** Whether a message of the code's, by its template, is one of those. */
export const isPromotion = (template: string): boolean =>
  template === "own_patch_welcome_v1" || (isTimed(template) && UNDER_LAUNCHES.has(TIMED_KINDS[template]));

/** Whether the message `m` is one ops wrote that is promotional, by what the step that sent it names. */
const isOwnPromotionSql = (m: string): string =>
  `(${m}.kind = 'flow_message' AND EXISTS (SELECT 1 FROM flow_runs own_run
     JOIN flow_versions own_version ON own_version.flow_id = own_run.flow_id AND own_version.version = ${versionOf("own_run")}
     JOIN json_each(own_version.definition, '$.steps') own_step ON own_step.value ->> '$.id' = ${m}.flow_step
     JOIN flow_messages own ON own.id = own_step.value ->> '$.template'
     WHERE own_run.id = ${m}.flow_run_id AND own.kind = 'promotional'))`;

/** Whether the message `m` is promotional, the code's or one ops wrote. */
export const isPromotionSql = (m: string): string => `(${m}.kind IN (${PROMOTIONAL}) OR ${isOwnPromotionSql(m)})`;

/** Since when a promotional message counts towards the day's: midnight in India. */
export const promotionsSince = (now: Date): string => indiaInstant(indiaDate(now), "00:00").toISOString();

/**
 * How many of them went to `person` from `since` on, or wait to since the day before, each a piece of the SQL around it.
 * One stuck for longer holds back none that is due days after it.
 */
export const promotionsSql = (person: string, since: string): string =>
  `(SELECT COUNT(*) FROM outbound_messages promo INDEXED BY outbound_messages_by_person WHERE promo.person_id = ${person}
     AND promo.state NOT IN ('skipped', 'failed')
     AND (COALESCE(promo.sent_at, promo.created_at) >= ${since}
       OR (promo.state = 'queued' AND COALESCE(promo.queued_at, promo.created_at) >= strftime('%Y-%m-%dT%H:%M:%fZ', ${since}, '-1 day'))) AND ${isPromotionSql("promo")})`;

/** How many of those wait from before `since`: each may yet be refused, and then takes no place of the day's. */
export const promotionsWaitingSql = (person: string, since: string): string =>
  `(SELECT COUNT(*) FROM outbound_messages promo INDEXED BY outbound_messages_by_person WHERE promo.person_id = ${person}
     AND promo.state = 'queued' AND promo.created_at < ${since}
     AND COALESCE(promo.queued_at, promo.created_at) >= strftime('%Y-%m-%dT%H:%M:%fZ', ${since}, '-1 day')
     AND ${isPromotionSql("promo")})`;
