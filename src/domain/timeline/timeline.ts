// A person's whole story for the Timeline, the first tab of their page in the console, newest first
// (docs/decisions/0421-one-profile-one-timeline.md): the contacts logged and follow-ups set, how they reached us and what became of
// them, their chats (a line a day, with the last message), the tasks about them, their visits, payments, custom orders
// and try-ons, what they agreed to, and staff's notes. Each kind is read apart and the lines put in order together. The
// console words each line; nothing here is a sentence.

import type { ConsentPurpose, ConsentSource } from "../../policy/consents.ts";
import type { TaskGroup } from "../../policy/tasks.ts";
import { lookMadeSql } from "../try-on/client-try-ons.ts";
import { chatLines, chatNoteLines, contactLines, stageLines } from "./lead-lines.ts";
import { CLIENT, newest, NOBODY, rowsOf, staff, type TimelineLine } from "./lines.ts";
import { taskIsAbout } from "./task-people.ts";
import { orderLines, paymentLines, visitLines } from "./visit-lines.ts";

/**
 * Those of the groups ?2 lists, which the reader's roles see (docs/decisions/0302-tasks-written-by-hand.md). A concern
 * has no span (../ops/task-spans.ts): its own row says when it was raised and answered.
 */
const TASKS = `SELECT s.id, s.task_group, s.opened_at, s.closed_at,
    (SELECT w.what FROM staff_tasks w WHERE w.id = s.subject_id) AS what
  FROM task_spans s WHERE s.task_group IN (SELECT value FROM json_each(?2)) AND ${taskIsAbout("s.subject_id", "?1")}
  UNION ALL
  SELECT g.id, 'grievance', g.created_at, g.resolved_at, NULL FROM grievances g
  WHERE g.person_id = ?1 AND 'grievance' IN (SELECT value FROM json_each(?2)) ${newest("3")}`;

interface TaskRow {
  readonly id: string;
  readonly task_group: TaskGroup;
  readonly opened_at: string;
  readonly closed_at: string | null;
  readonly what: string | null;
}

function linesOfTask(row: TaskRow): TimelineLine[] {
  const task = {
    ...{ kind: "task" as const, by: NOBODY, group: row.task_group, text: row.what, opened_at: row.opened_at },
  };
  const opened: TimelineLine = { ...task, id: `opened ${row.id}`, at: row.opened_at, event: "opened" };
  if (row.closed_at === null) return [opened];
  return [opened, { ...task, id: `closed ${row.id}`, at: row.closed_at, event: "closed" }];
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
