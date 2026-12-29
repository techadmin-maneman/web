// What a flow ops made may ask of whoever is in it, or is about to be (docs/decisions/0436-flows-as-data.md): as SQL over `r`, a
// run or a start of one, `p`, its person, and `a`, the visit it is about, where it is about one.

import { statusIn, statusNotIn, VISIT_CALLED_OFF, VISIT_LIVE } from "../../config/statuses.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { SqlValue } from "../../lib/sql.ts";
import type { MadeFact } from "../../policy/flow-starts.ts";
import { STARTS_OF_STANDING } from "../../policy/flow-words.ts";
import type { FLOW_AUDIENCE, OnlyFor } from "../../policy/flows.ts";
import { peopleOnLinkSql } from "../attribution/person-link.ts";
import { paidNotBooked } from "../booking/hold-stages.ts";
import { stageSql } from "../clients/client-stage.ts";
import { hasHairQuestionsSql } from "../clients/hair-profiles.ts";
import { wearsTheirOwnSql } from "../clients/own-patch-list.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { hearsOfRunSql } from "../privacy/own-visit-messages.ts";
import { onOrderSql } from "../visits/nudges.ts";
import { firstOwnPatchSql, ownPatchWelcomedSql, visitBookedOrServicedSql } from "../visits/own-patch-messages.ts";
import { IS_SECOND_SERVICE } from "./after-visit.ts";
import { CREDITS_USED } from "./credits-ending.ts";
import { overdueSql } from "./next-service.ts";
import type { Bind } from "./open-runs.ts";
import type { Pass } from "./pass.ts";
import { A_DEMO } from "./visit-day.ts";

/** The visit a run is about: its own, or the one a payment or a refund was for. */
export const VISIT_JOIN = `LEFT JOIN appointments a ON a.deleted_at IS NULL AND a.id = CASE r.subject_kind
    WHEN 'appointment' THEN r.subject_id
    WHEN 'payment' THEN (SELECT paid.appointment_id FROM payments paid WHERE paid.id = r.subject_id)
    WHEN 'refund' THEN (SELECT paid.appointment_id FROM refunds back JOIN payments paid ON paid.id = back.payment_id
      WHERE back.id = r.subject_id) END`;

/** Whether another visit took the place of the visit `a`, as a late move makes: called off, though its client has the new one. */
const isReplacedSql = (a: string): string =>
  `EXISTS (SELECT 1 FROM visit_changes c WHERE c.appointment_id = ${a}.id AND c.kind = 'replaced')`;

/** Whether what started the run `r` is about a visit that stood then. */
export const isOfStandingSql = (r: string): string => `${r}.event IN ('${STARTS_OF_STANDING.join("', '")}')`;

/** Whether the run `r` is about a visit that another took the place of: it has nothing more to say or ask. */
export const isOfReplacedSql = (r: string): string =>
  `(${isOfStandingSql(r)} AND ${r}.subject_kind = 'appointment'
    AND EXISTS (SELECT 1 FROM visit_changes c WHERE c.appointment_id = ${r}.subject_id AND c.kind = 'replaced'))`;

/** Another visit of theirs, `o`: still to happen, after the one the run is about, or booked since the run started. */
const anotherVisit = (which: string): string =>
  `EXISTS (SELECT 1 FROM appointments o WHERE o.person_id = r.person_id AND o.id IS NOT a.id AND o.deleted_at IS NULL
     AND ${which} AND (${statusIn("o.status", VISIT_LIVE)} OR o.window_start > a.window_start OR o.first_seen_at > r.moment_at))`;
const STANDS = statusNotIn("o.status", VISIT_CALLED_OFF);

export const madeFacts = ({ now }: Pick<Pass, "now">): Readonly<Record<MadeFact, string>> => ({
  agreed_to_launches: `COALESCE(${latestConsentSql("p.id", "whatsapp_launches")}, 0) = 1`,
  agreed_to_visits: hearsOfRunSql("r", "p.id"),
  booked_since: `(${anotherVisit(STANDS)}
    OR EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = r.person_id AND ${paidNotBooked("h")}))`,
  fit_booked: anotherVisit(`o.type = 'first_fit' AND ${STANDS}`),
  fit_was_booked: anotherVisit("o.type = 'first_fit'"),
  visit_booked_or_own_service_done: visitBookedOrServicedSql("p.id"),
  on_order: onOrderSql("p.id"),
  own_patch: wearsTheirOwnSql("p.id"),
  own_patch_welcomed: ownPatchWelcomedSql("p.id"),
  questions_left: hasHairQuestionsSql("p.id"),
  person_lost: "EXISTS (SELECT 1 FROM person_attribution pa WHERE pa.person_id = p.id AND pa.lost_reason IS NOT NULL)",
  review_asked: "EXISTS (SELECT 1 FROM outbound_messages m WHERE m.person_id = p.id AND m.kind = 'review_request')",
  // Of the visit it is about, and never so where it is about none.
  demo: `COALESCE(${A_DEMO}, 0)`,
  demo_lost: "EXISTS (SELECT 1 FROM visit_outcomes v WHERE v.appointment_id = a.id AND v.lost_reason IS NOT NULL)",
  replacement: "a.type IS 'replacement'",
  own_patch_service: `COALESCE(${firstOwnPatchSql("a")}, 0)`,
  visit_cancelled: `(a.status IS 'cancelled' AND NOT ${isReplacedSql("a")})`,
  second_service: `COALESCE(${IS_SECOND_SERVICE}, 0)`,
  service_overdue: `COALESCE(${overdueSql(`'${indiaDate(now)}'`)}, 0)`,
  credits_used: CREDITS_USED,
});

const VISIT_FOR: Readonly<Partial<Record<(typeof FLOW_AUDIENCE)[number], string>>> = {
  a_fit: "a.type IN ('first_fit', 'replacement') AND a.one_visit IS NOT 'booked'",
  a_service: "a.type = 'service'",
};

/**
 * That everything a flow is only for is so of the start `r`, as it stands now. One that is not known of a flow ops
 * made is so of nobody.
 */
export function onlyForSql(onlyFor: readonly OnlyFor[], { now, valueOf }: Pass, bind: Bind): string {
  const facts: Readonly<Partial<Record<string, string>>> = madeFacts({ now });
  const grace: SqlValue = valueOf({ setting: "booking_days", key: "at_risk_after_due" }) ?? 0;
  const asked = onlyFor.map((only) => {
    if (typeof only !== "string") {
      return `r.person_id IN (SELECT on_link.person_id FROM ${peopleOnLinkSql(bind(only.came_by))} on_link)`;
    }
    if (only === "lead" || only === "consulted" || only === "fitted" || only === "active") {
      return `${stageSql("p", bind(grace), bind(indiaDate(now)))} = '${only}'`;
    }
    if (only === "a_fit" || only === "a_service") return VISIT_FOR[only];
    return facts[only];
  });
  return asked.map((each) => `(${each ?? "0"})`).join(" AND ") || "1 = 1";
}
