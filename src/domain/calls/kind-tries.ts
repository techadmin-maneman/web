// How the callers of a kind did on its newest words and on those its calls go by
// (docs/decisions/0467-a-change-is-tried-first.md), and one try whole, as the console reads them.

import { z } from "zod";
import { sha256Hex } from "../../lib/hash.ts";
import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { FirstScore } from "../../policy/call-reviews.ts";
import type { LineAnswer } from "../../policy/call-scores.ts";
import type { CallKindShape, Find } from "../../policy/call-kinds.ts";
import {
  saidIn,
  triedOn,
  type TRIED_WORDS,
  type TRY_STATES,
  type ScoredTry,
  type Tried,
  type TriedVersion,
} from "../../policy/call-tries.ts";
import type { Answer } from "../../policy/calls.ts";
import type { Turn } from "../../providers/calling/index.ts";
import { newestOf, shapeOf, type CallKind } from "./call-kinds.ts";

type Versions = Pick<CallKind, "id" | "live" | "draft">;

/** A hash of what a version says: what a try's score belongs to. */
export const saidHash = (shape: CallKindShape): Promise<string> => sha256Hex(saidIn(shape));
const triedVersion = async (version: CallKind["live"]): Promise<TriedVersion | null> =>
  version === null ? null : { said: await saidHash(version.shape), shape: version.shape };

/** A card one of the team plays. */
type Caller = Pick<Rows["call_callers"], "id" | "name" | "part" | "goes_well">;

export interface TriedNow {
  readonly callers: readonly Caller[];
  readonly tried: Tried;
  /** Holds while the tries that may count are those read here: its binds follow the first `from` of a statement's. */
  readonly stillSo: { readonly sql: (from: number) => string; readonly binds: readonly (string | number)[] };
}

/** How a kind's callers stand now, in the order they were kept. */
export async function triedNow(db: D1Database, { id, live, draft }: Versions): Promise<TriedNow> {
  const versions = { live: await triedVersion(live), draft: await triedVersion(draft) };
  const said = JSON.stringify([versions.live, versions.draft].flatMap((each) => each?.said ?? []));
  const [cards, scored] = await db.batch([
    db.prepare("SELECT id, name, part, goes_well FROM call_callers WHERE kind_id = ?1 ORDER BY kept_at, id").bind(id),
    db
      .prepare(
        `SELECT id, caller_id AS caller, said, placed_at, score, scored FROM call_tries
         WHERE kind_id = ?1 AND state = 'scored' AND said IN (SELECT value FROM json_each(?2))`,
      )
      .bind(id, said),
  ]);
  const callers = (cards?.results ?? []) as Caller[];
  const rows = (scored?.results ?? []) as (Omit<ScoredTry, "scored"> & { readonly scored: string })[];
  const tries = rows.map((row) => ({ ...row, scored: storedJson(FirstScore, row.scored, "call_tries.scored") }));
  return {
    callers,
    tried: triedOn(
      versions,
      callers.map((caller) => caller.id),
      tries,
    ),
    // A scored one never changes and never goes, so as many are the same ones.
    stillSo: {
      sql: (from) =>
        `(SELECT COUNT(*) FROM call_tries WHERE kind_id = ?${String(from)} AND state = 'scored'
            AND said IN (SELECT value FROM json_each(?${String(from + 1)}))) = ?${String(from + 2)}`,
      binds: [id, said, tries.length],
    },
  };
}

export interface TryShown extends Pick<Rows["call_tries"], "id" | "staff" | "placed_at"> {
  readonly language: "en" | "hi";
  readonly state: (typeof TRY_STATES)[number];
  readonly caller: string;
  readonly seconds: number | null;
  readonly score: number | null;
  readonly voice: CallKindShape["voice"];
  readonly words: (typeof TRIED_WORDS)[number];
  readonly lines: { readonly question: string; readonly answer: LineAnswer; readonly why: string | null }[];
  readonly broken: { readonly rule: string; readonly why: string | null }[];
  readonly found: (Pick<Find, "name" | "type"> & { readonly answer: Answer | null })[];
  readonly turns: Turn[];
}
const Found = z.record(z.string(), z.union([z.boolean(), z.number(), z.string()]));
const Turns = z.array(z.object({ who: z.enum(["assistant", "person"]), said: z.string() }));

/** One try of a kind's whole: the one named, however it stands, else the last that was scored; null where there is none. */
export async function tryShown(db: D1Database, kind: Versions, named: string | null): Promise<TryShown | null> {
  const row = await db
    .prepare(
      `SELECT * FROM call_tries WHERE kind_id = ?1 AND ${named === null ? "state = 'scored'" : "id = ?2"}
       ORDER BY placed_at DESC, id DESC LIMIT 1`,
    )
    .bind(...(named === null ? [kind.id] : [kind.id, named]))
    .first<Rows["call_tries"] & Pick<TryShown, "language" | "state">>();
  if (row === null) return null;
  const { id, staff, language, state, placed_at, caller_id: caller, seconds, score } = row;
  const { scorecard, never, finds, voice } = shapeOf(row);
  const scored = row.scored === null ? null : storedJson(FirstScore, row.scored, "call_tries.scored");
  const answers = row.found === null ? null : storedJson(Found, row.found, "call_tries.found");
  const [newest, live] = await Promise.all([saidHash(newestOf(kind).shape), triedVersion(kind.live)]);
  const older = row.said === live?.said ? "on_calls" : "earlier";
  const byLine = new Map(scored?.lines.map((line) => [line.key, line]));
  return {
    ...{ id, staff, language, state, placed_at, caller, seconds, score, voice },
    words: row.said === newest ? "newest" : older,
    lines: scorecard.flatMap(({ key, question }) => {
      const line = byLine.get(key);
      return line === undefined ? [] : [{ question, answer: line.answer, why: line.why }];
    }),
    broken: (scored?.broken ?? []).map(({ rule, why }) => ({ rule: never[rule] ?? "", why })),
    found: answers === null ? [] : finds.map(({ key, name, type }) => ({ name, type, answer: answers[key] ?? null })),
    turns: row.transcript === null ? [] : storedJson(Turns, row.transcript, "call_tries.transcript"),
  };
}

export interface LastTest {
  readonly score: number;
  readonly at: string;
}
/** The last try that was scored on each kind's newest words, by the kind; none for one not tried on them. */
export async function lastTests(db: D1Database, kinds: readonly Versions[]): Promise<ReadonlyMap<string, LastTest>> {
  const asked = await Promise.all(
    kinds.map(async (kind) => ({ kind: kind.id, said: await saidHash(newestOf(kind).shape) })),
  );
  const { results } = await db
    .prepare(
      `SELECT t.kind_id AS kind, t.score, t.placed_at AS at FROM json_each(?1) g JOIN call_tries t ON t.id =
         (SELECT id FROM call_tries WHERE kind_id = g.value ->> '$.kind' AND said = g.value ->> '$.said' AND state = 'scored'
          ORDER BY placed_at DESC, id DESC LIMIT 1)`,
    )
    .bind(JSON.stringify(asked))
    .all<LastTest & { readonly kind: string }>();
  return new Map(results.map(({ kind, score, at }) => [kind, { score, at }]));
}
