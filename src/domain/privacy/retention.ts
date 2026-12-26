// What the retention periods let go of (src/policy/retention.ts), a few at a time, from the cron's hourly job:
// dormant people who never became clients, erased as any erasure is; check-in coordinates once no no-show charge can
// still be disputed; waitlist entries a year after their area launched; and the rows of the tables that only grew.

import { launchConsentAtSql } from "../booking/city-waitlist.ts";
import {
  AUDIT_LOG_MONTHS,
  CHECKIN_COORDINATES_GRACE_DAYS,
  DORMANT_MONTHS,
  monthsBefore,
  PURGED_PER_RUN,
  RAZORPAY_EVENT_MONTHS,
  RESOLVED_ALERT_MONTHS,
  SENT_MESSAGE_MONTHS,
  STRANGER_CHAT_MONTHS,
  WAITLIST_AFTER_LAUNCH_MONTHS,
} from "../../policy/retention.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { expiredMessagesStatement, leaveRunsStatement } from "../messages/queued-messages.ts";
import { latestConsentSql } from "./consents.ts";

/** The pincodes launched before the cut-off bound at `before`, as SQL. */
const launchedBefore = (before: string): string =>
  `SELECT pincode FROM serviceable_pincodes WHERE served = 1 AND launched_at IS NOT NULL AND launched_at < ${before}`;

/**
 * People who never had a visit or a payment (`client_since`, which a visit's write stamps, and migration 0099's
 * triggers for a payment), are on no waitlist (a place by city counts only where they agreed to hear from us, and one by
 * pincode until a year after its launch), and have done nothing with us since `DORMANT_MONTHS` ago: no booking held, no
 * form sent, no sign-in, no try-on, no message. The oldest first.
 */
export async function dormantPeople(db: D1Database, now: Date, limit: number): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id FROM people p
       WHERE p.erased_at IS NULL AND p.client_since IS NULL AND p.created_at < ?1
         AND NOT EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.person_id = p.id
           AND iif(w.pincode IS NULL, ${launchConsentAtSql("p.id")} IS NOT NULL,
             w.pincode NOT IN (${launchedBefore("?3")})))
         AND NOT EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = p.id AND h.created_at >= ?1)
         AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.person_id = p.id AND l.created_at >= ?1)
         AND NOT EXISTS (SELECT 1 FROM tryon_jobs t WHERE t.person_id = p.id AND t.created_at >= ?1)
         AND NOT EXISTS (SELECT 1 FROM conversations c JOIN chat_messages m ON m.conversation_id = c.id
           WHERE c.person_id = p.id AND m.direction = 'in' AND m.sent_at >= ?1)
         AND NOT EXISTS (
           SELECT 1 FROM sessions s WHERE s.subject_kind = 'client' AND s.subject_id = p.id AND s.last_seen_at >= ?1)
       ORDER BY p.created_at LIMIT ?2`,
    )
    .bind(monthsBefore(now, DORMANT_MONTHS), limit, monthsBefore(now, WAITLIST_AFTER_LAUNCH_MONTHS))
    .all<{ id: string }>();
  return results.map((row) => row.id);
}

/**
 * Blanks the coordinates of check-ins no no-show charge can still be disputed over: older than the dispute window and
 * a week's grace, and not the evidence of a case still to rule on, ruled within that time, or disputed and open.
 * Returns how many.
 */
export async function blankOldCoordinates(db: D1Database, now: Date, disputeWindowDays: number): Promise<number> {
  const before = new Date(now.getTime() - (disputeWindowDays + CHECKIN_COORDINATES_GRACE_DAYS) * DAY_MS).toISOString();
  const result = await db
    .prepare(
      `UPDATE checkins SET lat = NULL, lng = NULL, accuracy_m = NULL
       WHERE lat IS NOT NULL AND created_at < ?1
         AND NOT EXISTS (
           SELECT 1 FROM no_show_cases n WHERE n.checkin_id = checkins.id
             AND (n.decision = 'undecided' OR n.decided_at >= ?1
                  OR EXISTS (SELECT 1 FROM no_show_disputes d WHERE d.case_id = n.id AND d.ruling IS NULL)))`,
    )
    .bind(before)
    .run();
  return result.meta.changes;
}

/**
 * Deletes the waitlist entries of areas launched over a year ago, and of cities first launched then. One whose launch box
 * was left empty stays as long as the person's record does, unless they have answered since: it is the only word of that
 * no, which keeps every later launch from them (../booking/city-waitlist.ts). Returns how many.
 */
export async function dropLaunchedWaitlist(db: D1Database, now: Date): Promise<number> {
  const result = await db
    .prepare(
      `DELETE FROM waitlist_entries WHERE (pincode IN (${launchedBefore("?1")})
         AND NOT (launch_alert = 0 AND ${latestConsentSql("waitlist_entries.person_id", "whatsapp_launches")} IS NULL))
       OR (pincode IS NULL AND city IN (
         SELECT city FROM serviceable_pincodes WHERE served = 1 AND launched_at IS NOT NULL AND launched_at < ?1))`,
    )
    .bind(monthsBefore(now, WAITLIST_AFTER_LAUNCH_MONTHS))
    .run();
  return result.meta.changes;
}

// The closed chats of numbers we never knew, nor any technician's, that no city matter names; ?1 the cut-off. One taken
// off a client it was linked to by mistake counts its year from then, and goes once its archive file has.
const STRANGER_CHATS = `SELECT c.id FROM conversations c INDEXED BY conversations_by_state
  WHERE c.state = 'closed' AND c.last_message_at < ?1 AND c.person_id IS NULL AND c.updated_at < ?1
    AND c.archive_key IS NULL
    AND NOT EXISTS (SELECT 1 FROM technicians t WHERE t.mobile_e164 = c.mobile_e164)
    AND NOT EXISTS (SELECT 1 FROM city_matters m WHERE m.conversation_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM client_reports r WHERE r.conversation_id = c.id)
  ORDER BY c.last_message_at LIMIT ?2`;

// The runs of flows that ended before ?1, the oldest first. No start reaches back so far, so none is entered again.
const ENDED_RUNS = "SELECT id FROM flow_runs WHERE ended_at < ?1 ORDER BY ended_at LIMIT ?2";

/**
 * The archive files of chats that are nobody's, past a stranger's year: a client's once, archived before the chat was
 * taken off them (../care/instagram-client.ts). Each file goes before the row that names it. How many went.
 */
export async function dropStrangersArchives(db: D1Database, backups: R2Bucket, now: Date): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT id, archive_key FROM conversations WHERE person_id IS NULL AND archive_key IS NOT NULL
         AND last_message_at < ?1 AND updated_at < ?1 LIMIT ?2`,
    )
    .bind(monthsBefore(now, STRANGER_CHAT_MONTHS), PURGED_PER_RUN)
    .all<{ id: string; archive_key: string }>();
  for (const { id, archive_key: key } of results) {
    await backups.delete(key);
    await db.prepare("UPDATE conversations SET archive_key = NULL WHERE id = ?1 AND person_id IS NULL").bind(id).run();
  }
  return results.length;
}

/**
 * The rows of the tables that only grew, past their periods, a run's worth of each, the oldest first: resolved
 * alerts, Razorpay's event IDs, strangers' closed chats, messages sent that nothing holds as evidence, the runs of flows
 * that ended with their steps, and the audit log past its two years; and what a team said of a call that is gone. How
 * many went.
 */
export async function dropExpired(db: D1Database, now: Date): Promise<number> {
  const before = (months: number) => monthsBefore(now, months);
  const results = await db.batch([
    db
      .prepare(
        `DELETE FROM alerts WHERE id IN (
           SELECT id FROM alerts INDEXED BY alerts_resolved WHERE resolved_at < ?1 ORDER BY resolved_at LIMIT ?2)`,
      )
      .bind(before(RESOLVED_ALERT_MONTHS), PURGED_PER_RUN),
    db
      .prepare(
        `DELETE FROM razorpay_events WHERE event_id IN (
           SELECT event_id FROM razorpay_events WHERE received_at < ?1 ORDER BY received_at LIMIT ?2)`,
      )
      .bind(before(RAZORPAY_EVENT_MONTHS), PURGED_PER_RUN),
    // Their photographs are left with no message, which the hourly job deletes with their files.
    db
      .prepare(`UPDATE chat_photos SET message_id = NULL WHERE conversation_id IN (${STRANGER_CHATS})`)
      .bind(before(STRANGER_CHAT_MONTHS), PURGED_PER_RUN),
    db
      .prepare(`DELETE FROM chat_messages WHERE conversation_id IN (${STRANGER_CHATS})`)
      .bind(before(STRANGER_CHAT_MONTHS), PURGED_PER_RUN),
    // The number or account it came from, kept on its tasks that left the board, goes with it.
    db
      .prepare(
        `UPDATE task_exits SET subject = NULL, reason = NULL, facts = NULL
         WHERE task_group IN ('unanswered_chat', 'lead_chat') AND subject_id IN (${STRANGER_CHATS})`,
      )
      .bind(before(STRANGER_CHAT_MONTHS), PURGED_PER_RUN),
    db
      .prepare(`DELETE FROM conversations WHERE id IN (${STRANGER_CHATS})`)
      .bind(before(STRANGER_CHAT_MONTHS), PURGED_PER_RUN),
    expiredMessagesStatement(db, before(SENT_MESSAGE_MONTHS), PURGED_PER_RUN),
    // A message kept as evidence is left with no run.
    leaveRunsStatement(db, ENDED_RUNS, [before(SENT_MESSAGE_MONTHS), PURGED_PER_RUN]),
    // So is a call, kept with its client's chat.
    db
      .prepare(`UPDATE calls SET flow_run_id = NULL WHERE flow_run_id IN (${ENDED_RUNS})`)
      .bind(before(SENT_MESSAGE_MONTHS), PURGED_PER_RUN),
    db
      .prepare(`DELETE FROM flow_steps_done WHERE run_id IN (${ENDED_RUNS})`)
      .bind(before(SENT_MESSAGE_MONTHS), PURGED_PER_RUN),
    db.prepare(`DELETE FROM flow_runs WHERE id IN (${ENDED_RUNS})`).bind(before(SENT_MESSAGE_MONTHS), PURGED_PER_RUN),
    db
      .prepare("DELETE FROM audit_log WHERE id IN (SELECT id FROM audit_log WHERE at < ?1 ORDER BY at LIMIT ?2)")
      .bind(before(AUDIT_LOG_MONTHS), PURGED_PER_RUN),
    // An erasure takes both: these are of one made by a release that knows of no reviews (docs/runbook/calls.md).
    db
      .prepare(
        `DELETE FROM call_reviews WHERE id IN (
           SELECT r.id FROM call_reviews r WHERE NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = r.call_id) LIMIT ?1)`,
      )
      .bind(PURGED_PER_RUN),
  ]);
  return results.reduce((sum, result) => sum + result.meta.changes, 0);
}
