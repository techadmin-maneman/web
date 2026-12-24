// The library's files as they came, in their own private bucket (docs/decisions/0454-the-call-library.md): each is
// uploaded first and taken by the item it is added to. One no item takes goes within a day or so; one no longer in
// use, after a year.

import type { AlertOnce } from "../platform/alerts.ts";
import { deleteCounted, putCounted } from "../platform/storage-meter.ts";
import { FILE_KINDS, kindOfFile, ORIGINAL_KEPT_MS, UNTAKEN_FILE_MS, type FileKind } from "../../policy/library.ts";

export interface LibraryStore {
  readonly db: D1Database;
  readonly bucket: R2Bucket;
}

const objectOf = (id: string): string => `files/${id}`;

/** Keeps a file until an item takes it; null for one that is no text, Word file or PDF. */
export async function keepFile(
  { db, bucket }: LibraryStore,
  file: { readonly name: string; readonly bytes: Uint8Array; readonly by: string; readonly now: Date },
): Promise<{ readonly id: string } | null> {
  const kind = kindOfFile(file.bytes);
  if (kind === null) return null;
  const id = crypto.randomUUID();
  const objectKey = objectOf(id);
  // Its row first, which the hourly job finds it by where no item takes it.
  await db
    .prepare(
      "INSERT INTO library_files (id, name, kind, bytes, uploaded_by, uploaded_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )
    .bind(id, file.name, kind, file.bytes.length, file.by, file.now.toISOString())
    .run();
  await putCounted({ db, bucket, key: objectKey, bytes: file.bytes, contentType: FILE_KINDS[kind] });
  return { id };
}

/** An original to download; null where it is not in the bucket, which we are told of, as its record says it is. */
export async function originalFile(
  { bucket }: LibraryStore,
  file: { readonly id: string; readonly kind: FileKind },
  alertOnce: AlertOnce,
  alert: { readonly message: string; readonly link: string },
): Promise<{ readonly body: ReadableStream; readonly type: string } | null> {
  const held = await bucket.get(objectOf(file.id));
  if (held !== null) return { body: held.body, type: FILE_KINDS[file.kind] };
  await alertOnce({ key: `library_file_missing:${file.id}`, ...alert });
  return null;
}

/** Whether a file's original is where it was kept. */
export const isKept = async (bucket: R2Bucket, id: string): Promise<boolean> =>
  (await bucket.head(objectOf(id))) !== null;

/** Notes, of each file an item ever had, since when it is out of use, or that it is in use: run after each change of one. */
export const filesInUse = (db: D1Database, itemId: string, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE library_files SET unused_since = CASE WHEN EXISTS (
           SELECT 1 FROM library_versions v JOIN library_items i ON i.id = v.item_id
           WHERE v.file_id = library_files.id AND v.replaced_at IS NULL AND i.retired_at IS NULL
         ) THEN NULL ELSE COALESCE(unused_since, ?2) END
       WHERE id IN (SELECT file_id FROM library_versions WHERE item_id = ?1)`,
    )
    .bind(itemId, now.toISOString());

/** The files a run deletes, of each sort: the rest go with the next. */
const DELETED_PER_RUN = 20;

/** Deletes the files no item took, and the originals out of use for a year. The object goes first: a run cut short is made again. */
export async function deleteOldFiles(
  { db, bucket }: LibraryStore,
  now: Date,
): Promise<{ untaken: number; old: number }> {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const [untaken, old] = await db.batch<{ id: string }>([
    db
      .prepare("SELECT id FROM library_files WHERE taken_at IS NULL AND uploaded_at < ?1 ORDER BY uploaded_at LIMIT ?2")
      .bind(before(UNTAKEN_FILE_MS), DELETED_PER_RUN),
    db
      .prepare(
        `SELECT id FROM library_files WHERE unused_since IS NOT NULL AND deleted_at IS NULL AND unused_since < ?1
         ORDER BY unused_since LIMIT ?2`,
      )
      .bind(before(ORIGINAL_KEPT_MS), DELETED_PER_RUN),
  ]);
  const ids = (rows: typeof untaken) => (rows?.results ?? []).map((row) => row.id);
  const [strays, aged] = [ids(untaken), ids(old)];
  if (strays.length + aged.length === 0) return { untaken: 0, old: 0 };
  await deleteCounted(db, bucket, [...strays, ...aged].map(objectOf));
  await db.batch([
    db
      .prepare("DELETE FROM library_files WHERE taken_at IS NULL AND id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(strays)),
    db
      .prepare("UPDATE library_files SET deleted_at = ?2 WHERE id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(aged), now.toISOString()),
  ]);
  return { untaken: strays.length, old: aged.length };
}
