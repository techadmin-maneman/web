// A chat past its reply-by time, as a Customer Care task (docs/decisions/0132-the-reply-clock.md): read with the
// board's other queues (src/domain/ops/tasks.ts), and kept once the reply clock has run out
// (../leads/lead-tasks.ts' dueByTheClock).

import { CALL_TO_AGREE } from "../calls/ask-task.ts";
import { ASKED_FOR_PERSON, askedAgainSql, CALLS_NOT_KNOWN, TOLD_PROBLEM } from "../calls/call-tasks.ts";
import { TOLD_BOOKED, TOLD_MOVED } from "../calls/late-yes-tasks.ts";
import type { SqlValue } from "../../lib/sql.ts";
import type { Slas, TaskGroup } from "../../policy/tasks.ts";
import { HEARD_FROM_QUEUE } from "../attribution/heard-from-task.ts";
import { CITY_MATTERS_OPEN } from "./city-matters.ts";
import { REMEDIES_AWAITING } from "./remedies.ts";
import { MESSAGES_UNDELIVERED } from "./undelivered-messages.ts";
import { growthHasSql } from "../clients/leads.ts";
import { chatAnsweredOn, owedAnAnswer } from "./waiting-chats.ts";

/**
 * Every chat waiting on us: open, with no reply gone through since the client last wrote but the after-hours one, and
 * no call logged since that reached them: one answers it as a reply would. One closed as its client left the number
 * waits too. A lead's is Growth's, once one of them has the lead (../leads/lead-tasks.ts).
 */
const CHATS_WAITING = `SELECT 'unanswered_chat' AS "group", c.id AS id, c.person_id AS person_id,
     pe.name AS person_name, ${chatAnsweredOn("c", "pe")}, c.last_inbound_at AS since, NULL AS due_by, '' AS episode
  FROM conversations c LEFT JOIN people pe ON pe.id = c.person_id
 WHERE ${owedAnAnswer("c")} AND NOT ${growthHasSql("c.person_id")}`;

/**
 * An erasure Care finish by hand in the CRM: the record found by its lead ID, or by the person's ID where the lead
 * was never kept or has changed, deleted, then deleted again from the recycle bin, which keeps the old name and
 * number. Any calls of theirs are named too, for their provider to delete its copy. From the erasure until Care close it.
 */
const ERASURES_TO_FOLLOW_UP = `SELECT 'erasure_follow_up' AS "group", f.person_id AS id, f.person_id AS person_id,
         pe.name AS person_name, pe.zoho_lead_id AS detail, json_object('lead', pe.zoho_lead_id, 'person', f.person_id, 'calls', json(f.calls)) AS facts,
         f.erased_at AS since, NULL AS due_by, '' AS episode
    FROM erasure_follow_ups f JOIN people pe ON pe.id = f.person_id
   WHERE NOT EXISTS (SELECT 1 FROM task_closures c WHERE c.task_group = 'erasure_follow_up' AND c.subject_id = f.person_id)`;

/** What ends a snooze of a task a call left Care, with the queues the board reads (../ops/task-snoozes.ts). */
export { askedAgainSql };

/**
 * The board's queues from Customer Care's work: a chat waiting on us, kept once its reply-by time passes; a message
 * WhatsApp refused, until Care have told the client another way (./undelivered-messages.ts); what the assistant's
 * calls leave them (../calls/call-tasks.ts), and Growth to agree to (../calls/ask-task.ts); a matter sent to a
 * city (./city-matters.ts); and a remedy awaiting a manager (./remedies.ts); and an erasure Care finish in the CRM;
 * and a client consulted whom nobody has asked how they heard of us (../attribution/heard-from-task.ts).
 */
export const CARE_QUEUES: readonly {
  readonly group: TaskGroup;
  readonly sql: string;
  readonly binds?: (at: {
    readonly lapsedBefore: string;
    readonly now: string;
    readonly sla: Slas;
  }) => readonly SqlValue[];
}[] = [
  { group: "unanswered_chat", sql: CHATS_WAITING },
  { group: "message_undelivered", sql: MESSAGES_UNDELIVERED },
  { group: "asked_for_person", sql: ASKED_FOR_PERSON, binds: (at) => [at.lapsedBefore, at.sla.asked_for_person] },
  { group: "told_problem", sql: TOLD_PROBLEM, binds: (at) => [at.lapsedBefore] },
  { group: "told_booked", sql: TOLD_BOOKED, binds: (at) => [at.now, at.lapsedBefore] },
  { group: "told_moved", sql: TOLD_MOVED, binds: (at) => [at.now, at.lapsedBefore] },
  { group: "call_not_known", sql: CALLS_NOT_KNOWN },
  CALL_TO_AGREE,
  { group: "city_matter", sql: CITY_MATTERS_OPEN },
  { group: "remedy_approval", sql: REMEDIES_AWAITING },
  { group: "erasure_follow_up", sql: ERASURES_TO_FOLLOW_UP },
  HEARD_FROM_QUEUE,
];
