// A fit booked, and paid for, with the client's size, colour or density still blank
// (docs/decisions/0408-hair-details-missing.md): no hair patch can be matched to them, so Care fill the blanks in while
// there is time to move or order one. It goes as their profile is whole, and what stock then lacks is Stock at risk's
// (src/domain/inventory/stock-risks.ts). A consultation and fit in one visit is measured there, so nothing is missing
// before it.

import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { anyBlankSql, blankSql } from "../clients/fit-blanks.ts";
import type { Queue } from "./task-queues.ts";

const flag = (what: Parameters<typeof blankSql>[1]): string =>
  `'${what}', json(CASE WHEN ${blankSql("a.person_id", what)} THEN 'true' ELSE 'false' END)`;

export const FIT_DETAILS_QUEUE: Queue = {
  group: "fit_details_missing",
  sql: `SELECT 'fit_details_missing' AS "group", a.id AS id, a.person_id AS person_id, pe.name AS person_name,
         a.type AS detail,
         json_object('kind', a.type, 'starts_at', a.window_start,
           'missing', json_object(${flag("size")}, ${flag("colour")}, ${flag("density")})) AS facts,
         COALESCE(a.first_seen_at, a.synced_at) AS since, a.window_start AS due_by, '' AS episode
    FROM appointments a JOIN people pe ON pe.id = a.person_id
   WHERE a.type IN ('first_fit', 'replacement') AND a.one_visit IS NULL AND a.deleted_at IS NULL
     AND ${statusIn("a.status", VISIT_NOT_BEGUN)} AND a.window_start >= ?1 AND pe.erased_at IS NULL
     AND ${anyBlankSql("a.person_id")}`,
  binds: (at) => [at.now],
};
