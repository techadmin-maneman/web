// Each task that left the Tasks board, how and who cleared it (docs/decisions/0434-task-exits.md). The action that
// clears a task writes its exit, from one client's board read before and after it; the nightly look writes one for each
// task it finds gone that nothing wrote for, and one for a task past the lapse days. Tasks' Done view lists them.

import { clientCityOf } from "../clients/places.ts";
import type { AuditActor } from "../platform/audit.ts";
import { cityOnBoardSql } from "./task-reach.ts";
import type { Task } from "./tasks.ts";
import { hasLapsed, lapsesFrom, type TaskExitHow } from "../../policy/tasks.ts";

/** What cleared a task: how, who (`exitActorOf`), when, and the reason a task closed by hand was given. */
export interface TaskExitAct {
  readonly how: TaskExitHow;
  readonly by: string | null;
  readonly at: Date;
  readonly reason?: string | null;
}

/** Who an exit names: a member of staff by e-mail, the client, a technician by ID; nobody for the system. */
export function exitActorOf(actor: AuditActor): string | null {
  if (actor.kind === "staff") return actor.id;
  if (actor.kind === "client") return "client";
  if (actor.kind === "technician") return `technician:${actor.id}`;
  return null;
}

const identity = (task: { readonly group: string; readonly id: string; readonly episode: string }) =>
  `${task.group}|${task.id}|${task.episode}`;

/** Hidden beside any other task of the same lead's (`oneALead`), so going while the lead still has one is no exit. */
export const HIDDEN_BESIDE_ANOTHER = "patch_service_due";

/**
 * The tasks on one client's board before an action that are gone after it. One past the lapse days left the board when
 * it lapsed, and one hidden beside another of the same lead's has not gone.
 */
export function tasksGone(
  before: readonly Task[],
  after: readonly Task[],
  look: { readonly now: Date; readonly lapseDays: number },
): Task[] {
  const still = new Set(after.map(identity));
  const keptFor = new Set(after.flatMap((task) => (task.person === null ? [] : [task.person.id])));
  return before.filter(
    (task) =>
      !still.has(identity(task)) &&
      !hasLapsed(lapsesFrom(task), look.now, look.lapseDays) &&
      !(task.group === HIDDEN_BESIDE_ANOTHER && task.person !== null && keptFor.has(task.person.id)),
  );
}

const field = (name: string) => `json_extract(t.value, '$.${name}')`;

/** The city the board has the task in, from a JSON list's row. */
export const taskCitySql = cityOnBoardSql(
  { group: field("group"), id: field("subject") },
  `(SELECT ${clientCityOf("client")} FROM people client WHERE client.id = ${field("person")})`,
);

/** Whether the task's client was erased, as by the very action that cleared it: their exit then keeps no words. */
const erasedSql = `EXISTS (SELECT 1 FROM people erased WHERE erased.id = ${field("person")} AND erased.erased_at IS NOT NULL)`;

/**
 * Takes the number off the exits of `chats`, a condition on `conversations`, written while each was nobody's: a chat
 * that lets its number go to someone else leaves it on none of them. Run before the chat lets it go.
 */
export const numberLeavesExitsSql = (chats: string): string =>
  `UPDATE task_exits SET subject = NULL, facts = NULL
   WHERE person_id IS NULL AND task_group IN ('unanswered_chat', 'lead_chat')
     AND subject_id IN (SELECT id FROM conversations WHERE ${chats})`;

/**
 * In SQL, that an exit has been written for the task since it opened. Each writer asks it as it writes, so two that
 * race over one task write one exit.
 */
export const exitedSinceSql = (group: string, subject: string, episode: string, since: string): string =>
  `EXISTS (SELECT 1 FROM task_exits e WHERE e.task_group = ${group} AND e.subject_id = ${subject}
    AND e.episode = ${episode} AND e.closed_at >= ${since})`;

const EXIT = `INSERT INTO task_exits (id, task_group, subject_id, episode, person_id, subject, city, opened_at, facts,
    due, how, reason, closed_by, closed_at)
  SELECT ${field("id")}, ${field("group")}, ${field("subject")}, ${field("episode")}, ${field("person")},
    CASE WHEN ${erasedSql} THEN NULL ELSE ${field("name")} END, ${taskCitySql}, ${field("since")},
    CASE WHEN ${erasedSql} THEN NULL ELSE ${field("facts")} END, ${field("due")}, ?2,
    CASE WHEN ${erasedSql} THEN NULL ELSE ?3 END, ?4, ?5
  FROM json_each(?1) t
  WHERE NOT ${exitedSinceSql(field("group"), field("subject"), field("episode"), field("since"))}`;

/** Each task's open span, closed when its exit is written, so the look that follows finds nothing to write for it. */
const CLOSE_SPANS = `UPDATE task_spans SET closed_at = ?2 WHERE id IN (
  SELECT s.id FROM json_each(?1) t JOIN task_spans s ON s.task_group = ${field("group")}
    AND s.subject_id = ${field("subject")} AND s.episode = ${field("episode")} AND s.closed_at IS NULL)`;

/** The task's line as the board says it: the client's name, or what a task about nobody names. */
const subjectOf = (task: Task): string | null => task.person?.name ?? task.detail;

/** What it turned on; a client's number is left to their own record, which a change of number or an erasure keeps right. */
const factsKept = ({ facts, person }: Task): string =>
  JSON.stringify("mobile" in facts && person !== null ? { ...facts, mobile: null } : facts);

const listOf = (tasks: readonly Task[]) =>
  JSON.stringify(
    tasks.map((task) => ({
      id: crypto.randomUUID(),
      group: task.group,
      subject: task.id,
      episode: task.episode,
      person: task.person?.id ?? null,
      name: subjectOf(task),
      since: task.since,
      facts: factsKept(task),
      due: task.due,
    })),
  );

/** The statement that writes an exit for each task given. */
export function exitStatement(db: D1Database, tasks: readonly Task[], act: TaskExitAct): D1PreparedStatement {
  return db.prepare(EXIT).bind(listOf(tasks), act.how, act.reason ?? null, act.by, act.at.toISOString());
}

/** The statements that write an exit for each task gone and close its span; none where nothing went. */
function exitStatements(db: D1Database, gone: readonly Task[], act: TaskExitAct): D1PreparedStatement[] {
  if (gone.length === 0) return [];
  const tasks = JSON.stringify(gone.map((task) => ({ group: task.group, subject: task.id, episode: task.episode })));
  return [exitStatement(db, gone, act), db.prepare(CLOSE_SPANS).bind(tasks, act.at.toISOString())];
}

/** Writes an exit for each task gone, with its span closed, in one batch. */
export async function recordTaskExits(db: D1Database, gone: readonly Task[], act: TaskExitAct): Promise<void> {
  const statements = exitStatements(db, gone, act);
  if (statements.length > 0) await db.batch(statements);
}
