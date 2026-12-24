// The call library as it stands (docs/decisions/0454-the-call-library.md): each item, the version in use, and those
// before it. A price file's text is left out here unless it is asked for, so no reader gives it by mistake.

import type { FileKind, LibraryRole } from "../../policy/library.ts";

interface Did {
  readonly by: string;
  readonly at: string;
}

/** An item in the list: never its text. */
export interface LibraryItem {
  readonly id: string;
  readonly name: string;
  readonly role: LibraryRole;
  readonly revision: string;
  /** Whether it is ours, made by itself. */
  readonly own: boolean;
  /** `by` is null for our own, looked at by itself. */
  readonly checked: { readonly by: string | null; readonly at: string };
  readonly retired: Did | null;
}

interface LibraryFile {
  readonly id: string;
  readonly name: string;
  readonly kind: FileKind;
  /** Whether its original is still kept. */
  readonly kept: boolean;
}

export interface LibraryVersion {
  readonly version: number;
  readonly inUse: boolean;
  /** The item's role while this was in use: one replaced as a price file stays one. */
  readonly role: LibraryRole;
  /** `by` is null for our own. */
  readonly set: { readonly by: string | null; readonly at: string };
  readonly file: LibraryFile | null;
}

interface ItemRow {
  readonly id: string;
  readonly name: string;
  readonly role: LibraryRole;
  readonly revision: string;
  readonly added_by: string | null;
  readonly checked_by: string | null;
  readonly checked_at: string;
  readonly retired_by: string | null;
  readonly retired_at: string | null;
}
const COLUMNS = "id, name, role, revision, added_by, checked_by, checked_at, retired_by, retired_at";

const itemOf = (row: ItemRow): LibraryItem => ({
  id: row.id,
  name: row.name,
  role: row.role,
  revision: row.revision,
  own: row.added_by === null,
  checked: { by: row.checked_by, at: row.checked_at },
  retired: row.retired_at === null ? null : { by: row.retired_by ?? "", at: row.retired_at },
});

/** Every item, A to Z, those retired included. */
export async function libraryItems(db: D1Database): Promise<LibraryItem[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM library_items ORDER BY name COLLATE NOCASE`)
    .all<ItemRow>();
  return results.map(itemOf);
}

export async function libraryItem(db: D1Database, id: string): Promise<LibraryItem | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM library_items WHERE id = ?1`).bind(id).first<ItemRow>();
  return row === null ? null : itemOf(row);
}

interface FileRow {
  readonly file_id: string | null;
  readonly file_name: string | null;
  readonly kind: FileKind | null;
  readonly deleted_at: string | null;
}
const FILE_COLUMNS = "v.file_id, f.name AS file_name, f.kind, f.deleted_at";
const fileOf = (row: FileRow): LibraryFile | null =>
  row.file_id === null || row.file_name === null || row.kind === null
    ? null
    : { id: row.file_id, name: row.file_name, kind: row.kind, kept: row.deleted_at === null };

interface VersionRow extends FileRow {
  readonly version: number;
  readonly version_role: LibraryRole;
  readonly set_by: string | null;
  readonly set_at: string;
  readonly replaced_at: string | null;
}

/** The versions an item's drawer lists: more are kept. */
const VERSIONS_READ = 50;

/** An item with its text in use, null until our own is first made, and its versions, the newest first. */
export interface WholeItem {
  readonly item: LibraryItem;
  readonly text: string | null;
  readonly versions: readonly LibraryVersion[];
}

/** An item whole, all of one moment, so its role is never older than the text it is given with. Whoever asks looks at both. */
export async function wholeLibraryItem(db: D1Database, id: string): Promise<WholeItem | null> {
  const [items, versions] = await db.batch<ItemRow & VersionRow & { text: string | null }>([
    db
      .prepare(
        `SELECT ${COLUMNS}, (SELECT v.text FROM library_versions v WHERE v.item_id = ?1 AND v.replaced_at IS NULL) AS text
         FROM library_items WHERE id = ?1`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT v.version, v.role AS version_role, v.set_by, v.set_at, v.replaced_at, ${FILE_COLUMNS}
         FROM library_versions v LEFT JOIN library_files f ON f.id = v.file_id
         WHERE v.item_id = ?1 ORDER BY v.version DESC LIMIT ?2`,
      )
      .bind(id, VERSIONS_READ),
  ]);
  const row = items?.results[0];
  if (row === undefined) return null;
  return {
    item: itemOf(row),
    text: row.text,
    versions: (versions?.results ?? []).map((each) => ({
      version: each.version,
      inUse: each.replaced_at === null,
      role: each.version_role,
      set: { by: each.set_by, at: each.set_at },
      file: fileOf(each),
    })),
  };
}

/** The file a version was read from, with what says who may have it; null where there is no such version. */
export interface VersionFile {
  readonly item: string;
  /** Whether it is kept for whoever may see prices: its item is a price file, or it was replaced as one. */
  readonly forPrices: boolean;
  readonly inUse: boolean;
  readonly file: LibraryFile | null;
}
export async function versionFile(db: D1Database, id: string, version: number): Promise<VersionFile | null> {
  const row = await db
    .prepare(
      `SELECT i.name, 'prices' IN (i.role, v.role) AS for_prices, v.replaced_at, ${FILE_COLUMNS}
       FROM library_versions v JOIN library_items i ON i.id = v.item_id LEFT JOIN library_files f ON f.id = v.file_id
       WHERE v.item_id = ?1 AND v.version = ?2`,
    )
    .bind(id, version)
    .first<FileRow & { name: string; for_prices: number; replaced_at: string | null }>();
  if (row === null) return null;
  return { item: row.name, forPrices: row.for_prices === 1, inUse: row.replaced_at === null, file: fileOf(row) };
}
