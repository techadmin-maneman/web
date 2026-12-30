// Which library items each kind of call uses (docs/decisions/0454-the-call-library.md). Our own item and the brand
// tone go to every kind, so a pick of a brand tone file counts nowhere; any other file goes only to those that pick it,
// looked at in the version calls go by and in its draft. What a write depends on is asked in SQL as well, so an item is
// never retired as a kind takes it up.

import { TEXT_TOGETHER_AT_MOST } from "../../policy/library.ts";

/** A kind or an item as a refusal names it. */
interface Named {
  readonly id: string;
  readonly name: string;
}

/** Each file a kind has picked but a brand tone, in the version calls go by or in its draft; one retired uses none. */
const PICKED = `call_kinds k JOIN call_kind_versions v ON v.kind_id = k.id
  JOIN json_each(v.shape, '$.library') p
  WHERE k.retired_at IS NULL
    AND v.version >= COALESCE((SELECT max(a.version) FROM call_kind_versions a
                                WHERE a.kind_id = k.id AND a.approved_at IS NOT NULL), 0)
    AND p.value NOT IN (SELECT id FROM library_items WHERE role = 'tone')`;

/** The kinds that use a file, its ID bound at `item`. */
export const kindsUsingSql = (item: number): string => `SELECT k.id FROM ${PICKED} AND p.value = ?${String(item)}`;

/** Holds while each file of a list, in JSON at `picks`, is in the library and not retired, or is a brand tone. */
export const picksStandSql = (picks: number): string =>
  `NOT EXISTS (SELECT 1 FROM json_each(?${String(picks)}) g WHERE NOT EXISTS (
     SELECT 1 FROM library_items i WHERE i.id = g.value AND i.added_by IS NOT NULL AND (i.retired_at IS NULL OR i.role = 'tone')))`;

export const picksStand = async (db: D1Database, picks: readonly string[]): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 WHERE ${picksStandSql(1)}`)
    .bind(JSON.stringify(picks))
    .first()) !== null;

/** The brand tone files among a list: kept as they were picked, to count again where their role changes. */
export async function tonesAmong(db: D1Database, picks: readonly string[]): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT id FROM library_items WHERE role = 'tone' AND id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(picks))
    .all<{ id: string }>();
  return results.map(({ id }) => id);
}

/** Holds while the version a kind's calls go by uses no retired file but a brand tone, the kind's ID bound at `kind`. */
export const liveFilesStandSql = (kind: number): string =>
  `NOT EXISTS (SELECT 1 FROM call_kind_versions v JOIN json_each(v.shape, '$.library') p
     JOIN library_items i ON i.id = p.value
     WHERE i.retired_at IS NOT NULL AND i.role <> 'tone' AND v.kind_id = ?${String(kind)}
       AND v.version = (SELECT max(a.version) FROM call_kind_versions a
                         WHERE a.kind_id = ?${String(kind)} AND a.approved_at IS NOT NULL))`;

export const liveFilesStand = async (db: D1Database, kind: string): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 WHERE ${liveFilesStandSql(1)}`)
    .bind(kind)
    .first()) !== null;

/** The kinds not retired, in their list's order, and the IDs of those that use each file, by the file's ID. */
export async function kindsByFile(
  db: D1Database,
): Promise<{ readonly kinds: readonly Named[]; readonly using: ReadonlyMap<string, ReadonlySet<string>> }> {
  const [kinds, picked] = await db.batch<Record<string, string>>([
    db.prepare("SELECT id, name FROM call_kinds WHERE retired_at IS NULL ORDER BY position, id"),
    db.prepare(`SELECT DISTINCT p.value AS item, k.id AS kind FROM ${PICKED}`),
  ]);
  const using = new Map<string, Set<string>>();
  for (const { item = "", kind = "" } of picked?.results ?? [])
    using.set(item, (using.get(item) ?? new Set()).add(kind));
  return { kinds: (kinds?.results ?? []).map(({ id = "", name = "" }) => ({ id, name })), using };
}

/** How far a kind's files and those every kind has are over what they may be together; null where they are not. */
export interface TooLong {
  /** Characters over. */
  readonly over: number;
  /** The longest of its files. */
  readonly longest: Named;
}
export async function tooLongTogether(db: D1Database, picks: readonly string[]): Promise<TooLong | null> {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.name, i.added_by IS NULL AS own, length(v.text) AS long
       FROM library_items i JOIN library_versions v ON v.item_id = i.id AND v.replaced_at IS NULL
       WHERE i.added_by IS NULL OR (i.role = 'tone' AND i.retired_at IS NULL) 
          OR (i.role <> 'tone' AND i.id IN (SELECT value FROM json_each(?1)))
       ORDER BY long DESC, i.id`,
    )
    .bind(JSON.stringify(picks))
    .all<Named & { own: number; long: number }>();
  const over = results.reduce((sum, { long }) => sum + long, 0) - TEXT_TOGETHER_AT_MOST;
  const longest = results.find(({ own }) => own === 0);
  return over <= 0 || longest === undefined ? null : { over, longest: { id: longest.id, name: longest.name } };
}
