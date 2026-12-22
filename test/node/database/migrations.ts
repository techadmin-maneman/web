// The real migration files applied to an in-memory SQLite database as D1 applies them: each in a transaction of its
// own, with foreign keys enforced.

import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export const MIGRATIONS: readonly string[] = readdirSync("migrations")
  .filter((file) => file.endsWith(".sql"))
  .sort();

/** The one migration file whose name holds `part`, as "0044_" or "_retire_generic_first_fit.sql". */
export function migrationNamed(part: string): string {
  const found = MIGRATIONS.filter((file) => file.includes(part));
  if (found.length !== 1) throw new Error(`${String(found.length)} migrations are named ${part}`);
  return found[0] ?? "";
}

export function apply(db: DatabaseSync, file: string): void {
  try {
    db.exec("BEGIN");
    db.exec(readFileSync(`migrations/${file}`, "utf8"));
    db.exec("COMMIT");
  } catch (error) {
    // SQLite's own words name no file, and vitest.config.ts applies them all before any test.
    throw new Error(`migrations/${file} does not apply: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
}

/** Each database `copyOf` has built, as bytes. Vitest loads this module afresh for each test file. */
const built = new Map<string, Uint8Array>();

/**
 * The database `build` makes, called `name`: built once a test file, and a copy of its own for each caller, to write
 * to as they like. Applying every migration takes seconds on a busy machine, and a copy milliseconds.
 */
export function copyOf(name: string, build: () => DatabaseSync): DatabaseSync {
  let bytes = built.get(name);
  if (bytes === undefined) {
    const original = build();
    bytes = original.serialize();
    original.close();
    built.set(name, bytes);
  }
  const copy = new DatabaseSync(":memory:");
  copy.deserialize(bytes);
  copy.exec("PRAGMA foreign_keys = ON");
  return copy;
}

/** A database with every migration before `file` applied. */
export function databaseBefore(file: string): DatabaseSync {
  return copyOf(`before ${file}`, () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    for (const earlier of MIGRATIONS.filter((name) => name < file)) apply(db, earlier);
    return db;
  });
}

/** A database with every migration up to `file` applied, `file` too: all of them unless one is named. */
export function databaseThrough(file = MIGRATIONS.at(-1) ?? ""): DatabaseSync {
  return copyOf(`through ${file}`, () => {
    const db = databaseBefore(file);
    apply(db, file);
    return db;
  });
}
