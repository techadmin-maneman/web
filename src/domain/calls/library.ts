// The call library as it stands (docs/decisions/0454-the-call-library.md): each item, the version in use, and those
// before it. A price file's text is left out here unless it is asked for, so no reader gives it by mistake.

import type { FileKind, LibraryRole } from "../../policy/library.ts";

export interface Did {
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

export interface LibraryFile {
  readonly id: string;
  readonly name: string;
  readonly kind: FileKind;
  /** Whether its original is still kept. */
  readonly kept: boolean;
}

export interface LibraryVersion {
  readonly version: number;
  readonly inUse: boolean;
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

/** An item's text in use; null until our own is first made. Whoever asks has looked at who may read it. */
export async function libraryText(db: D1Database, id: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT text FROM library_versions WHERE item_id = ?1 AND replaced_at IS NULL")
    .bind(id)
    .first<{ text: string }>();
  return row?.text ?? null;
}

interface VersionRow {
  readonly version: number;
  readonly set_by: string | null;
  readonly set_at: string;
  readonly replaced_at: string | null;
  readonly file_id: string | null;
  readonly file_name: string | null;
  readonly kind: FileKind | null;
  readonly deleted_at: string | null;
}

/** The versions an item's drawer lists: more are kept. */
const VERSIONS_READ = 50;

/** An item's versions, the newest first. */
export async function libraryVersions(db: D1Database, id: string): Promise<LibraryVersion[]> {
  const { results } = await db
    .prepare(
      `SELECT v.version, v.set_by, v.set_at, v.replaced_at, v.file_id, f.name AS file_name, f.kind, f.deleted_at
       FROM library_versions v LEFT JOIN library_files f ON f.id = v.file_id
       WHERE v.item_id = ?1 ORDER BY v.version DESC LIMIT ?2`,
    )
    .bind(id, VERSIONS_READ)
    .all<VersionRow>();
  return results.map((row) => ({
    version: row.version,
    inUse: row.replaced_at === null,
    set: { by: row.set_by, at: row.set_at },
    file:
      row.file_id === null || row.file_name === null || row.kind === null
        ? null
        : { id: row.file_id, name: row.file_name, kind: row.kind, kept: row.deleted_at === null },
  }));
}
