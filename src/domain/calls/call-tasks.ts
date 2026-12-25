// What the assistant's calls leave Care to do (docs/decisions/0441-calls-in-the-flows.md): someone who asked for a
// person, and a call nobody can say was made, or what was said on it. Each goes once a call to them is logged that
// reached them, or they ask us not to call.

import { askedNotSql } from "../../lib/asked-not.ts";
import { SAID_RESULTS } from "../../policy/calls.ts";
import { REACHED_THEM } from "../../policy/leads.ts";
import { mayBeCalledSql } from "../messages/call-stops.ts";

/** How long a call may be placed with no word of it, and be under way with no result, before Care are asked to call. */
const NO_WORD = "-30 minutes";
const NO_RESULT = "-1 day";

const reachedThem = REACHED_THEM.map((outcome) => `'${outcome}'`).join(", ");

const talkedOf = SAID_RESULTS.flatMap((result) => (result === "wrong_number" ? [] : `'${result}'`)).join(", ");

type CallGroup = "asked_for_person" | "call_not_known";

/** That nobody has reached whoever call `c` was to since `from`, nor closed its task. */
const isOpenSql = (group: CallGroup, c: string, from: string): string =>
  `NOT EXISTS (SELECT 1 FROM lead_contacts l
       WHERE l.person_id = ${c}.person_id AND l.at >= ${from} AND l.outcome IN (${reachedThem}))
     AND NOT EXISTS (SELECT 1 FROM task_closures t WHERE t.task_group = '${group}' AND t.subject_id = ${c}.id)`;

/** `from`: when the call was, which a call logged after it settles; `since`: when the task began to wait. */
const callTask = (
  group: CallGroup,
  { from, since = from }: { readonly from: string; readonly since?: string },
  facts: string,
  rule: string,
): string =>
  `SELECT '${group}' AS "group", c.id AS id, c.person_id AS person_id, pe.name AS person_name, NULL AS detail,
         ${facts} AS facts, ${since} AS since, NULL AS due_by, '' AS episode
    FROM calls c JOIN people pe ON pe.id = c.person_id
   WHERE (${rule}) AND pe.erased_at IS NULL AND NOT ${askedNotSql("c.person_id")} AND ${mayBeCalledSql("c.person_id")}
     AND ${isOpenSql(group, "c", from)}`;

export const ASKED_FOR_PERSON = callTask(
  "asked_for_person",
  { from: "c.ended_at" },
  "json_object('note', c.note)",
  "c.state = 'ended' AND c.result = 'asked_for_person'",
);

const placedPlus = (wait: string): string => `strftime('%Y-%m-%dT%H:%M:%fZ', c.placed_at, '${wait.replace("-", "+")}')`;
const placedBefore = (ago: string): string => `c.placed_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '${ago}')`;

/** Whether the call `c` is one nobody can say was made. The Timeline has a line for each (../timeline/call-lines.ts). */
export const NOT_CONFIRMED = `c.state IN ('placing', 'placed') AND ${placedBefore(NO_WORD)}
     AND (c.state = 'placing' OR ${placedBefore(NO_RESULT)})`;

/** Whether they answered the call `c` and nobody can tell what they said: it may have been not to be called again. */
const answeredNotKnown = (c: string): string => `${c}.state = 'ended' AND ${c}.result = 'failed' AND ${c}.seconds > 0`;

/**
 * The same, or one with no word of what became of it, with nobody having reached them since: no other call of theirs goes,
 * nor a flow's message, until somebody has, or the call is read.
 */
export const holdsNextSql = (c: string): string =>
  `(${c}.state IN ('placing', 'placed') OR ${answeredNotKnown(c)})
   AND ${isOpenSql("call_not_known", c, `${c}.placed_at`)}`;

/** Whether a call to the person whose ID `person` is holds what a flow would do next to reach them. */
export const heldByCallSql = (person: string): string =>
  `EXISTS (SELECT 1 FROM calls held WHERE held.person_id = ${person} AND ${holdsNextSql("held")})`;

/** Whether they were talked to on the call `c`, as far as anyone can tell. A wrong number is somebody else's. */
export const talkedSql = (c: string): string =>
  `(${answeredNotKnown(c)} OR ${c}.state = 'ended' AND ${c}.result IN (${talkedOf}))`;

export const CALLS_NOT_KNOWN = callTask(
  "call_not_known",
  {
    from: "c.placed_at",
    since: `CASE c.state WHEN 'placing' THEN ${placedPlus(NO_WORD)} WHEN 'placed' THEN ${placedPlus(NO_RESULT)}
       ELSE c.ended_at END`,
  },
  "json_object()",
  `(${NOT_CONFIRMED}) OR (${answeredNotKnown("c")})`,
);
