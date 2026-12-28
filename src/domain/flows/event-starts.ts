// Who starts a flow ops made, from the records of what starts it (./event-records.ts,
// docs/decisions/0436-flows-as-data.md).

import { ENGINE, type FlowDefinition } from "../../policy/flows.ts";
import type { SqlValue } from "../../lib/sql.ts";
import { isHeldSql } from "../clients/not-a-client.ts";
import { DAY_EVENTS, DAY_RECORDS, RECORDS } from "./event-records.ts";
import { isOfReplacedSql, onlyForSql, VISIT_JOIN } from "./made-facts.ts";
import type { Pass } from "./pass.ts";
import { tookBesideSql, type Starts } from "./runs.ts";

const hadRun = (which: string, where = "1 = 1"): string =>
  `EXISTS (SELECT 1 FROM flow_runs h WHERE h.flow_id = ?1 AND h.${which} = r.${which} AND ${where})`;

/** Whether the start `r` had a run that has gone on about the visit that took its own's place (./following-visits.ts). */
const WENT_ON = `(${isOfReplacedSql("r")}
  AND ${hadRun("person_id", "h.event = r.event AND h.counted_from = r.counted_from")})`;

/** Which start `r` is of those of one person or subject, by any event: of two at one moment, one taken every time is first. */
const nthOf = (whose: string): string =>
  `ROW_NUMBER() OVER (PARTITION BY ${whose} ORDER BY r.came_at, r.often LIKE 'once%', r.subject_id)`;

/** How far back a look reads what was recorded, and whether it is the hour's, which also finds what comes with a day. */
interface Look {
  readonly from: Date;
  readonly hourly: boolean;
}

/** The records of one event; none for what starts no flow, or for what comes with a day at a look that is not the hour's. */
async function recordsOf(event: string, pass: Pass, { from, hourly }: Look): Promise<readonly string[]> {
  const day = DAY_EVENTS.find((each) => each === event);
  if (day !== undefined) return hourly ? [await DAY_RECORDS[day](pass, from)] : [];
  return (RECORDS as Readonly<Partial<Record<string, readonly string[]>>>)[event] ?? [];
}

/**
 * While version ?2 of flow ?1 was in force, and in no flow that took them in its place: whoever comes under another is that
 * one's. One of a later release, which this one passes over, takes nobody from it.
 */
const IN_ITS_TIME = `NOT ${tookBesideSql("r")}
  AND r.came_at >= (SELECT v.live_at FROM flow_versions v WHERE v.flow_id = ?1 AND v.version = ?2)
  AND r.came_at < COALESCE((SELECT MIN(v.live_at) FROM flow_versions v
    WHERE v.flow_id = ?1 AND v.version > ?2 AND v.live_at IS NOT NULL AND v.engine <= ${String(ENGINE)}), '9')`;

/**
 * Who starts flow ?1 by what was recorded from `from` on, while version ?2 was in force. Once a person, or once a
 * subject, is once in the flow, whichever of its starts they came by. Whoever it is for is asked as they stand
 * now. Nothing that happened is undone, so a start is taken once for good, and none from before the last that began
 * them anew. A lead dated back, as an earlier call of theirs is read only later, is the start it was. Null where
 * nothing it starts from is read.
 */
export async function startsFrom(
  { starts, only_for: onlyFor }: Pick<FlowDefinition, "starts" | "only_for">,
  pass: Pass,
  look: Look,
): Promise<Starts | null> {
  const values: SqlValue[] = [look.from.toISOString(), pass.now.toISOString()];
  const forThem = onlyForSql(onlyFor, pass, (value) => `?${String(4 + values.push(value))}`);
  const read: string[] = [];
  for (const { event, often } of starts) {
    for (const records of await recordsOf(event, pass, look)) {
      read.push(`SELECT s.*, s.came_at AS moment_at, '${event}' AS event, '${often}' AS often FROM (${records}) s`);
    }
  }
  if (read.length === 0) return null;
  const anew = starts.flatMap(({ event, often }) => (often === "anew" ? [event] : []));
  const taken = `(h.counted_from = r.counted_from OR (r.subject_kind = 'lead' AND h.counted_from > r.counted_from)
    OR (h.event IN (${anew.map((event) => `'${event}'`).join(", ")}) AND h.moment_at > r.came_at))`;
  return {
    sql: `SELECT n.person_id, n.subject_kind, n.subject_id, n.event, n.counted_from, n.moment_at, n.came_at
      FROM (SELECT r.*, CASE r.often WHEN 'once_a_person' THEN ${nthOf("r.person_id")}
          WHEN 'once_a_subject' THEN ${nthOf("r.subject_id")}
          ELSE ${nthOf("r.event, r.subject_id, r.counted_from")} END AS nth,
          MAX(IIF(r.often = 'anew', r.came_at, '')) OVER (PARTITION BY r.subject_id) AS last_anew
        FROM (${read.join(" UNION ALL ")}) r JOIN people p ON p.id = r.person_id ${VISIT_JOIN}
        WHERE ${isHeldSql("p")} AND ${IN_ITS_TIME} AND r.came_at <= ?6 AND ${forThem}
          AND NOT ${hadRun("subject_id", taken)} AND NOT ${WENT_ON}
          AND NOT (r.often = 'once_a_person' AND ${hadRun("person_id")})
          AND NOT (r.often = 'once_a_subject' AND ${hadRun("subject_id")})) n
      WHERE n.nth = 1 AND n.came_at >= n.last_anew`,
    values,
    ends: (started) => anew.some((event) => event === started),
  };
}
