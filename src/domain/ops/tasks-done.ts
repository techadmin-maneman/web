// The tasks that left the Tasks board over some days, newest first, for Tasks' Done view
// (docs/decisions/0434-task-exits.md): each exit written, and each span closed before exits were written, which says
// only when.

import type { TaskExitHow, TaskGroup } from "../../policy/tasks.ts";
import { clientCityOf } from "../clients/places.ts";

/** Each group read, with the cities it is read in: null for everywhere. */
export type DoneReach = Readonly<Partial<Record<TaskGroup, readonly string[] | null>>>;

/** What Done is narrowed to: its days as instants (an end left open is null), and one group, way out or person. */
export interface DoneAsked {
  readonly since: string | null;
  readonly until: string | null;
  readonly group?: TaskGroup | undefined;
  readonly how?: TaskExitHow | undefined;
  /** A member of staff's e-mail, or "system" for the exits nobody made. */
  readonly by?: string | undefined;
}

/** As many as one look down the list takes in; a longer list says it is cut. */
export const DONE_SHOWN = 200;

/** Who cleared a task: a member of staff, the client, a technician by name, or the system. */
type DoneBy =
  | { readonly kind: "staff"; readonly email: string }
  | { readonly kind: "client" }
  | { readonly kind: "technician"; readonly name: string }
  | { readonly kind: "system" };

interface DoneTask {
  readonly id: string;
  readonly group: TaskGroup;
  /** The client it was about, while they are not erased. */
  readonly person: { readonly id: string; readonly name: string } | null;
  /** Whether its client was erased since. */
  readonly erased: boolean;
  /** What a task about nobody named. */
  readonly detail: string | null;
  /** Null for one that left before exits were written. */
  readonly how: TaskExitHow | null;
  readonly reason: string | null;
  readonly by: DoneBy | null;
  readonly opened_at: string | null;
  readonly closed_at: string;
  /** What the task turned on, as the board's facts in JSON, and when it fell due; null where no action wrote it. */
  readonly facts: string | null;
  readonly due: string | null;
}

interface Row {
  readonly id: string;
  readonly task_group: TaskGroup;
  readonly person_id: string | null;
  readonly person_name: string | null;
  readonly erased: number;
  readonly subject: string | null;
  readonly how: TaskExitHow | null;
  readonly reason: string | null;
  readonly closed_by: string | null;
  readonly technician: string | null;
  readonly exit: number;
  readonly opened_at: string | null;
  readonly closed_at: string;
  readonly facts: string | null;
  readonly due: string | null;
}

/**
 * Within the days, the group's cities and the one group asked; `row` names the table's alias, and `p` its client. A
 * client is where the board has them now; one erased, or a task about nobody, where the task was as it left.
 */
const narrowedSql = (row: string) => `${row}.closed_at >= COALESCE(?2, '') AND (?3 IS NULL OR ${row}.closed_at < ?3)
    AND (r.type = 'null' OR CASE WHEN p.id IS NULL OR p.erased_at IS NOT NULL THEN ${row}.city ELSE ${clientCityOf("p")} END
      IN (SELECT value FROM json_each(r.value)))
    AND (?4 IS NULL OR ${row}.task_group = ?4)`;

const DONE = `SELECT e.id AS id, e.task_group, e.person_id, p.name AS person_name, COALESCE(p.erased_at IS NOT NULL, 0) AS erased,
    e.subject, e.how, e.reason, e.closed_by, t.name AS technician, 1 AS exit, e.opened_at, e.closed_at AS closed_at, e.facts, e.due
  FROM task_exits e JOIN json_each(?1) r ON r.key = e.task_group
  LEFT JOIN people p ON p.id = e.person_id
  LEFT JOIN technicians t ON e.closed_by = 'technician:' || t.id
  WHERE ${narrowedSql("e")} AND (?5 IS NULL OR e.how = ?5)
    AND (?6 IS NULL OR (?6 = 'system' AND e.closed_by IS NULL) OR e.closed_by = ?6)
  UNION ALL
  SELECT s.id, s.task_group, s.person_id, p.name, COALESCE(p.erased_at IS NOT NULL, 0), NULL, NULL, NULL, NULL, NULL,
    0, s.opened_at, s.closed_at, NULL, NULL
  FROM task_spans s JOIN json_each(?1) r ON r.key = s.task_group
  LEFT JOIN people p ON p.id = s.person_id
  WHERE s.closed_at IS NOT NULL AND ${narrowedSql("s")} AND ?5 IS NULL AND ?6 IS NULL
    AND NOT EXISTS (SELECT 1 FROM task_exits gone WHERE gone.task_group = s.task_group
      AND gone.subject_id = s.subject_id AND gone.episode = s.episode AND gone.closed_at >= s.opened_at
      AND gone.closed_at <= s.closed_at)
  ORDER BY closed_at DESC, id LIMIT ?7`;

/** The members of staff who cleared a task within the days and places, for Done's choice of who. */
const STAFF = `SELECT DISTINCT e.closed_by FROM task_exits e JOIN json_each(?1) r ON r.key = e.task_group
  LEFT JOIN people p ON p.id = e.person_id
  WHERE ${narrowedSql("e")} AND e.closed_by LIKE '%@%' ORDER BY e.closed_by`;

function byOf(row: Row): DoneBy | null {
  if (row.exit === 0) return null;
  if (row.closed_by === null) return { kind: "system" };
  if (row.closed_by === "client") return { kind: "client" };
  if (row.closed_by.startsWith("technician:")) return { kind: "technician", name: row.technician ?? "" };
  return { kind: "staff", email: row.closed_by };
}

function doneOf(row: Row): DoneTask {
  const erased = row.erased === 1;
  const person = row.person_id === null || erased ? null : row.person_id;
  return {
    id: row.id,
    group: row.task_group,
    person: person === null ? null : { id: person, name: row.subject ?? row.person_name ?? "" },
    erased,
    detail: row.person_id === null ? row.subject : null,
    how: row.how,
    reason: row.reason,
    by: byOf(row),
    opened_at: row.opened_at,
    closed_at: row.closed_at,
    facts: row.facts,
    due: row.due,
  };
}

/** The tasks that left within the days and places, newest first; whether more did than are given; who cleared them. */
export async function tasksDone(db: D1Database, reach: DoneReach, asked: DoneAsked) {
  const places = JSON.stringify(reach);
  const days = [places, asked.since, asked.until, asked.group ?? null] as const;
  const [done, staff] = await Promise.all([
    db
      .prepare(DONE)
      .bind(...days, asked.how ?? null, asked.by ?? null, DONE_SHOWN + 1)
      .all<Row>(),
    db
      .prepare(STAFF)
      .bind(...days)
      .all<{ closed_by: string }>(),
  ]);
  return {
    tasks: done.results.slice(0, DONE_SHOWN).map(doneOf),
    truncated: done.results.length > DONE_SHOWN,
    staff: staff.results.map((row) => row.closed_by),
  };
}
