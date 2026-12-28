// A person's whole story for the Timeline, the first tab of their page in the console, newest first
// (docs/decisions/0422-one-profile-one-timeline.md): the contacts logged, the assistant's calls and those they made to us, our flows' messages
// and follow-ups set, how they reached us and what became of them, their chats (a line a day, with the last message), the tasks about them, their visits, payments, custom orders
// and try-ons, what they agreed to, and staff's notes. Each kind is read apart and the lines put in order together. The
// console words each line; nothing here is a sentence.

import type { ConsentPurpose, ConsentSource } from "../../policy/consents.ts";
import type { TaskExitHow, TaskGroup } from "../../policy/tasks.ts";
import { lookMadeSql } from "../try-on/client-try-ons.ts";
import { askLines } from "./ask-lines.ts";
import { callLines, callsToUsLines } from "./call-lines.ts";
import { flowMessageLines } from "./flow-message-lines.ts";
import { chatLines, chatNoteLines, contactLines, stageLines } from "./lead-lines.ts";
import { CLIENT, newest, NOBODY, rowsOf, staff, technician, type TimelineBy, type TimelineLine } from "./lines.ts";
import { taskIsAbout } from "./task-people.ts";
import { orderLines, paymentLines, visitLines } from "./visit-lines.ts";

/**
 * Those of the groups ?2 lists, which the reader's roles see (docs/decisions/0302-tasks-written-by-hand.md). A concern
 * has no span (../ops/task-spans.ts): its own row says when it was raised and answered. One closed has how it left and
 * who cleared it, where an exit was written for it (docs/decisions/0434-task-exits.md); none for one that left before.
 */
const TASKS = `SELECT t.*, e.how, e.reason, e.closed_by, h.name AS technician FROM (
  SELECT s.id, s.task_group, s.opened_at, s.closed_at,
    (SELECT w.what FROM staff_tasks w WHERE w.id = s.subject_id) AS what, s.subject_id, s.episode
  FROM task_spans s WHERE s.task_group IN (SELECT value FROM json_each(?2)) AND ${taskIsAbout("s.subject_id", "?1")}
  UNION ALL
  SELECT g.id, 'grievance', g.created_at, g.resolved_at, NULL, g.id, NULL FROM grievances g
  WHERE g.person_id = ?1 AND 'grievance' IN (SELECT value FROM json_each(?2)) ${newest("3")}) t
  LEFT JOIN task_exits e ON t.closed_at IS NOT NULL AND e.id = (SELECT x.id FROM task_exits x
    WHERE x.task_group = t.task_group AND x.subject_id = t.subject_id AND (t.episode IS NULL OR x.episode = t.episode)
      AND x.closed_at >= t.opened_at AND (t.episode IS NULL OR x.closed_at <= t.closed_at)
    ORDER BY x.closed_at LIMIT 1)
  LEFT JOIN technicians h ON e.closed_by = 'technician:' || h.id`;

interface TaskRow {
  readonly id: string;
  readonly task_group: TaskGroup;
  readonly opened_at: string;
  readonly closed_at: string | null;
  readonly what: string | null;
  readonly how: TaskExitHow | null;
  readonly reason: string | null;
  readonly closed_by: string | null;
  readonly technician: string | null;
}

/** Who cleared it, as an exit records them: staff by e-mail, the client, a technician by name, or nobody. */
function clearedBy({ closed_by, technician: name }: TaskRow): TimelineBy {
  if (closed_by === "client") return CLIENT;
  if (closed_by?.startsWith("technician:") === true) return technician(name);
  return staff(closed_by);
}

function linesOfTask(row: TaskRow): TimelineLine[] {
  const task = { kind: "task" as const, group: row.task_group, text: row.what, opened_at: row.opened_at };
  const opened: TimelineLine = {
    ...{ ...task, by: NOBODY, how: null, reason: null },
    ...{ id: `opened ${row.id}`, at: row.opened_at, event: "opened" },
  };
  if (row.closed_at === null) return [opened];
  const closed: TimelineLine = {
    ...{ ...task, by: clearedBy(row), how: row.how, reason: row.reason },
    ...{ id: `closed ${row.id}`, at: row.closed_at, event: "closed" },
  };
  return [opened, closed];
}

/** Only those made with their proved number, as Photos lists them (docs/decisions/0082-try-ons-in-the-app.md). */
const TRY_ONS = `SELECT j.id, j.created_at AS at, j.stage, j.hair_color FROM tryon_jobs j
  WHERE j.person_id = ?1 AND j.number_proved_at IS NOT NULL AND ${lookMadeSql("j")} ${newest("j.created_at")}`;

const CONSENTS = `SELECT id, created_at AS at, purpose, granted, source FROM consents WHERE person_id = ?1
  ${newest("created_at")}`;

interface ConsentRow {
  readonly id: string;
  readonly at: string;
  readonly purpose: ConsentPurpose;
  readonly granted: number;
  readonly source: ConsentSource | null;
}

const NOTES = `SELECT id, written_at AS at, written_by, body FROM staff_notes
  WHERE person_id = ?1 AND taken_off_at IS NULL ${newest("written_at")}`;

/** Every line of the person's, the newest first; of the tasks about them, those of the groups the reader sees. */
export async function timelineOf(
  db: D1Database,
  personId: string,
  taskGroups: readonly TaskGroup[],
): Promise<TimelineLine[]> {
  const read = <Row>(sql: string) => rowsOf<Row>(db, sql, personId);
  const kinds = await Promise.all([
    visitLines(db, personId),
    contactLines(db, personId),
    callLines(db, personId),
    callsToUsLines(db, personId),
    askLines(db, personId),
    flowMessageLines(db, personId),
    chatLines(db, personId),
    chatNoteLines(db, personId),
    read<{ id: string; at: string; written_by: string; body: string }>(NOTES).then((rows) =>
      rows.map(({ id, at, written_by, body }) => {
        return { id, at, by: staff(written_by), kind: "note" as const, in_chat: false, text: body };
      }),
    ),
    rowsOf<TaskRow>(db, TASKS, personId, JSON.stringify(taskGroups)).then((rows) => rows.flatMap(linesOfTask)),
    paymentLines(db, personId),
    orderLines(db, personId),
    read<{ id: string; at: string; stage: string | null; hair_color: string | null }>(TRY_ONS).then((rows) =>
      rows.map(({ id, at, stage, hair_color }) => {
        return { id, at, by: CLIENT, kind: "try_on" as const, stage, colour: hair_color };
      }),
    ),
    read<ConsentRow>(CONSENTS).then((rows) =>
      rows.map((row) => ({ ...row, by: CLIENT, kind: "consent" as const, granted: row.granted === 1 })),
    ),
    stageLines(db, personId),
  ]);
  return kinds.flat<TimelineLine[][]>().sort((a, b) => b.at.localeCompare(a.at));
}
