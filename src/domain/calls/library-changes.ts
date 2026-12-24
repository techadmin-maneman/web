// The library's items added, replaced, renamed, checked, retired and brought back
// (docs/decisions/0454-the-call-library.md). A change names the revision it was made over, so of two people at once one
// is refused; one sent again, its answer lost, is found done by its file.

import { evenedText, nameRefusal, textRefusal, wordsOnly, type LibraryRole } from "../../policy/library.ts";
import { auditStatementWhen, opsEntry, type AuditAction, type Written } from "../platform/audit.ts";
import { kindsUsingSql } from "./kind-library.ts";
import { filesInUse } from "./library-files.ts";
import { libraryItem } from "./library.ts";

/** What is wrong with what was given. */
export type LibraryWrong =
  /** `field.why`: "text.too_long", "name.taken". */
  | { readonly outcome: "wrong"; readonly why: string }
  /** The same words are in the library already, under that item. */
  | { readonly outcome: "twice"; readonly item: string }
  /** The file was not uploaded by them, or has gone since. */
  | { readonly outcome: "no_file" };
type Done = { readonly outcome: "done"; readonly id: string };
export type LibraryMoved =
  Done | LibraryWrong | { readonly outcome: "conflict" | "not_found" | "not_changeable" | "in_use" };

/** What is changed, over which revision of it. */
interface Move {
  readonly id: string;
  readonly revision: string;
}
/** A file uploaded, and the text read from it in the browser. */
export interface Filed {
  readonly file: string;
  readonly text: string;
}

async function hashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(wordsOnly(text)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Holds while a file the caller uploaded waits for an item: its ID and them. */
const FILE_WAITS = (file: number, by: number): string =>
  `EXISTS (SELECT 1 FROM library_files WHERE id = ?${String(file)} AND uploaded_by = ?${String(by)} AND taken_at IS NULL)`;
/** Holds while no item in the library has these words. */
const WORDS_NEW = (hash: number): string =>
  `NOT EXISTS (SELECT 1 FROM library_versions WHERE text_hash = ?${String(hash)} AND replaced_at IS NULL)`;

/** Written only where the change it is of was: the item then has the revision the change gave it. */
const entered = (db: D1Database, written: Written, entry: { action: AuditAction; id: string; revision: string }) =>
  auditStatementWhen(db, opsEntry(written, entry.action, { kind: "library_item", id: entry.id }), written.now, {
    sql: "EXISTS (SELECT 1 FROM library_items WHERE id = ?10 AND revision = ?11)",
    binds: [entry.id, entry.revision],
  });

/** The next version of an item whose change gave it `revision`, in place of the one in use. */
const versionStatements = (
  db: D1Database,
  written: Written,
  next: Move & { readonly text: string; readonly hash: string; readonly file: string | null },
): D1PreparedStatement[] => {
  const at = written.now.toISOString();
  return [
    db
      .prepare(
        `UPDATE library_versions SET replaced_at = ?3 WHERE item_id = ?1 AND replaced_at IS NULL
         AND EXISTS (SELECT 1 FROM library_items WHERE id = ?1 AND revision = ?2)`,
      )
      .bind(next.id, next.revision, at),
    db
      .prepare(
        `INSERT INTO library_versions (id, item_id, version, text, text_hash, file_id, set_by, set_at)
         SELECT ?3, i.id, (SELECT COALESCE(MAX(version), 0) + 1 FROM library_versions WHERE item_id = ?1), ?4, ?5, ?6, ?7, ?8
         FROM library_items i WHERE i.id = ?1 AND i.revision = ?2`,
      )
      .bind(
        ...[next.id, next.revision, crypto.randomUUID(), next.text, next.hash],
        ...[next.file, written.actor.id, at],
      ),
    db
      .prepare(
        `UPDATE library_files SET taken_at = ?2 WHERE id = ?1 AND taken_at IS NULL
         AND EXISTS (SELECT 1 FROM library_versions WHERE file_id = ?1)`,
      )
      .bind(next.file, at),
    filesInUse(db, next.id, written.now),
  ];
};

/** The item that has these words now, if any. */
const itemWith = async (db: D1Database, hash: string): Promise<string | null> =>
  (
    await db
      .prepare("SELECT item_id FROM library_versions WHERE text_hash = ?1 AND replaced_at IS NULL")
      .bind(hash)
      .first<{ item_id: string }>()
  )?.item_id ?? null;

/** The item whose version in use came from this file, put there by them: the change was made, and its answer lost. */
const doneAlready = async (db: D1Database, file: string, by: string): Promise<string | null> =>
  (
    await db
      .prepare("SELECT item_id FROM library_versions WHERE file_id = ?1 AND set_by = ?2 AND replaced_at IS NULL")
      .bind(file, by)
      .first<{ item_id: string }>()
  )?.item_id ?? null;

const nameTaken = async (db: D1Database, name: string, but: string): Promise<boolean> =>
  (await db
    .prepare("SELECT 1 FROM library_items WHERE name = ?1 COLLATE NOCASE AND id <> ?2")
    .bind(name, but)
    .first()) !== null;

/** Adds a file as an item of its own. */
export async function addLibraryItem(
  db: D1Database,
  given: Filed & { readonly name: string; readonly role: LibraryRole },
  written: Written,
): Promise<Done | LibraryWrong> {
  const name = given.name.trim();
  const text = evenedText(given.text);
  const [wrongName, wrongText] = [nameRefusal(name), textRefusal(text)];
  if (wrongName !== null) return { outcome: "wrong", why: `name.${wrongName}` };
  if (wrongText !== null) return { outcome: "wrong", why: `text.${wrongText}` };

  const hash = await hashOf(text);
  const id = `library_${crypto.randomUUID()}`;
  const revision = crypto.randomUUID();
  const [added] = await db.batch([
    db
      .prepare(
        `INSERT INTO library_items (id, name, role, revision, added_by, added_at, checked_by, checked_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?5, ?6 WHERE ${FILE_WAITS(7, 5)} AND ${WORDS_NEW(8)}
         ON CONFLICT DO NOTHING`,
      )
      .bind(id, name, given.role, revision, written.actor.id, written.now.toISOString(), given.file, hash),
    ...versionStatements(db, written, { id, revision, text, hash, file: given.file }),
    entered(db, written, { action: "library.add", id, revision }),
  ]);
  if (added?.meta.changes === 1) return { outcome: "done", id };
  const already = await doneAlready(db, given.file, written.actor.id);
  if (already !== null) return { outcome: "done", id: already };
  const same = await itemWith(db, hash);
  if (same !== null) return { outcome: "twice", item: same };
  return (await nameTaken(db, name, id)) ? { outcome: "wrong", why: "name.taken" } : { outcome: "no_file" };
}

/** Why a change of an item was not made, once it is known it was not. */
async function whyNot(
  db: D1Database,
  { id, revision }: Move,
): Promise<Exclude<LibraryMoved, Done | LibraryWrong> | null> {
  const item = await libraryItem(db, id);
  if (item === null) return { outcome: "not_found" };
  if (item.own || item.retired !== null) return { outcome: "not_changeable" };
  return item.revision === revision ? null : { outcome: "conflict" };
}

const CHANGEABLE = "id = ?1 AND revision = ?2 AND added_by IS NOT NULL AND retired_at IS NULL";

/** Puts a file in place of the one in use, for every kind of call that uses the item. */
export async function replaceLibraryFile(db: D1Database, move: Move & Filed, written: Written): Promise<LibraryMoved> {
  const text = evenedText(move.text);
  const wrong = textRefusal(text);
  if (wrong !== null) return { outcome: "wrong", why: `text.${wrong}` };
  const hash = await hashOf(text);
  const revision = crypto.randomUUID();
  const [replaced] = await db.batch([
    db
      .prepare(
        `UPDATE library_items SET revision = ?3, checked_by = ?4, checked_at = ?5
         WHERE ${CHANGEABLE} AND ${FILE_WAITS(6, 4)} AND ${WORDS_NEW(7)}`,
      )
      .bind(move.id, move.revision, revision, written.actor.id, written.now.toISOString(), move.file, hash),
    ...versionStatements(db, written, { id: move.id, revision, text, hash, file: move.file }),
    entered(db, written, { action: "library.replace", id: move.id, revision }),
  ]);
  if (replaced?.meta.changes === 1) return { outcome: "done", id: move.id };
  if ((await doneAlready(db, move.file, written.actor.id)) === move.id) return { outcome: "done", id: move.id };
  const why = await whyNot(db, move);
  if (why !== null) return why;
  const same = await itemWith(db, hash);
  return same === null ? { outcome: "no_file" } : { outcome: "twice", item: same };
}

/** Uses an older version again, as the next one. */
export async function useVersionAgain(
  db: D1Database,
  move: Move & { readonly version: number },
  written: Written,
): Promise<LibraryMoved> {
  const older = await db
    .prepare("SELECT text, text_hash, file_id, replaced_at FROM library_versions WHERE item_id = ?1 AND version = ?2")
    .bind(move.id, move.version)
    .first<{ text: string; text_hash: string; file_id: string | null; replaced_at: string | null }>();
  if (older === null) return { outcome: "not_found" };
  const revision = crypto.randomUUID();
  const [back] = await db.batch([
    db
      .prepare(
        `UPDATE library_items SET revision = ?3, checked_by = ?4, checked_at = ?5
         WHERE ${CHANGEABLE} AND ${WORDS_NEW(6)}`,
      )
      .bind(move.id, move.revision, revision, written.actor.id, written.now.toISOString(), older.text_hash),
    ...versionStatements(db, written, {
      ...{ id: move.id, revision, text: older.text, hash: older.text_hash },
      file: older.file_id,
    }),
    entered(db, written, { action: "library.back", id: move.id, revision }),
  ]);
  if (back?.meta.changes === 1) return { outcome: "done", id: move.id };
  const why = await whyNot(db, move);
  if (why !== null) return why;
  const same = await itemWith(db, older.text_hash);
  // In use already: nothing is left to do.
  return same === null || same === move.id ? { outcome: "done", id: move.id } : { outcome: "twice", item: same };
}

/** Renames an item, or gives it another role. */
export async function setLibraryItem(
  db: D1Database,
  move: Move & { readonly name?: string | undefined; readonly role?: LibraryRole | undefined },
  written: Written,
): Promise<LibraryMoved> {
  const name = move.name?.trim();
  const wrong = name === undefined ? null : nameRefusal(name);
  if (wrong !== null) return { outcome: "wrong", why: `name.${wrong}` };
  if (name !== undefined && (await nameTaken(db, name, move.id))) return { outcome: "wrong", why: "name.taken" };
  const revision = crypto.randomUUID();
  const [set] = await db.batch([
    db
      .prepare(
        `UPDATE OR IGNORE library_items SET revision = ?3, name = COALESCE(?4, name), role = COALESCE(?5, role)
         WHERE ${CHANGEABLE}`,
      )
      .bind(move.id, move.revision, revision, name ?? null, move.role ?? null),
    entered(db, written, { action: "library.set", id: move.id, revision }),
  ]);
  if (set?.meta.changes === 1) return { outcome: "done", id: move.id };
  return (await whyNot(db, move)) ?? { outcome: "wrong", why: "name.taken" };
}

/** Says an item's text is still right. Nothing of it changes, so whoever has it open goes on with what they do. */
export async function checkLibraryItem(db: D1Database, move: Move, written: Written): Promise<LibraryMoved> {
  const [checked] = await db.batch([
    db
      .prepare(`UPDATE library_items SET checked_by = ?3, checked_at = ?4 WHERE ${CHANGEABLE}`)
      .bind(move.id, move.revision, written.actor.id, written.now.toISOString()),
    entered(db, written, { action: "library.check", id: move.id, revision: move.revision }),
  ]);
  if (checked?.meta.changes === 1) return { outcome: "done", id: move.id };
  return (await whyNot(db, move)) ?? { outcome: "conflict" };
}

/** Takes an item no kind of call uses out of the library. Its versions are kept, and it can be brought back. */
export async function retireLibraryItem(db: D1Database, move: Move, written: Written): Promise<LibraryMoved> {
  const revision = crypto.randomUUID();
  const [retired] = await db.batch([
    db
      .prepare(
        `UPDATE library_items SET revision = ?3, retired_by = ?4, retired_at = ?5
         WHERE ${CHANGEABLE} AND NOT EXISTS (${kindsUsingSql(1)})`,
      )
      .bind(move.id, move.revision, revision, written.actor.id, written.now.toISOString()),
    filesInUse(db, move.id, written.now),
    entered(db, written, { action: "library.retire", id: move.id, revision }),
  ]);
  if (retired?.meta.changes === 1) return { outcome: "done", id: move.id };
  return (await whyNot(db, move)) ?? { outcome: "in_use" };
}

/** Brings a retired item back as it was. */
export async function restoreLibraryItem(db: D1Database, move: Move, written: Written): Promise<LibraryMoved> {
  const revision = crypto.randomUUID();
  const [back] = await db.batch([
    db
      .prepare(
        `UPDATE library_items SET revision = ?3, retired_by = NULL, retired_at = NULL
         WHERE id = ?1 AND revision = ?2 AND retired_at IS NOT NULL`,
      )
      .bind(move.id, move.revision, revision),
    filesInUse(db, move.id, written.now),
    entered(db, written, { action: "library.restore", id: move.id, revision }),
  ]);
  if (back?.meta.changes === 1) return { outcome: "done", id: move.id };
  return (await libraryItem(db, move.id)) === null ? { outcome: "not_found" } : { outcome: "conflict" };
}
