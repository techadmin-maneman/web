// What says each thing that may start a flow has happened (docs/decisions/0436-flows-as-data.md): the record it left, each
// found by an index on when that was, so a look costs only what is new since.

import type { StartEvent } from "../../policy/flow-starts.ts";
import type { FlowDefinition } from "../../policy/flows.ts";
import { isHeldSql } from "../clients/not-a-client.ts";
import type { Starts } from "./runs.ts";

/**
 * The records from instant ?5 on, in SQL, each once: `person_id`, what it is about as `subject_kind` and `subject_id`,
 * and `came_at`, when it was recorded.
 */
const RECORDS: Readonly<Partial<Record<StartEvent, string>>> = {
  number_left: `SELECT l.person_id, 'lead' AS subject_kind, l.id AS subject_id, l.created_at AS came_at
    FROM leads l WHERE l.created_at >= ?5 AND l.source IN ('form', 'waitlist', 'phone', 'tryon')`,
  // Someone new alone: whoever we know already is made no lead by writing.
  messaged_us: `SELECT l.person_id, 'lead' AS subject_kind, l.id AS subject_id, l.created_at AS came_at
    FROM leads l WHERE l.created_at >= ?5 AND l.source = 'whatsapp'`,
  visit_cancelled: `SELECT c.person_id, 'appointment' AS subject_kind, c.appointment_id AS subject_id, c.created_at AS came_at
    FROM visit_changes c WHERE c.created_at >= ?5 AND c.kind = 'cancelled'`,
};

const hadRun = (which: string): string =>
  `EXISTS (SELECT 1 FROM flow_runs h WHERE h.flow_id = ?1 AND h.${which} = e.${which})`;

/**
 * Who starts flow ?1 by what was recorded from `from` on, and since its first publish. Once a person, or once a
 * subject, is once in the flow, whichever of its starts it came by. Null where nothing it starts from is read, and
 * where it is for some alone, which is not asked yet: it takes nobody rather than everybody.
 */
export function startsFrom(
  { starts, only_for: onlyFor }: Pick<FlowDefinition, "starts" | "only_for">,
  from: Date,
): Starts | null {
  if (onlyFor.length > 0) return null;
  const read = starts.flatMap(({ event, often }) => {
    const records = (RECORDS as Readonly<Partial<Record<string, string>>>)[event];
    return records === undefined ? [] : [`SELECT s.*, '${event}' AS event, '${often}' AS often FROM (${records}) s`];
  });
  if (read.length === 0) return null;
  return {
    sql: `SELECT n.person_id, n.subject_kind, n.subject_id, n.event, n.came_at AS counted_from, n.came_at AS moment_at, n.came_at
      FROM (SELECT e.*, ROW_NUMBER() OVER (PARTITION BY CASE e.often WHEN 'once_a_person' THEN 'person ' || e.person_id
          WHEN 'once_a_subject' THEN 'subject ' || e.subject_id
          ELSE e.event || ' ' || e.subject_id || ' ' || e.came_at END ORDER BY e.came_at, e.subject_id) AS nth
        FROM (${read.join(" UNION ALL ")}) e JOIN people p ON p.id = e.person_id
        WHERE ${isHeldSql("p")} AND e.came_at >= (SELECT f.begins_at FROM flows f WHERE f.id = ?1)
          AND NOT (e.often = 'once_a_person' AND ${hadRun("person_id")})
          AND NOT (e.often = 'once_a_subject' AND ${hadRun("subject_id")})) n
      WHERE n.nth = 1`,
    values: [from.toISOString()],
    ends: (started) => starts.some(({ event, often }) => event === started && often === "anew"),
  };
}
