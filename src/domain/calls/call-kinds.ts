// The kinds of call as their rows have them (docs/decisions/0453-kinds-of-call.md): each with its versions, newest
// first, of which only the newest may be a draft. Calls go by the newest approved one. Every write is in
// ./call-kind-changes.ts.

import { z } from "zod";
import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import {
  booksKept,
  booksRead,
  CallKindShape,
  voiceKept,
  voiceRead,
  workedStill,
  type Team,
} from "../../policy/call-kinds.ts";
import type { Did } from "../messages/wordings.ts";

export interface KindVersion {
  readonly version: number;
  readonly revision: string;
  readonly shape: CallKindShape;
  /** Who last changed it; null for one that came ready. */
  readonly set: Did | null;
  /** Null until someone approves it. */
  readonly approved: Did | null;
}

export interface CallKind {
  readonly id: string;
  readonly name: string;
  /** Who reviews its calls, and changes it. */
  readonly team: Team;
  /** Null while it can be chosen for a call. */
  readonly retired: Did | null;
  /** The version calls go by; null until one is approved. */
  readonly live: KindVersion | null;
  /** The one after it, not approved yet; null where there is none. */
  readonly draft: KindVersion | null;
}

/** The version a change is made over: the draft, else the one calls go by. */
export function newestOf({ draft, live }: Pick<CallKind, "draft" | "live">): KindVersion {
  const newest = draft ?? live;
  if (newest === null) throw new Error("a kind of call has no version");
  return newest;
}

type Row = Pick<Rows["call_kinds"], "id" | "name" | "retired_by" | "retired_at"> & { readonly team: Team } & Pick<
    Rows["call_kind_versions"],
    "version" | "revision" | "shape" | "worked" | "moves_too" | "set_by" | "set_at" | "approved_by" | "approved_at"
  >;

const did = (by: string | null, at: string | null): Did | null => (by === null || at === null ? null : { by, at });

/** A version kept before kinds used the library has no files. */
const Stored = CallKindShape.omit({ worked: true }).extend({ library: z.array(z.string()).default([]) });
const { worked: Worked } = CallKindShape.shape;

export type KeptShape = Pick<Rows["call_kind_versions"], "shape" | "worked" | "moves_too">;
/**
 * What a version holds, from its three columns: the answer that says a call worked, and whether one that books a demo moves
 * visits too, are beside the shape, which a release from before them reads whole. That release may take the answer out of a draft and leave it named here.
 */
export function shapeOf({ shape, worked, moves_too }: KeptShape): CallKindShape {
  const rest = storedJson(Stored, shape, "call_kind_versions.shape");
  const chosen = worked === null ? null : storedJson(Worked, worked, "call_kind_versions.worked");
  return {
    ...{ ...rest, voice: voiceRead(rest.voice), books: booksRead(rest.books, moves_too) },
    worked: workedStill({ worked: chosen, finds: rest.finds }),
  };
}
/** The same three columns, to write. */
export function asKept({ worked, ...shape }: CallKindShape): KeptShape {
  const { books, moves_too } = booksKept(shape.books);
  return {
    shape: JSON.stringify({ ...shape, voice: voiceKept(shape.voice), books }),
    worked: worked === null ? null : JSON.stringify(worked),
    moves_too,
  };
}

const versionOf = (row: Row): KindVersion => ({
  version: row.version,
  revision: row.revision,
  shape: shapeOf(row),
  set: did(row.set_by, row.set_at),
  approved: did(row.approved_by, row.approved_at),
});

/** A kind from its rows, newest version first. */
function kindOf(first: Row, rows: readonly Row[]): CallKind & { readonly versions: readonly KindVersion[] } {
  const versions = rows.map(versionOf);
  return {
    id: first.id,
    name: first.name,
    team: first.team,
    retired: did(first.retired_by, first.retired_at),
    live: versions.find(({ approved }) => approved !== null) ?? null,
    draft: versions.find(({ approved }) => approved === null) ?? null,
    versions,
  };
}

const FIELDS = `k.id, k.name, k.team, k.retired_by, k.retired_at,
  v.version, v.revision, v.shape, v.worked, v.moves_too, v.set_by, v.set_at, v.approved_by, v.approved_at`;

/** What the versions given of kinds hold. One that is not there is left out. */
export async function versionShapes(
  db: D1Database,
  versions: readonly { readonly kind: string; readonly version: number }[],
): Promise<readonly { readonly kind: string; readonly version: number; readonly shape: CallKindShape }[]> {
  if (versions.length === 0) return [];
  const { results } = await db
    .prepare(
      `SELECT v.kind_id AS kind, v.version, v.shape, v.worked, v.moves_too FROM json_each(?1) g
       JOIN call_kind_versions v ON v.kind_id = g.value ->> '$.kind' AND v.version = g.value ->> '$.version'`,
    )
    .bind(JSON.stringify(versions))
    .all<KeptShape & { readonly kind: string; readonly version: number }>();
  return results.map(({ kind, version, ...kept }) => ({ kind, version, shape: shapeOf(kept) }));
}

/** Every kind, in the list's order, with the version calls go by and its draft. */
export async function listCallKinds(db: D1Database): Promise<readonly CallKind[]> {
  // Only the newest version may be a draft, so the two newest hold both.
  const { results } = await db
    .prepare(
      `SELECT ${FIELDS} FROM call_kinds k JOIN call_kind_versions v ON v.kind_id = k.id
       WHERE v.version > (SELECT max(n.version) FROM call_kind_versions n WHERE n.kind_id = k.id) - 2
       ORDER BY k.position, k.id, v.version DESC`,
    )
    .all<Row>();
  return [...Map.groupBy(results, ({ id }) => id).values()].flatMap((rows) => {
    const [first] = rows;
    return first === undefined ? [] : [kindOf(first, rows)];
  });
}

/** One kind with every version it has had, newest first; null where there is none. */
export async function callKind(
  db: D1Database,
  id: string,
): Promise<(CallKind & { readonly versions: readonly KindVersion[] }) | null> {
  const { results } = await db
    .prepare(
      `SELECT ${FIELDS} FROM call_kinds k JOIN call_kind_versions v ON v.kind_id = k.id
       WHERE k.id = ?1 ORDER BY v.version DESC`,
    )
    .bind(id)
    .all<Row>();
  const [first] = results;
  return first === undefined ? null : kindOf(first, results);
}
