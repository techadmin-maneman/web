// The fully migrated database, built once per test run on Node's SQLite and handed to every Worker test file as
// statements (vitest.config.ts, TEST_SCHEMA): a file replays the result in one batch, where applying the migrations one
// by one was most of its time. test/worker/platform/schema-snapshot.test.ts holds it to what applying them in D1 leaves.

import { databaseThrough } from "./migrations.ts";

// A type, not an interface, and every key present: a binding takes only what is known to be JSON.
export type SnapshotStatement = { sql: string; params: (string | number | null)[] };

interface MasterRow {
  type: string;
  name: string;
  sql: string;
}

const ORDER = ["table", "index", "view"];

export function schemaSnapshot(): SnapshotStatement[] {
  const db = databaseThrough();
  // Creation order within each kind; tables first, then indexes and views, rows, and the triggers last, so no
  // trigger fires on the rows being put back.
  const master = db
    .prepare(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
    )
    .all() as unknown as MasterRow[];
  const out: SnapshotStatement[] = [];
  for (const type of ORDER) for (const row of master) if (row.type === type) out.push({ sql: row.sql, params: [] });
  for (const table of master.filter((row) => row.type === "table")) {
    const rows = db.prepare(`SELECT * FROM "${table.name}"`).all() as Record<string, string | number | null>[];
    for (const row of rows) {
      const columns = Object.keys(row);
      out.push({
        sql: `INSERT INTO "${table.name}" (${columns.map((column) => `"${column}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        params: Object.values(row),
      });
    }
  }
  for (const row of master) if (row.type === "trigger") out.push({ sql: row.sql, params: [] });
  db.close();
  return out;
}
