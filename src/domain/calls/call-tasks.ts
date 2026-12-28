// What the assistant's calls leave Care to do (docs/decisions/0441-calls-in-the-flows.md): someone who asked for a
// person, and a call nobody can say was made, or what was said on it. Each goes once a call to them is logged that
// reached them, or they ask us not to call.

import { THEIR_OWN_RESULTS } from "../../policy/calls.ts";
import { answeredNotKnown, leftToCareSql, type CallGroup } from "../messages/calls-that-hold.ts";

/** How long a call may be placed with no word of it, and be under way with no result, before Care are asked to call. */
const NO_WORD = "-30 minutes";
const NO_RESULT = "-1 day";

const talkedOf = THEIR_OWN_RESULTS.map((result) => `'${result}'`).join(", ");

/**
 * `from`: when the call was, which a call logged after it settles; `since`: when the task began to wait; `dueBy`: when it is
 * due at the latest, whatever its allowance.
 */
const callTask = (
  group: CallGroup,
  { from, since = from, dueBy = "NULL" }: { readonly from: string; readonly since?: string; readonly dueBy?: string },
  facts: string,
  rule: string,
): string =>
  `SELECT '${group}' AS "group", c.id AS id, c.person_id AS person_id, pe.name AS person_name, NULL AS detail,
         ${facts} AS facts, ${since} AS since, ${dueBy} AS due_by, '' AS episode
    FROM calls c JOIN people pe ON pe.id = c.person_id
   WHERE (${rule}) AND pe.erased_at IS NULL AND ${leftToCareSql(group, "c", from)}`;

/** What a call leaves them waiting for, by its task. */
const WAITS = {
  asked_for_person: (c: string) =>
    `${c}.state = 'ended' AND (${c}.result = 'asked_for_person' OR ${c}.call_back_at IS NOT NULL) AND ${c}.passed IS NOT 'taken'`,
  // Whoever took the call: what is wrong with a patch is seen to, not only heard.
  told_problem: (c: string) => `${c}.told_problem = 1 AND ${c}.result <> 'asked_not_to_be_called'`,
} as const;

/**
 * One for each person, however often they call about it: it waits since the first time, and has what they said the last. One
 * they made before `?1`, when a task that began then has lapsed off the board, is no part of a later one's: that would lapse
 * with it. `due`: when one of their calls is to be answered by, the first of which the task is due at.
 */
function oneTask(group: keyof typeof WAITS, due: (asked: string) => string): string {
  const still = (c: string): string =>
    `${c}.person_id = c.person_id AND (${c}.ended_at >= ?1) = (c.ended_at >= ?1) AND ${WAITS[group](c)}
       AND ${leftToCareSql(group, c, `${c}.ended_at`)}`;
  const ofTheLast = (what: string, where: string): string =>
    `(SELECT ${what} FROM calls newer WHERE ${still("newer")} AND ${where} ORDER BY newer.ended_at DESC, newer.id DESC LIMIT 1)`;
  return callTask(
    group,
    { from: "c.ended_at", dueBy: `(SELECT MIN(${due("asked")}) FROM calls asked WHERE ${still("asked")})` },
    `json_object('note', ${ofTheLast("newer.note", "newer.note IS NOT NULL")},
       'to_us', json(${ofTheLast("IIF(newer.made_to_us = 1, 'true', 'false')", "TRUE")}))`,
    `${WAITS[group]("c")} AND NOT EXISTS (SELECT 1 FROM calls older WHERE ${still("older")}
       AND (older.ended_at, older.id) < (c.ended_at, c.id))`,
  );
}
/** The time they gave to be called back at, or `?2` hours from a call that gave none: the group's allowance. */
export const ASKED_FOR_PERSON = oneTask(
  "asked_for_person",
  (c) =>
    `IIF(${c}.call_back_at > ${c}.ended_at, ${c}.call_back_at,
       strftime('%Y-%m-%dT%H:%M:%fZ', ${c}.ended_at, '+' || ?2 || ' hours'))`,
);
export const TOLD_PROBLEM = oneTask("told_problem", (c) => `NULLIF(${c}.call_back_at, ${c}.ended_at)`);

/** Whether they called again about the task snoozed in the row `s` of task_snoozes, on a call kept since it was. */
export const askedAgainSql = (s: string): string =>
  (Object.keys(WAITS) as (keyof typeof WAITS)[])
    .map(
      (group) => `(${s}.task_group = '${group}' AND EXISTS (SELECT 1 FROM calls told
       JOIN calls newer ON newer.person_id = told.person_id WHERE told.id = ${s}.subject_id AND ${WAITS[group]("newer")}
         AND COALESCE(newer.settled_at, newer.ended_at) > ${s}.snoozed_at))`,
    )
    .join(" OR ");

/** The tasks a call to us can leave Care, as ledToSql names them. */
export const LED_TO = ["told_problem", "asked_for_person", "call_not_known"] as const satisfies readonly CallGroup[];

/** One of them, and whether what the call asked for is still to be done. */
export interface LedTo {
  readonly group: (typeof LED_TO)[number];
  readonly open: boolean;
}

/** A column for each of the tasks the call to us `c` led to: 1 while it is still to be done, NULL for none. */
export const ledToSql = (c: string): string =>
  LED_TO.map((group) => {
    const [is, from] =
      group === "call_not_known" ? [answeredNotKnown(c), `${c}.placed_at`] : [WAITS[group](c), `${c}.ended_at`];
    return `IIF(${is}, ${leftToCareSql(group, c, from)}, NULL) AS led_to_${group}`;
  }).join(",\n    ");

export type LedToRow = Readonly<Record<`led_to_${LedTo["group"]}`, number | null>>;
export const ledTo = (row: LedToRow): LedTo[] =>
  LED_TO.flatMap((group) => {
    const open = row[`led_to_${group}`];
    return open === null ? [] : [{ group, open: open === 1 }];
  });

const placedPlus = (wait: string): string => `strftime('%Y-%m-%dT%H:%M:%fZ', c.placed_at, '${wait.replace("-", "+")}')`;
const placedBefore = (ago: string): string => `c.placed_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '${ago}')`;

/** Whether the call `c` is one nobody can say was made. The Timeline has a line for each (../timeline/call-lines.ts). */
export const NOT_CONFIRMED = `c.state IN ('placing', 'placed') AND ${placedBefore(NO_WORD)}
     AND (c.state = 'placing' OR ${placedBefore(NO_RESULT)})`;

/** Whether they were talked to on the call `c`, as far as anyone can tell. A wrong number is somebody else's. */
export const talkedSql = (c: string): string =>
  `(${answeredNotKnown(c)} OR ${c}.state = 'ended' AND ${c}.result IN (${talkedOf}))`;

/** One that may be an erased person's, or that nobody could read: that somebody called us, and nothing of who or what. */
const NOBODYS_CALL = `SELECT 'call_not_known' AS "group", h.id AS id, NULL AS person_id, NULL AS person_name, NULL AS detail,
         json_object('to_us', json('true')) AS facts, h.settled_at AS since, NULL AS due_by, '' AS episode
    FROM calls_to_us h
   WHERE h.maybe_erased = 1 AND h.settled_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM task_closures t WHERE t.task_group = 'call_not_known' AND t.subject_id = h.id)`;

export const CALLS_NOT_KNOWN = `${callTask(
  "call_not_known",
  {
    from: "c.placed_at",
    since: `CASE c.state WHEN 'placing' THEN ${placedPlus(NO_WORD)} WHEN 'placed' THEN ${placedPlus(NO_RESULT)}
       ELSE c.ended_at END`,
  },
  "json_object('to_us', json(IIF(c.made_to_us = 1, 'true', 'false')))",
  `(${NOT_CONFIRMED}) OR (${answeredNotKnown("c")})`,
)}
  UNION ALL ${NOBODYS_CALL}`;
