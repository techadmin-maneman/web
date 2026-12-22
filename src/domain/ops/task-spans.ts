// Each task's span (docs/decisions/0147-task-spans.md): each night the cron reads the Tasks board, opens a span for each
// task it has not seen, from the task's own start, and closes the span of each it no longer finds. The reporting copy
// counts Care cases opened and closed from them. A task found gone that no action wrote an exit for gets one here, as
// does a task past the lapse days (docs/decisions/0434-task-exits.md).

import { exitedSinceSql, exitStatement, HIDDEN_BESIDE_ANOTHER, taskCitySql } from "./task-exits.ts";
import type { Task } from "./tasks.ts";
import type { Logger } from "../../log.ts";
import { hasLapsed, lapsesFrom } from "../../policy/tasks.ts";

/** New spans a night, in one statement, and tasks lapsed; any more wait for the night after. */
const SPANS_PER_RUN = 500;

/** A grievance is counted from its own table, which holds every one since the first. */
const COUNTED_ELSEWHERE: ReadonlySet<string> = new Set(["grievance"]);

const field = (name: string) => `json_extract(t.value, '$.${name}')`;

/**
 * Each new task, as a JSON list, with whose it is and the city the board has it in; none for a record marked as a test.
 */
const OPEN = `INSERT INTO task_spans (id, task_group, subject_id, episode, person_id, city, opened_at)
  SELECT ${field("id")}, ${field("group")}, ${field("subject")}, ${field("episode")}, ${field("person")},
    ${taskCitySql}, ${field("since")}
  FROM json_each(?1) t
  WHERE NOT EXISTS (SELECT 1 FROM people tester WHERE tester.id = ${field("person")} AND tester.test_record = 1)
  ON CONFLICT DO NOTHING`;

/** Each open span, and whether an exit has been written for its task since it opened. */
const exitedSql = exitedSinceSql("s.task_group", "s.subject_id", "s.episode", "s.opened_at");
const HELD = `SELECT s.id, s.task_group, s.subject_id, s.episode, s.person_id, ${exitedSql} AS exited
  FROM task_spans s WHERE s.closed_at IS NULL`;

/**
 * An exit for each span given, as a JSON list of the span and the exit's ID: erased where its client was since the
 * night before, as a task kept past an erasure goes some other way; else other. None for a task an action wrote one for
 * since the look read.
 */
const GONE_EXITS = `INSERT INTO task_exits (id, task_group, subject_id, episode, person_id, subject, city, opened_at, how,
    closed_at)
  SELECT ${field("exit")}, s.task_group, s.subject_id, s.episode, s.person_id, p.name, s.city, s.opened_at,
    CASE WHEN p.erased_at >= strftime('%Y-%m-%dT%H:%M:%fZ', ?2, '-1 day') THEN 'erased' ELSE 'other' END, ?2
  FROM json_each(?1) t JOIN task_spans s ON s.id = ${field("span")} LEFT JOIN people p ON p.id = s.person_id
  WHERE NOT ${exitedSql}`;

interface OpenSpan {
  readonly id: string;
  readonly task_group: string;
  readonly subject_id: string;
  readonly episode: string;
  readonly person_id: string | null;
  readonly exited: number;
}

const identity = (group: string, subject: string, episode: string) => `${group}|${subject}|${episode}`;

/** The spans gone from the board that no action wrote an exit for, less one hidden beside its lead's other task. */
function unexited(gone: readonly OpenSpan[], tasks: readonly Task[]): OpenSpan[] {
  const withTasks = new Set(tasks.flatMap((task) => (task.person === null ? [] : [task.person.id])));
  return gone.filter(
    (span) =>
      span.exited === 0 &&
      !(span.task_group === HIDDEN_BESIDE_ANOTHER && span.person_id !== null && withTasks.has(span.person_id)),
  );
}

/**
 * Writes the look's exits in a batch of their own; false where they fail, which fails nothing of the spans. A task
 * lapsed is found again the next night; one gone keeps no exit.
 */
async function exitsWritten(db: D1Database, statements: () => D1PreparedStatement[], log: Logger): Promise<boolean> {
  try {
    const exits = statements();
    if (exits.length > 0) await db.batch(exits);
    return true;
  } catch (error) {
    log.warn("task_exits_not_written", { writer: "look", error: error instanceof Error ? error.name : "unknown" });
    return false;
  }
}

/**
 * Brings the spans up to the board, and writes the exits no action did. A board cut short at its read cap may be
 * missing tasks still open, so then no span is closed. The exits go first, so a span closes after its exit is written.
 */
export async function recordTaskSpans(
  db: D1Database,
  board: { readonly tasks: readonly Task[]; readonly truncated: boolean },
  look: { readonly now: Date; readonly lapseDays: number; readonly log: Logger },
): Promise<{ readonly opened: number; readonly closed: number; readonly lapsed: number }> {
  const { now } = look;
  const { results: open } = await db.prepare(HELD).all<OpenSpan>();
  const held = new Map(open.map((span) => [identity(span.task_group, span.subject_id, span.episode), span]));
  const tasks = board.tasks.filter((task) => !COUNTED_ELSEWHERE.has(task.group));
  const onBoard = new Set(tasks.map((task) => identity(task.group, task.id, task.episode)));

  const fresh = tasks.filter((task) => !held.has(identity(task.group, task.id, task.episode))).slice(0, SPANS_PER_RUN);
  // Whose each is comes from its span: the board leaves out an erased client, whose exit keeps no words.
  const lapsed = tasks
    .flatMap((task) => {
      const span = held.get(identity(task.group, task.id, task.episode));
      if (span?.exited !== 0 || !hasLapsed(lapsesFrom(task), now, look.lapseDays)) return [];
      return [{ ...task, about: span.person_id }];
    })
    .slice(0, SPANS_PER_RUN);
  const gone = board.truncated
    ? []
    : open.filter((span) => !onBoard.has(identity(span.task_group, span.subject_id, span.episode)));
  const wrote = await exitsWritten(
    db,
    () => {
      const exits = unexited(gone, tasks).map((span) => ({ span: span.id, exit: crypto.randomUUID() }));
      return [
        ...(lapsed.length > 0 ? [exitStatement(db, lapsed, { how: "lapsed", by: null, at: now })] : []),
        ...(exits.length > 0 ? [db.prepare(GONE_EXITS).bind(JSON.stringify(exits), now.toISOString())] : []),
      ];
    },
    look.log,
  );
  const statements: D1PreparedStatement[] = [];
  if (fresh.length > 0) {
    const spans = fresh.map((task) => ({
      id: crypto.randomUUID(),
      group: task.group,
      subject: task.id,
      episode: task.episode,
      person: task.person?.id ?? null,
      since: task.since,
    }));
    statements.push(db.prepare(OPEN).bind(JSON.stringify(spans)));
  }
  if (gone.length > 0) {
    statements.push(
      db
        .prepare("UPDATE task_spans SET closed_at = ?1 WHERE id IN (SELECT value FROM json_each(?2))")
        .bind(now.toISOString(), JSON.stringify(gone.map((span) => span.id))),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  return { opened: fresh.length, closed: gone.length, lapsed: wrote ? lapsed.length : 0 };
}
