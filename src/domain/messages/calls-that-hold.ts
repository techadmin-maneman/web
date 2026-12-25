// A call that may hold a wish that we stop, and that nobody has read (docs/decisions/0457-an-agent-for-each-kind-of-call.md).

import { REACHED_THEM } from "../../policy/leads.ts";

const reachedThem = REACHED_THEM.map((outcome) => `'${outcome}'`).join(", ");

/** What a call leaves Care to do. */
export type CallGroup = "asked_for_person" | "call_not_known";

/** That nobody has reached whoever call `c` was to since `from`, nor closed its task. */
export const isOpenSql = (group: CallGroup, c: string, from: string): string =>
  `NOT EXISTS (SELECT 1 FROM lead_contacts l
       WHERE l.person_id = ${c}.person_id AND l.at >= ${from} AND l.outcome IN (${reachedThem}))
     AND NOT EXISTS (SELECT 1 FROM task_closures t WHERE t.task_group = '${group}' AND t.subject_id = ${c}.id)`;

/** Whether they answered the call `c` and nobody can tell what they said: it may have been not to be called again. */
export const answeredNotKnown = (c: string): string =>
  `${c}.state = 'ended' AND ${c}.result = 'failed' AND ${c}.seconds > 0`;

/**
 * The same, or one with no word of what became of it, with nobody having reached them since: no other call of theirs goes,
 * nor a flow's message, until somebody has, or the call is read.
 */
export const holdsNextSql = (c: string): string =>
  `(${c}.state IN ('placing', 'placed') OR ${answeredNotKnown(c)})
   AND ${isOpenSql("call_not_known", c, `${c}.placed_at`)}`;

/** Whether a call to the person whose ID `person` is holds what a flow would send them next. */
export const heldByCallSql = (person: string): string =>
  `EXISTS (SELECT 1 FROM calls held WHERE held.person_id = ${person} AND ${holdsNextSql("held")})`;
