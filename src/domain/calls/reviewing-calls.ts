// Each team's review of the calls of its own kinds (docs/decisions/0465-calls-reviewed.md): the list, one call whole, and
// what somebody says of it. The first score is never written over: a review is a row of its own, and the call keeps how
// it stands after the last. Each names how many reviews it was made over, so of two people at once the second is told.

import { hasName } from "../../lib/person-name.ts";
import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import type { CallKindShape, Team } from "../../policy/call-kinds.ts";
import {
  changed,
  changesNothing,
  FirstScore,
  Judged,
  lastToChange,
  scoreOfJudged,
  standingOf,
  worstLine,
  type Change,
  type Standing,
} from "../../policy/call-reviews.ts";
import type { LineAnswer } from "../../policy/call-scores.ts";
import { SOMEBODY_ELSE, type Answers, type CallResult } from "../../policy/calls.ts";
import { NAME_SAID } from "../../policy/said-names.ts";
import type { Turn } from "../../providers/calling/index.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { versionShapes } from "./call-kinds.ts";
import { answeredSql, callSeenSql, lowBelowSql, type TeamSeen } from "./calls-counted.ts";
import { cameToUs, cameToUsSql, type CameToUsRow } from "./told-of-calls.ts";

/** The most the list gives; `waiting` counts them all. */
const LISTED = 200;
/** Up to how long a call is too short to score, in seconds. */
const TOO_SHORT = 30;

/** Why a call has no score. */
export const UNSCORED = ["somebody_else", "too_short", "none_came"] as const;
type Unscored = (typeof UNSCORED)[number];

type Row = Pick<
  Rows["calls"],
  | ("id" | "person_id" | "seconds" | "note" | "scored" | "judged" | "score" | "score_now" | "broken_now")
  | ("reviewed_by" | "reviewed_at" | "reviews" | "made_to_us")
> &
  CameToUsRow & {
    readonly result: CallResult;
    readonly at: string;
    readonly kind_id: string;
    readonly kind_version: number;
    readonly kind: string;
    readonly team: Team;
    readonly person: string;
    readonly mobile: string | null;
  };

const FIELDS = `c.id, c.person_id, c.seconds, c.note, c.scored, c.judged, c.score, c.score_now, c.broken_now,
  c.reviewed_by, c.reviewed_at, c.reviews, c.result, c.made_to_us, ${cameToUsSql("c")}, c.placed_at AS at, c.kind_id, c.kind_version,
  k.name AS kind, k.team, p.name AS person, p.mobile_e164 AS mobile`;
/** The calls a team has to review or did, of those bound at ?1 (TeamSeen, as JSON). */
const REVIEWABLE = `calls c JOIN call_kinds k ON k.id = c.kind_id JOIN people p ON p.id = c.person_id
  WHERE c.kind_id IS NOT NULL AND ${answeredSql("c")} AND p.erased_at IS NULL AND ${callSeenSql("c", "k.team", "?1")}`;

/** That the call bound at `id` is still one of those, for a write that was let in by that. ?1 binds the teams. */
export const stillReviewable = (id: string): string => `EXISTS (SELECT 1 FROM ${REVIEWABLE} AND c.id = ${id})`;

const judgedOf = (row: Pick<Row, "judged">): Judged =>
  row.judged === null ? { lines: {}, broken: [] } : storedJson(Judged, row.judged, "calls.judged");

function unscoredOf({ score_now: score, scored, note, seconds }: Row): Unscored | null {
  if (score !== null) return null;
  if (note === SOMEBODY_ELSE) return "somebody_else";
  return scored !== null && (seconds ?? 0) < TOO_SHORT ? "too_short" : "none_came";
}

export interface ListedCall {
  readonly id: string;
  readonly person: string;
  /** Their number, where we have no name to call them by. */
  readonly mobile: string | null;
  readonly kind: string;
  readonly standing: Standing;
  /** What it lost most by: the rules it broke, else its worst line; none where it lost nothing. */
  readonly rules: string[];
  readonly line: { readonly question: string; readonly answer: "no" | "partly" } | null;
  readonly unscored: Unscored | null;
  readonly score: number | null;
  readonly first_score: number | null;
  readonly at: string;
  readonly seconds: number;
  readonly reviewed: { readonly by: string; readonly at: string } | null;
}

const reviewedOf = ({ reviewed_by: by, reviewed_at: at }: Row) => (by === null || at === null ? null : { by, at });

function listed(row: Row, shape: CallKindShape): ListedCall {
  const stands = judgedOf(row);
  const line = worstLine(shape, stands);
  const question = shape.scorecard.find(({ key }) => key === line?.key)?.question;
  return {
    ...{ id: row.id, person: row.person, mobile: hasName(row.person) ? null : row.mobile },
    ...{ kind: row.kind, at: row.at, seconds: row.seconds ?? 0 },
    standing: standingOf(row.score_now, row.broken_now, shape.low_below),
    rules: stands.broken.flatMap((rule) => shape.never[rule] ?? []),
    line: line === null || question === undefined ? null : { question, answer: line.answer },
    ...{ unscored: unscoredOf(row), score: row.score_now, first_score: row.score, reviewed: reviewedOf(row) },
  };
}

/** Those waiting, rules broken first, then the low ones, the lowest first, then those not scored, then the rest; or those reviewed, the last first. */
export async function callsToReview(
  db: D1Database,
  seen: readonly TeamSeen[],
  tab: "waiting" | "reviewed",
): Promise<{ readonly waiting: number; readonly calls: readonly ListedCall[]; readonly more: boolean }> {
  const low = `(c.score_now < ${lowBelowSql("c")})`;
  const first = `CASE WHEN c.broken_now > 0 THEN 0 WHEN ${low} THEN 1 WHEN c.score_now IS NULL THEN 2 ELSE 3 END`;
  const order =
    tab === "waiting"
      ? `c.reviewed_at IS NULL ORDER BY ${first}, IIF(c.broken_now = 0 AND ${low}, c.score_now, NULL), c.placed_at DESC, c.id`
      : "c.reviewed_at IS NOT NULL ORDER BY c.reviewed_at DESC, c.id";
  const [rows, count] = await db.batch<Row | { waiting: number }>([
    db
      .prepare(`SELECT ${FIELDS} FROM ${REVIEWABLE} AND ${order} LIMIT ${String(LISTED + 1)}`)
      .bind(JSON.stringify(seen)),
    db.prepare(`SELECT COUNT(*) AS waiting FROM ${REVIEWABLE} AND c.reviewed_at IS NULL`).bind(JSON.stringify(seen)),
  ]);
  const found = (rows?.results ?? []) as Row[];
  const calls = found.slice(0, LISTED);
  const versions = [
    ...new Map(
      calls.map(({ kind_id: kind, kind_version: version }) => [`${kind} ${String(version)}`, { kind, version }]),
    ),
  ].map(([, each]) => each);
  const shapes = new Map(
    (await versionShapes(db, versions)).map(({ kind, version, shape }) => [`${kind} ${String(version)}`, shape]),
  );
  return {
    waiting: (count?.results[0] as { waiting: number } | undefined)?.waiting ?? 0,
    more: found.length > LISTED,
    calls: calls.flatMap((row) => {
      const shape = shapes.get(`${row.kind_id} ${String(row.kind_version)}`);
      return shape === undefined ? [] : [listed(row, shape)];
    }),
  };
}

/** A call as its team may see it, with the version of its kind it went on; null for any other. */
async function reviewable(db: D1Database, seen: readonly TeamSeen[], id: string) {
  const row = await db
    .prepare(`SELECT ${FIELDS} FROM ${REVIEWABLE} AND c.id = ?2`)
    .bind(JSON.stringify(seen), id)
    .first<Row>();
  if (row === null) return null;
  const [found] = await versionShapes(db, [{ kind: row.kind_id, version: row.kind_version }]);
  return found === undefined ? null : { row, shape: found.shape };
}

/** Who a call was with, the name they gave on it, and which kind it was of; null for one its team may not see. */
export async function personOnCall(db: D1Database, seen: readonly TeamSeen[], id: string) {
  return db
    .prepare(
      `SELECT c.person_id, p.name AS person, c.answers ->> '$."${NAME_SAID}"' AS name_said, c.kind_id, k.name AS kind
       FROM ${REVIEWABLE} AND c.id = ?2`,
    )
    .bind(JSON.stringify(seen), id)
    .first<Pick<Row, "person_id" | "person" | "kind_id" | "kind"> & { readonly name_said: string | null }>();
}

type Said = Pick<Rows["call_reviews"], "nth" | "line" | "said" | "score" | "by" | "at"> & {
  readonly what: "agreed" | "line" | "rules" | "note";
  readonly answer: LineAnswer | null;
  readonly broken: string | null;
};

/** Who changed a line or a rule, and by which review of the call: null where nobody did. */
const changeBy = (review: Pick<Said, "nth" | "by" | "at" | "said"> | undefined) =>
  review === undefined ? null : { nth: review.nth ?? 0, by: review.by, at: review.at, said: review.said };

/**
 * One call whole: what was said, what it found out, how it was first scored and how it stands, and all its team said.
 * It is `mine` to review where those who may (`own`) reach it too.
 */
export async function callToReview(
  db: D1Database,
  seen: readonly TeamSeen[],
  id: string,
  own: readonly TeamSeen[] = seen,
) {
  const found = await reviewable(db, seen, id);
  if (found === null) return null;
  const { row, shape } = found;
  const [words, said, reached] = await db.batch<{ transcript: string | null; answers: string | null } | Said>([
    db.prepare("SELECT transcript, answers FROM calls WHERE id = ?1").bind(id),
    db
      .prepare(
        "SELECT nth, what, line, answer, broken, said, score, by, at FROM call_reviews WHERE call_id = ?1 ORDER BY at, nth",
      )
      .bind(id),
    db.prepare(`SELECT c.id FROM ${REVIEWABLE} AND c.id = ?2`).bind(JSON.stringify(own), id),
  ]);
  const { transcript = null, answers = null } = (words?.results[0] ?? {}) as { transcript?: string; answers?: string };
  const first = row.scored === null ? null : storedJson(FirstScore, row.scored, "calls.scored");
  const given = JSON.parse(answers ?? "{}") as Answers;
  const stands = judgedOf(row);
  const reviews = said?.results as Said[];
  const ofRules = reviews.flatMap((review) =>
    review.broken === null ? [] : [{ ...review, broken: JSON.parse(review.broken) as number[] }],
  );
  const brokenFirst = (first?.broken ?? []).map(({ rule }) => rule);
  return {
    ...{ ...listed(row, shape), kind_id: row.kind_id, team: row.team, result: row.result },
    to_us: row.made_to_us === 1 ? cameToUs(row) : null,
    ...{ low_below: shape.low_below, voice: shape.voice, reviews: row.reviews, mine: reached?.results.length === 1 },
    turns: JSON.parse(transcript ?? "[]") as Turn[],
    found: shape.finds.map(({ key, name, type }) => ({ name, type, answer: given[key] ?? null })),
    lines: shape.scorecard.map(({ key, question }) => {
      const at = first?.lines.find((line) => line.key === key);
      return {
        ...{ key, question, answer: stands.lines[key] ?? ("not_known" as const) },
        ...{ first: at?.answer ?? ("not_known" as const), why: at?.why ?? null },
        change: changeBy(reviews.findLast((each) => each.what === "line" && each.line === key)),
      };
    }),
    never: shape.never.map((rule, place) => {
      const at = first?.broken.find((each) => each.rule === place);
      return {
        ...{ rule, broken: stands.broken.includes(place), first: at !== undefined, why: at?.why ?? null },
        change: changeBy(lastToChange(place, brokenFirst, ofRules)),
      };
    }),
    notes: reviews.flatMap(({ what, said: note, by, at }) =>
      what === "note" && note !== null ? [{ note, by, at }] : [],
    ),
    last:
      reviews
        .filter(({ nth }) => nth !== null)
        .map(({ what, by, at }) => ({ what, by, at }))
        .at(-1) ?? null,
  };
}

export type Verdict = ({ readonly what: "agreed" } | Change) & { readonly said?: string | undefined };
/** `conflict`: somebody reviewed it first. `unknown`: a line or a rule its version does not have, or one that is so already. */
type Reviewed = "done" | "conflict" | "nothing" | "unknown";

/** Whether the last review, and the only one since the one this was made over, is this very one, its answer lost. */
async function isKept(
  db: D1Database,
  {
    id,
    nth,
    verdict,
    by,
  }: { readonly id: string; readonly nth: number; readonly verdict: Verdict; readonly by: string },
): Promise<boolean> {
  const kept = await db
    .prepare(
      `SELECT r.what, r.line, r.answer, r.broken, r.said, r.by FROM call_reviews r
       JOIN calls c ON c.id = r.call_id AND c.reviews = r.nth WHERE r.call_id = ?1 AND r.nth = ?2`,
    )
    .bind(id, nth)
    .first<Said>();
  if (kept?.by !== by || kept.what !== verdict.what || kept.said !== (verdict.said ?? null)) return false;
  if (verdict.what === "line") return kept.line === verdict.line && kept.answer === verdict.answer;
  return verdict.what === "agreed" || kept.broken === JSON.stringify(verdict.broken);
}

/** Whether it gives another reason for a line whoever says it was the last to change, as from a second tab of theirs. */
async function isNewReason(db: D1Database, id: string, verdict: Verdict, by: string): Promise<boolean> {
  if (verdict.what !== "line" || verdict.said === undefined) return false;
  const last = await db
    .prepare("SELECT by, said FROM call_reviews WHERE call_id = ?1 AND line = ?2 ORDER BY nth DESC LIMIT 1")
    .bind(id, verdict.line)
    .first<Pick<Said, "by" | "said">>();
  return last?.by === by && last.said !== verdict.said;
}

/** Agrees with a call's score, or changes a line or the rules it broke. `over` is how many reviews whoever says it had seen. */
export async function reviewCall(
  db: D1Database,
  seen: readonly TeamSeen[],
  { id, over, verdict }: { readonly id: string; readonly over: number; readonly verdict: Verdict },
  written: Written,
): Promise<Reviewed> {
  const found = await reviewable(db, seen, id);
  if (found === null) return "nothing";
  const { row, shape } = found;
  const by = written.actor.id;
  const stands = verdict.what === "agreed" ? judgedOf(row) : changed(shape, judgedOf(row), verdict);
  if (stands === null) return "unknown";
  if (row.reviews !== over) return (await isKept(db, { id, nth: over + 1, verdict, by })) ? "done" : "conflict";
  const isAsItWas = verdict.what !== "agreed" && changesNothing(judgedOf(row), verdict);
  if (isAsItWas && !(await isNewReason(db, id, verdict, by))) return "unknown";
  const score = scoreOfJudged(shape, stands);
  const at = written.now.toISOString();
  const [made] = await db.batch([
    db
      .prepare(
        `UPDATE calls SET judged = IIF(?4 = 'agreed', judged, ?5), score_now = ?6, broken_now = ?7, reviewed_by = ?8,
           reviewed_at = ?9, reviews = reviews + 1
         WHERE id = ?2 AND reviews = ?3 AND state = 'ended' AND ${stillReviewable("?2")}`,
      )
      .bind(
        ...[JSON.stringify(seen), id, over, verdict.what],
        ...[JSON.stringify(stands), score, stands.broken.length, by, at],
      ),
    db
      .prepare(
        `INSERT INTO call_reviews (id, call_id, person_id, nth, what, line, answer, broken, said, score, by, at)
         SELECT ?2, id, person_id, reviews, ?3, ?4, ?5, ?6, ?7, score_now, reviewed_by, reviewed_at
         FROM calls WHERE id = ?1 AND ${ITS_OWN.sql}`,
      )
      .bind(
        ...[id, crypto.randomUUID(), verdict.what],
        ...(verdict.what === "line" ? [verdict.line, verdict.answer] : [null, null]),
        verdict.what === "rules" ? JSON.stringify(verdict.broken) : null,
        verdict.said ?? null,
      ),
    // What was said of a call is on the call alone: the log has only that it was reviewed.
    auditStatementWhen(
      db,
      opsEntry(written, "call.review", { kind: "call", id }, { what: verdict.what }),
      written.now,
      ITS_OWN,
    ),
  ]);
  if (made?.meta.changes === 1) return "done";
  if (await isKept(db, { id, nth: over + 1, verdict, by })) return "done";
  return (await reviewable(db, seen, id)) === null ? "nothing" : "conflict";
}

/** Adds a note, which is no verdict: the call stays where it is. The same one sent again is kept once. */
export async function noteOnCall(
  db: D1Database,
  seen: readonly TeamSeen[],
  { id, note }: { readonly id: string; readonly note: string },
  written: Written,
): Promise<"done" | "nothing"> {
  if ((await reviewable(db, seen, id)) === null) return "nothing";
  const [kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO call_reviews (id, call_id, person_id, what, said, by, at)
         SELECT ?3, r.id, r.person_id, 'note', ?4, ?5, ?6 FROM calls r WHERE r.id = ?2 AND ${stillReviewable("?2")}
           AND NOT EXISTS (
             SELECT 1 FROM call_reviews n WHERE n.call_id = r.id AND n.what = 'note' AND n.said = ?4 AND n.by = ?5)`,
      )
      .bind(...[JSON.stringify(seen), id, crypto.randomUUID()], ...[note, written.actor.id, written.now.toISOString()]),
    auditStatementWhen(db, opsEntry(written, "call.note", { kind: "call", id }), written.now, ITS_OWN),
  ]);
  if (kept?.meta.changes === 1) return "done";
  // Written before, or no longer theirs to write on.
  return (await reviewable(db, seen, id)) === null ? "nothing" : "done";
}
