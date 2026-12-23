// Who starts a flow ops made, from the records of what starts it (./event-records.ts,
// docs/decisions/0436-flows-as-data.md).

import type { FlowDefinition } from "../../policy/flows.ts";
import { isHeldSql } from "../clients/not-a-client.ts";
import { DAY_EVENTS, DAY_RECORDS, RECORDS } from "./event-records.ts";
import type { Pass } from "./pass.ts";
import type { Starts } from "./runs.ts";

const hadRun = (which: string): string =>
  `EXISTS (SELECT 1 FROM flow_runs h WHERE h.flow_id = ?1 AND h.${which} = e.${which})`;

/** The records of one event; none for what starts no flow, or for what comes with a day at a look that is not the hour's. */
async function recordsOf(event: string, pass: Pass, hourly: boolean): Promise<readonly string[]> {
  const day = DAY_EVENTS.find((each) => each === event);
  if (day !== undefined) return hourly ? [await DAY_RECORDS[day](pass)] : [];
  return (RECORDS as Readonly<Partial<Record<string, readonly string[]>>>)[event] ?? [];
}

/**
 * Who starts flow ?1 by what was recorded from `from` on, and since its first publish. Once a person, or once a
 * subject, is once in the flow, whichever of its starts they came by. Null where nothing it starts from is read, and
 * where it is for some alone, which is not asked yet: it takes nobody rather than everybody.
 */
export async function startsFrom(
  { starts, only_for: onlyFor }: Pick<FlowDefinition, "starts" | "only_for">,
  pass: Pass,
  { from, hourly }: { readonly from: Date; readonly hourly: boolean },
): Promise<Starts | null> {
  if (onlyFor.length > 0) return null;
  const read: string[] = [];
  for (const { event, often } of starts) {
    for (const records of await recordsOf(event, pass, hourly)) {
      read.push(`SELECT s.*, '${event}' AS event, '${often}' AS often FROM (${records}) s`);
    }
  }
  if (read.length === 0) return null;
  return {
    sql: `SELECT n.person_id, n.subject_kind, n.subject_id, n.event, n.counted_from, n.came_at AS moment_at, n.came_at
      FROM (SELECT e.*, ROW_NUMBER() OVER (PARTITION BY CASE e.often WHEN 'once_a_person' THEN 'person ' || e.person_id
          WHEN 'once_a_subject' THEN 'subject ' || e.subject_id
          ELSE e.event || ' ' || e.subject_id || ' ' || e.counted_from END ORDER BY e.came_at, e.subject_id) AS nth
        FROM (${read.join(" UNION ALL ")}) e JOIN people p ON p.id = e.person_id
        WHERE ${isHeldSql("p")} AND e.came_at >= (SELECT f.begins_at FROM flows f WHERE f.id = ?1) AND e.came_at <= ?6
          AND NOT (e.often = 'once_a_person' AND ${hadRun("person_id")})
          AND NOT (e.often = 'once_a_subject' AND ${hadRun("subject_id")})) n
      WHERE n.nth = 1`,
    values: [from.toISOString(), pass.now.toISOString()],
    ends: (started) => starts.some(({ event, often }) => event === started && often === "anew"),
  };
}
