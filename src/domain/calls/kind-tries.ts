// How the callers of a kind did on its newest words and on those its calls go by
// (docs/decisions/0467-a-change-is-tried-first.md), as the console reads it and an approval is held to it.

import { sha256Hex } from "../../lib/hash.ts";
import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { FirstScore } from "../../policy/call-reviews.ts";
import type { CallKindShape } from "../../policy/call-kinds.ts";
import {
  saidIn,
  triedOn,
  type ScoredTry,
  type Tried,
  type TriedVersion,
} from "../../policy/call-tries.ts";
import type { CallKind } from "./call-kinds.ts";

type Versions = Pick<CallKind, "id" | "live" | "draft">;

/** A hash of what a version says: what a try's score belongs to. */
export const saidHash = (shape: CallKindShape): Promise<string> => sha256Hex(saidIn(shape));
const triedVersion = async (version: CallKind["live"]): Promise<TriedVersion | null> =>
  version === null ? null : { said: await saidHash(version.shape), shape: version.shape };

/** A card one of the team plays. */
export type Caller = Pick<Rows["call_callers"], "id" | "name" | "part" | "goes_well">;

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
