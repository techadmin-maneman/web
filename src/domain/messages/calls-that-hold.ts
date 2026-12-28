// A call that may hold a wish that we stop, and that nobody has read (docs/decisions/0457-an-agent-for-each-kind-of-call.md).
// It holds what that wish would stop until Care have reached them, whom the same rule here asks to call.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { REACHED_THEM } from "../../policy/leads.ts";
import { mayBeCalledSql, noStopStandsSql } from "./call-stops.ts";

const reachedThem = REACHED_THEM.map((outcome) => `'${outcome}'`).join(", ");

/** What a call leaves Care to do. */
export type CallGroup = "asked_for_person" | "told_problem" | "call_not_known";

/**
 * That whoever was on the call `c` may be called about it: one who rang us may be whatever they asked before, unless they
 * have asked us to stop since. One of ours that nobody can tell of stays Care's whatever bars our calls alone, as the tick
 * about a patch or a number found to be somebody else's: neither stops our messages.
 */
const mayHearSql = (group: CallGroup, c: string, from: string): string =>
  `IIF(${c}.made_to_us = 1, NOT EXISTS (SELECT 1 FROM call_stops since WHERE since.person_id = ${c}.person_id AND since.at >= ${from}),
     NOT ${askedNotSql(`${c}.person_id`)} AND ${(group === "call_not_known" ? noStopStandsSql : mayBeCalledSql)(`${c}.person_id`)})`;

/**
 * That nobody closed the task of the call `c`: one asking for a person is of every call of theirs kept before it was closed.
 * One read only after that is not, however long before it they called, as nobody had seen it.
 */
const notClosedSql = (group: CallGroup, c: string, from: string): string =>
  group === "call_not_known"
    ? `NOT EXISTS (SELECT 1 FROM task_closures t WHERE t.task_group = '${group}' AND t.subject_id = ${c}.id)`
    : `NOT EXISTS (SELECT 1 FROM calls told JOIN task_closures t ON t.task_group = '${group}' AND t.subject_id = told.id
         WHERE told.person_id = ${c}.person_id AND (told.id = ${c}.id OR t.closed_at >= COALESCE(${c}.settled_at, ${from})))`;

/** Whether a call logged with the person whose ID `person` is reached them, at `from` or since. */
export const reachedSinceSql = (person: string, from: string): string =>
  `EXISTS (SELECT 1 FROM lead_contacts l WHERE l.person_id = ${person} AND l.at >= ${from} AND l.outcome IN (${reachedThem}))`;

/**
 * That call `c` is left to Care: its person has not asked us to stop, and since `from` nobody has reached them, nor closed
 * its task.
 */
export const leftToCareSql = (group: CallGroup, c: string, from: string): string =>
  `${mayHearSql(group, c, from)} AND NOT ${reachedSinceSql(`${c}.person_id`, from)}
     AND ${notClosedSql(group, c, from)}`;

/** Whether they answered the call `c` and nobody can tell what they said: it may have been not to be called again. */
export const answeredNotKnown = (c: string): string =>
  `${c}.state = 'ended' AND ${c}.result = 'failed' AND ${c}.seconds > 0`;

/**
 * The same, or one with no word of what became of it, left to Care: no other call of theirs goes, nor a promotional
 * message, until somebody has reached them, or the call is read.
 */
export const holdsNextSql = (c: string): string =>
  `(${c}.state IN ('placing', 'placed') OR ${answeredNotKnown(c)})
   AND ${leftToCareSql("call_not_known", c, `${c}.placed_at`)}`;

/** Whether a call to the person whose ID `person` is holds their messages, but for those that go (src/config/message-kinds.ts). */
export const heldByCallSql = (person: string): string =>
  `EXISTS (SELECT 1 FROM calls held WHERE held.person_id = ${person} AND ${holdsNextSql("held")})`;

/** Whether the flow's run `r` is about a visit that stands and starts after `now`: ops' own words about it go meanwhile. */
export const visitAheadSql = (r: string, now: string): string =>
  `(${r}.subject_kind = 'appointment' AND EXISTS (SELECT 1 FROM appointments ahead WHERE ahead.id = ${r}.subject_id
     AND ahead.deleted_at IS NULL AND ${statusIn("ahead.status", VISIT_LIVE)} AND ahead.window_start > ${now}))`;
