// The Tasks board's queues of patches we did not supply (docs/decisions/0407-the-patch-they-wear.md): Growth call the
// person the days ops set (`patch_wear`) before theirs ends, or at once where it is recorded later than that. A call goes
// once ops close it with what came of it, a contact with them is logged (a lead's, which sets the next one, whatever came
// of it; a client's where it reached them), another patch is recorded, they ask not to be called about it or contacted at
// all, they are lost, or we fit them.

import { endsForCallOn } from "../../policy/current-patch.ts";
import { REACHED_THEM } from "../../policy/leads.ts";
import { VISIT_LIVE, statusIn } from "../../config/statuses.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { paidNotBooked } from "../booking/hold-stages.ts";
import { fittedSql } from "../clients/fitted.ts";
import { leadSql } from "../clients/leads.ts";
import { serviceDueSql } from "../clients/own-patch-list.ts";
import { lostSql } from "../leads/lead-tasks.ts";
import { lastRepliedSql } from "../leads/lead-steps.ts";
import type { Queue } from "./task-queues.ts";

const reachedThem = REACHED_THEM.map((outcome) => `'${outcome}'`).join(", ");

/** When the call comes up: the month `cp` ends, ?2 days before it, or when it was recorded if that was later. */
const CALL_UP = `MAX(cp.recorded_at, strftime('%Y-%m-%dT%H:%M:%fZ', cp.ends_month || '-01', '-' || ?2 || ' days',
           '-330 minutes'))`;

export const PATCH_QUEUE: Queue = {
  group: "patch_ending",
  // ?1 is the last month a patch can end in for its call to be due, ?2 how many days before the month it comes.
  sql: `SELECT 'patch_ending' AS "group", cp.id AS id, cp.person_id AS person_id, pe.name AS person_name,
         cp.kind || ' ' || cp.ends_month AS detail,
         json_object('kind', cp.kind, 'ends_month', cp.ends_month) AS facts,
         ${CALL_UP} AS since, NULL AS due_by, '' AS episode
    FROM current_patches cp JOIN people pe ON pe.id = cp.person_id
   WHERE cp.replaced_at IS NULL AND cp.calls_stopped_at IS NULL AND cp.ends_month IS NOT NULL AND cp.ends_month <= ?1
     AND pe.erased_at IS NULL AND NOT ${fittedSql("cp.person_id")} AND NOT ${lostSql("cp.person_id")}
     AND NOT ${askedNotSql("cp.person_id")}
     AND NOT EXISTS (SELECT 1 FROM task_closures c WHERE c.task_group = 'patch_ending' AND c.subject_id = cp.id)
     AND NOT EXISTS (SELECT 1 FROM lead_contacts t WHERE t.person_id = cp.person_id AND t.at >= ${CALL_UP}
       AND (t.outcome IN (${reachedThem}) OR ${leadSql("pe")}))`,
  binds: (at) => [endsForCallOn(at.today, at.patchCallDays), at.patchCallDays],
};

const SERVICE_DUE = serviceDueSql("cp.last_service_date", "pe.package", "pe.service_every_days");

/** When a service past due comes up: ?3 days past its day, or when the patch was recorded if that was later. */
const SERVICE_UP = `MAX(cp.recorded_at, strftime('%Y-%m-%dT%H:%M:%fZ', ${SERVICE_DUE}, '+' || ?3 || ' days',
           '-330 minutes'))`;

/**
 * A lead whose own hair patch is past its next service, by the rule of an At-risk client (./task-queues.ts): from
 * `at_risk_after_due` days (?3) past that day, on or before today (?4), until ?5 days lapsed, with nothing booked or
 * paid for; ?1 and ?2 bound the days any cadence reads. It also goes once we are in touch: a contact logged, a message
 * one of us wrote them or a visit done since it came up. A later last service is its own task. ../leads/lead-tasks.ts leaves it out beside another.
 */
export const PATCH_SERVICE_QUEUE: Queue = {
  group: "patch_service_due",
  sql: `SELECT 'patch_service_due' AS "group", cp.id AS id, cp.person_id AS person_id, pe.name AS person_name,
         cp.last_service_date || ' ' || ${SERVICE_DUE} AS detail,
         json_object('last_service_on', cp.last_service_date, 'due_on', ${SERVICE_DUE}) AS facts,
         ${SERVICE_UP} AS since, NULL AS due_by, cp.last_service_date AS episode
    FROM current_patches cp JOIN people pe ON pe.id = cp.person_id
   WHERE cp.replaced_at IS NULL AND cp.last_service_date IS NOT NULL AND cp.kind <> 'none'
     AND cp.last_service_date < ?1 AND cp.last_service_date >= ?2 AND cp.calls_stopped_at IS NULL
     AND date(${SERVICE_DUE}, '+' || ?3 || ' days') <= ?4
     AND date(${SERVICE_DUE}, '+' || (?3 + 1 + ?5) || ' days') > ?4
     AND ${leadSql("pe")} AND NOT ${lostSql("cp.person_id")} AND NOT ${askedNotSql("cp.person_id")}
     AND NOT EXISTS (SELECT 1 FROM appointments live WHERE live.person_id = cp.person_id AND live.deleted_at IS NULL
       AND ${statusIn("live.status", VISIT_LIVE)})
     AND NOT EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = cp.person_id AND ${paidNotBooked("h")})
     AND NOT EXISTS (SELECT 1 FROM lead_contacts t WHERE t.person_id = cp.person_id AND t.at >= ${SERVICE_UP})
     AND NOT COALESCE(${lastRepliedSql("cp.person_id")} >= ${SERVICE_UP}, 0)
     AND NOT EXISTS (SELECT 1 FROM appointments seen WHERE seen.person_id = cp.person_id AND seen.deleted_at IS NULL
       AND seen.status = 'completed' AND seen.window_start >= ${SERVICE_UP})`,
  binds: (at) => [at.atRiskBefore, at.notLostFrom, at.days.at_risk_after_due, at.today, at.lostAfter],
};
