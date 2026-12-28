// How an AI call is counted in its week (docs/decisions/0465-calls-reviewed.md): once whatever its tries, on the day in
// India of the first, by the version of its kind it went on. Once its person is erased a tally stands in for it.

import { indiaDateSql } from "../../lib/india-time.ts";
import { HUNG_UP, SAID_RESULTS } from "../../policy/calls.ts";
import { cityOfId, withinReach } from "../clients/places.ts";

const SAID = SAID_RESULTS.map((result) => `'${result}'`).join(", ");

/**
 * That its provider took call `c`, on this try or one before: one it refused, or never answered of, is not placed. Nor is
 * one to us that they hung up before a word, which waited on nobody.
 */
const placedSql = (c: string): string =>
  `(${c}.kind_id IS NOT NULL AND ${c}.placed_at IS NOT NULL AND ${c}.result IS NOT '${HUNG_UP}'
    AND (${c}.first_placed_at IS NOT NULL OR ${c}.provider_call_id IS NOT NULL))`;

/** That somebody took call `c`: voicemail, no answer, and a call that failed before anybody spoke are nobody. */
export const answeredSql = (c: string): string =>
  `(${c}.state = 'ended' AND (${c}.result IN (${SAID}) OR (${c}.result = 'failed' AND ${c}.seconds > 0)))`;

/** What the version of its kind that call `c` went on holds. */
const heldSql = (c: string, what: string): string =>
  `(SELECT ${what} FROM call_kind_versions v WHERE v.kind_id = ${c}.kind_id AND v.version = ${c}.kind_version)`;
export const lowBelowSql = (c: string): string => heldSql(c, "v.shape ->> '$.low_below'");
/** When call `c` was first placed: its week never changes for another try. The index calls_by_kind has it as written. */
const firstPlacedSql = (c: string): string => `COALESCE(${c}.first_placed_at, ${c}.placed_at)`;

/** Whether call `c` came to the answer its version is made for; NULL where that has none. */
const workedSql = (c: string): string => {
  const is = heldSql(c, "v.worked ->> '$.is'");
  return `IIF(${is} IS NULL, NULL, ${answeredSql(c)}
    AND COALESCE(${c}.answers -> ('$."' || ${heldSql(c, "v.worked ->> '$.key'")} || '"') IN (${is}, json_quote(${is})), 0))`;
};

/** What each call counts as, by the names a tally keeps it under. */
const AS_COUNTED = `c.kind_id AS kind_id, c.kind_version AS kind_version, ${indiaDateSql(firstPlacedSql("c"))} AS placed_on,
  ${answeredSql("c")} AS answered, ${workedSql("c")} AS worked, c.score_now AS score, c.broken_now AS broken,
  COALESCE(c.judged -> '$.lines', '{}') AS lines, c.cost_cents AS cost_cents`;

/** Leaves the count of each call of someone being erased, before their city and their calls go. */
export const tallyCalls = (db: D1Database, personId: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO call_tallies (id, city, kind_id, kind_version, placed_on, answered, worked, score, broken, lines, cost_cents)
       SELECT lower(hex(randomblob(16))), ${cityOfId("call", "c.id")}, ${AS_COUNTED}
       FROM calls c WHERE c.person_id = ?1 AND ${placedSql("c")}`,
    )
    .bind(personId);

/** The calls somebody may see: for each team, everywhere or in the cities named. */
export interface TeamSeen {
  readonly team: string;
  readonly cities: string | null;
}

/** That a call of a kind of the team `team` is seen, by the teams bound at `seen` as JSON; `cityIn` holds one to its cities. */
const seenBy = (team: string, seen: string, cityIn: (cities: string) => string): string =>
  `EXISTS (SELECT 1 FROM json_each(${seen}) t WHERE t.value ->> '$.team' = ${team} AND ${cityIn("(t.value ->> '$.cities')")})`;
export const callSeenSql = (c: string, team: string, seen: string): string =>
  seenBy(team, seen, (cities) => withinReach("call", c, cities));

const tallySeen = seenBy(
  "k.team",
  "?1",
  (cities) => `(${cities} IS NULL OR t.city IN (SELECT value FROM json_each(${cities})))`,
);
/** When a day bound at `day` begins in India. */
const begins = (day: string): string => `strftime('%Y-%m-%dT%H:%M:%fZ', ${day}, '-330 minutes')`;

/**
 * Every call seen, and each tally, of the days from ?2 up to ?3, as `counted`; ?1 binds the teams (TeamSeen, as JSON).
 * The cross joins keep each kind first, so its calls are found by its days and no others are read.
 */
export const COUNTED = `counted AS (
  SELECT ${AS_COUNTED},
    ${answeredSql("c")} AND c.reviewed_at IS NULL AND (c.broken_now > 0 OR COALESCE(c.score_now < ${lowBelowSql("c")}, 0)) AS low_waiting
  FROM call_kinds k CROSS JOIN calls c ON c.kind_id = k.id
  WHERE ${firstPlacedSql("c")} >= ${begins("?2")}
    AND ${firstPlacedSql("c")} < ${begins("?3")}
    AND ${placedSql("c")} AND ${callSeenSql("c", "k.team", "?1")}
  UNION ALL
  SELECT t.kind_id, t.kind_version, t.placed_on, t.answered, t.worked, t.score, t.broken, t.lines, t.cost_cents, 0
  FROM call_kinds k CROSS JOIN call_tallies t ON t.kind_id = k.id
  WHERE t.placed_on >= ?2 AND t.placed_on < ?3
    AND ${tallySeen})`;

/** That kind `k` has a call seen, or a tally, before the day ?2, found by its first; ?1 binds the teams. */
export const PLACED_BEFORE = `(EXISTS (
    SELECT 1 FROM calls c WHERE c.kind_id = k.id AND ${firstPlacedSql("c")} < ${begins("?2")}
      AND ${placedSql("c")} AND ${callSeenSql("c", "k.team", "?1")})
  OR EXISTS (SELECT 1 FROM call_tallies t WHERE t.kind_id = k.id AND t.placed_on < ?2 AND ${tallySeen}))`;
