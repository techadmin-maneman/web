// Whose each task on the Tasks board is (docs/decisions/0092-task-owners.md;
// src/policy/tasks.ts). A task is still read from its queue at the moment ops
// look (src/domain/ops/tasks.ts): its owner is kept apart, keyed by the task's group
// and the id of the row it is read from, which no later task reuses.

import { auditStatementWhen, type AuditEntry } from "../platform/audit.ts";
import type { TaskGroup } from "../../policy/tasks.ts";

/** A task by what the board names it with: its group, and the id of the row it is read from. */
export interface TaskKey {
  readonly group: TaskGroup;
  readonly id: string;
}

/**
 * The members of staff who have used the console since `since`, by e-mail.
 * There is no staff table: Access says who may sign in, and every call a
 * member of staff makes is logged under the e-mail Access gives
 * (src/http/audit.ts). One who has left stays in the log for ever, so only
 * those seen lately are staff (src/policy/tasks.ts).
 *
 * The log holds every call ever made, so this walks its index of actors one
 * e-mail at a time, each step the first e-mail after the last, and looks up
 * each one's latest call along the same index: it reads a row or two for each
 * member of staff, not one for each call they made.
 */
export async function staffSeenSince(db: D1Database, since: Date): Promise<string[]> {
  const { results } = await db
    .prepare(
      `WITH RECURSIVE staff (email) AS (
         SELECT MIN(actor) FROM audit_log WHERE actor_kind = 'staff'
         UNION ALL
         SELECT (SELECT MIN(actor) FROM audit_log WHERE actor_kind = 'staff' AND actor > staff.email)
           FROM staff WHERE staff.email IS NOT NULL
       )
       SELECT email FROM staff
        WHERE email IS NOT NULL
          AND (SELECT MAX(at) FROM audit_log WHERE actor_kind = 'staff' AND actor = staff.email) >= ?1`,
    )
    .bind(since.toISOString())
    .all<{ email: string }>();
  return results.map((row) => row.email);
}

/** Whom ops gave the task to, by its row as it stands; null where there is none for this episode. */
export const givenTo = (db: D1Database, task: TaskKey & { readonly episode: string }): Promise<string | null> =>
  db
    .prepare("SELECT owner FROM task_owners WHERE task_group = ?1 AND subject_id = ?2 AND episode = ?3")
    .bind(task.group, task.id, task.episode)
    .first<string>("owner");

interface Change {
  readonly now: Date;
  readonly audit: AuditEntry;
  /** Its row as it was looked at (givenTo), which the change holds to; left out, it replaces whatever stands. */
  readonly found?: string | null;
}

/**
 * Makes the task `owner`'s for its episode (src/domain/ops/tasks.ts), in place of whoever's it was found to be, audited
 * with it. Whether it was: false where its row has changed since.
 */
export async function assignTask(
  db: D1Database,
  task: TaskKey & { readonly episode: string },
  options: Change & { readonly owner: string; readonly by: string },
): Promise<boolean> {
  const { found = null, owner, by } = options;
  const given = [task.group, task.id, task.episode, owner, by, options.now.toISOString()] as const;
  const [assigned] = await db.batch([
    db
      .prepare(
        `INSERT INTO task_owners (task_group, subject_id, episode, owner, assigned_by, assigned_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE ?7 IS NULL OR EXISTS (SELECT 1 FROM task_owners WHERE task_group = ?1 AND subject_id = ?2)
         ON CONFLICT (task_group, subject_id) DO UPDATE SET episode = excluded.episode, owner = excluded.owner,
           assigned_by = excluded.assigned_by, assigned_at = excluded.assigned_at
         WHERE ?8 = 0 OR (?7 IS NULL AND task_owners.episode <> excluded.episode)
           OR (task_owners.episode = excluded.episode AND task_owners.owner = ?7)`,
      )
      .bind(...given, found, options.found === undefined ? 0 : 1),
    auditStatementWhen(db, options.audit, options.now, {
      sql: `EXISTS (SELECT 1 FROM task_owners WHERE task_group = ?10 AND subject_id = ?11 AND episode = ?12
              AND owner = ?13 AND assigned_by = ?14 AND assigned_at = ?15)`,
      binds: given,
    }),
  ]);
  return assigned?.meta.changes === 1;
}

/** Makes the task nobody's, audited with it. Whether it was, as above. */
export async function handBackTask(
  db: D1Database,
  task: TaskKey & { readonly episode: string },
  options: Change,
): Promise<boolean> {
  const { found = null } = options;
  const holds = [task.group, task.id, task.episode, found, options.found === undefined ? 0 : 1] as const;
  const [, handed] = await db.batch([
    // Before the row it holds to is gone.
    auditStatementWhen(db, options.audit, options.now, {
      sql: `EXISTS (SELECT 1 FROM task_owners WHERE task_group = ?10 AND subject_id = ?11
              AND (?14 = 0 OR (episode = ?12 AND owner = ?13)))`,
      binds: holds,
    }),
    db
      .prepare(
        `DELETE FROM task_owners WHERE task_group = ?1 AND subject_id = ?2
           AND (?5 = 0 OR (episode = ?3 AND owner = ?4))`,
      )
      .bind(...holds),
  ]);
  return handed?.meta.changes === 1;
}
