// The SQL of leave reaching Frappe HR (./leave-push.ts), written out for each kind's own table so each statement can be
// planned from the source. The waiting rows are read through each table's partial index of leave not yet sent.

/** Whose leave, the one leave left out, and the days whose leave goes again. */
export interface Overlap {
  /** The technician's ID, or the Care member's e-mail. */
  readonly who: string;
  readonly except: string;
  readonly from: string;
  readonly to: string;
  readonly at: string;
}

/** What a push read before it began: the leave's place in the queue, and the applications linked to it. */
export interface Read {
  readonly queuedAt: string | null;
  readonly links: readonly string[];
}

/** A Frappe application made for a leave: which part of it, and whether HR entered it in Frappe. */
export interface Made {
  readonly application: string;
  readonly part: "typed" | "unpaid";
  readonly fromFrappe: boolean;
  readonly at: string;
}

/** Lets go of the links to applications known to be cancelled: never sooner, as a cancel reaches Frappe through them. */
export const unlink = (db: D1Database, applications: readonly string[]) =>
  db
    .prepare("DELETE FROM hr_leave_links WHERE application IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(applications));

export const LEAVE_STATEMENTS = {
  technician: {
    read: (db: D1Database, id: string) =>
      db
        .prepare(
          `SELECT l.from_date, l.to_date, l.from_time, l.to_time, l.leave_type, l.cancelled_at IS NOT NULL AS cancelled,
             l.hr_queued_at, l.hr_error, t.name AS who, t.hr_employee AS key, t.id AS technician_id, t.city
           FROM technician_leave l JOIN technicians t ON t.id = l.technician_id WHERE l.id = ?1`,
        )
        .bind(id),
    // Sent, unless it was queued again or linked anew while the push ran: it then waits for the next push.
    sent: (db: D1Database, id: string, at: string, read: Read) =>
      db
        .prepare(
          `UPDATE technician_leave SET hr_error = NULL, hr_tried_at = NULL,
             hr_synced_at = CASE WHEN hr_queued_at IS ?3 AND NOT EXISTS (SELECT 1 FROM hr_leave_links
               WHERE leave_kind = 'technician' AND leave_id = ?1 AND application NOT IN (SELECT value FROM json_each(?4)))
               THEN ?2 END
           WHERE id = ?1`,
        )
        .bind(id, at, read.queuedAt, JSON.stringify(read.links)),
    refused: (db: D1Database, id: string, error: string, at: string) =>
      db.prepare("UPDATE technician_leave SET hr_error = ?2, hr_tried_at = ?3 WHERE id = ?1").bind(id, error, at),
    // A taking back is still sent: Frappe would otherwise keep leave the console no longer has.
    pastReach: (db: D1Database, oldest: string, at: string) =>
      db
        .prepare(
          `UPDATE technician_leave SET hr_synced_at = ?2
           WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND to_date < ?1 AND cancelled_at IS NULL`,
        )
        .bind(oldest, at),
    // The least lately tried first, so leave waiting weeks for an allocation does not hold back a passing refusal.
    waiting: (db: D1Database, errored: number) =>
      db
        .prepare(
          `SELECT id FROM technician_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL
             AND (hr_error IS NULL OR ?1 = 1) ORDER BY COALESCE(hr_tried_at, hr_queued_at) LIMIT 20`,
        )
        .bind(errored),
    stale: (db: D1Database, before: string) =>
      db
        .prepare(
          `SELECT id FROM technician_leave
           WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND hr_queued_at < ?1`,
        )
        .bind(before),
    // Leave sent, or still on its way: one on its way is then not marked sent by the push that read it before.
    requeue: (db: D1Database, over: Overlap) =>
      db
        .prepare(
          `UPDATE technician_leave SET hr_queued_at = ?5, hr_synced_at = NULL, hr_error = NULL, hr_tried_at = NULL
           WHERE technician_id = ?1 AND id != ?2 AND cancelled_at IS NULL AND hr_queued_at IS NOT NULL
             AND from_date <= ?4 AND to_date >= ?3`,
        )
        .bind(over.who, over.except, over.from, over.to, over.at),
    // Leave put back while its cancelling was on its way: a push that read Frappe before the cancel landed is then not
    // taken at its word, and the next sends it.
    requeueStanding: (db: D1Database, id: string, at: string) =>
      db
        .prepare(
          `UPDATE technician_leave SET hr_queued_at = ?2, hr_synced_at = NULL, hr_error = NULL, hr_tried_at = NULL
           WHERE id = ?1 AND cancelled_at IS NULL`,
        )
        .bind(id, at),
    // An application made for leave deleted while the push ran waits to be cancelled at once.
    link: (db: D1Database, id: string, made: Made) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at,
             cancel_queued_at)
           VALUES (?1, 'technician', ?2, ?3, ?4, ?5,
             CASE WHEN EXISTS (SELECT 1 FROM technician_leave WHERE id = ?2) THEN NULL ELSE ?5 END)`,
        )
        .bind(made.application, id, made.part, made.fromFrappe ? 1 : 0, made.at),
  },
  care: {
    read: (db: D1Database, id: string) =>
      db
        .prepare(
          `SELECT l.from_date, l.to_date, NULL AS from_time, NULL AS to_time, l.leave_type, 0 AS cancelled,
             l.hr_queued_at, l.hr_error, COALESCE(n.name, l.email) AS who, l.email AS key, NULL AS technician_id,
             NULL AS city
           FROM care_leave l LEFT JOIN care_names n ON n.email = l.email WHERE l.id = ?1`,
        )
        .bind(id),
    sent: (db: D1Database, id: string, at: string, read: Read) =>
      db
        .prepare(
          `UPDATE care_leave SET hr_error = NULL, hr_tried_at = NULL,
             hr_synced_at = CASE WHEN hr_queued_at IS ?3 AND NOT EXISTS (SELECT 1 FROM hr_leave_links
               WHERE leave_kind = 'care' AND leave_id = ?1 AND application NOT IN (SELECT value FROM json_each(?4)))
               THEN ?2 END
           WHERE id = ?1`,
        )
        .bind(id, at, read.queuedAt, JSON.stringify(read.links)),
    refused: (db: D1Database, id: string, error: string, at: string) =>
      db.prepare("UPDATE care_leave SET hr_error = ?2, hr_tried_at = ?3 WHERE id = ?1").bind(id, error, at),
    pastReach: (db: D1Database, oldest: string, at: string) =>
      db
        .prepare(
          `UPDATE care_leave SET hr_synced_at = ?2
           WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND to_date < ?1`,
        )
        .bind(oldest, at),
    waiting: (db: D1Database, errored: number) =>
      db
        .prepare(
          `SELECT id FROM care_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL
             AND (hr_error IS NULL OR ?1 = 1) ORDER BY COALESCE(hr_tried_at, hr_queued_at) LIMIT 20`,
        )
        .bind(errored),
    stale: (db: D1Database, before: string) =>
      db
        .prepare(
          `SELECT id FROM care_leave WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL AND hr_queued_at < ?1`,
        )
        .bind(before),
    requeue: (db: D1Database, over: Overlap) =>
      db
        .prepare(
          `UPDATE care_leave SET hr_queued_at = ?5, hr_synced_at = NULL, hr_error = NULL, hr_tried_at = NULL
           WHERE email = ?1 AND id != ?2 AND hr_queued_at IS NOT NULL AND from_date <= ?4 AND to_date >= ?3`,
        )
        .bind(over.who, over.except, over.from, over.to, over.at),
    requeueStanding: (db: D1Database, id: string, at: string) =>
      db
        .prepare(
          `UPDATE care_leave SET hr_queued_at = ?2, hr_synced_at = NULL, hr_error = NULL, hr_tried_at = NULL
           WHERE id = ?1`,
        )
        .bind(id, at),
    link: (db: D1Database, id: string, made: Made) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at,
             cancel_queued_at)
           VALUES (?1, 'care', ?2, ?3, ?4, ?5, CASE WHEN EXISTS (SELECT 1 FROM care_leave WHERE id = ?2) THEN NULL ELSE ?5 END)`,
        )
        .bind(made.application, id, made.part, made.fromFrappe ? 1 : 0, made.at),
  },
} as const;

/** Applications of leave deleted in the console, waiting to be cancelled in Frappe; refused ones wait for the hour. */
export const cancelling = (db: D1Database, errored: number) =>
  db
    .prepare(
      `SELECT DISTINCT leave_kind, leave_id FROM hr_leave_links
       WHERE cancel_queued_at IS NOT NULL AND (cancel_error IS NULL OR ?1 = 1) LIMIT 20`,
    )
    .bind(errored);

/** Applications of deleted leave Frappe has not cancelled in a day, with why. */
export const staleCancels = (db: D1Database, before: string) =>
  db
    .prepare(
      `SELECT application, cancel_error FROM hr_leave_links
       WHERE cancel_queued_at IS NOT NULL AND cancel_queued_at < ?1`,
    )
    .bind(before);

/** Why Frappe refused to cancel a deleted leave's applications, kept for the hour's retry and the task. */
export const cancelRefused = (db: D1Database, kind: string, id: string, error: string) =>
  db
    .prepare(
      "UPDATE hr_leave_links SET cancel_error = ?3 WHERE leave_kind = ?1 AND leave_id = ?2 AND cancel_queued_at IS NOT NULL",
    )
    .bind(kind, id, error);
