// The Tasks board's queue of patches we did not supply (docs/decisions/0407-the-patch-they-wear.md): Growth call the
// person the days ops set (`patch_wear`) before theirs ends, or at once where it is recorded later than that. A call goes
// once ops close it with what came of it, another patch is recorded, they ask not to be called, they are lost, or we fit
// them.

import { endsForCallOn } from "../../policy/current-patch.ts";
import { fittedSql } from "../clients/fitted.ts";
import { lostSql } from "../leads/lead-tasks.ts";
import type { Queue } from "./task-queues.ts";

export const PATCH_QUEUE: Queue = {
  group: "patch_ending",
  // ?1 is the last month a patch can end in for its call to be due, ?2 how many days before the month it comes.
  sql: `SELECT 'patch_ending' AS "group", cp.id AS id, cp.person_id AS person_id, pe.name AS person_name,
         cp.kind || ' ' || cp.ends_month AS detail,
         json_object('kind', cp.kind, 'ends_month', cp.ends_month) AS facts,
         MAX(cp.recorded_at, strftime('%Y-%m-%dT%H:%M:%fZ', cp.ends_month || '-01', '-' || ?2 || ' days',
           '-330 minutes')) AS since, NULL AS due_by, '' AS episode
    FROM current_patches cp JOIN people pe ON pe.id = cp.person_id
   WHERE cp.replaced_at IS NULL AND cp.calls_stopped_at IS NULL AND cp.ends_month IS NOT NULL AND cp.ends_month <= ?1
     AND pe.erased_at IS NULL AND NOT ${fittedSql("cp.person_id")} AND NOT ${lostSql("cp.person_id")}
     AND NOT EXISTS (SELECT 1 FROM task_closures c WHERE c.task_group = 'patch_ending' AND c.subject_id = cp.id)`,
  binds: (at) => [endsForCallOn(at.today, at.patchCallDays), at.patchCallDays],
};
