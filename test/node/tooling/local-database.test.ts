// The local D1 the browser tests start from (scripts/lib/local-database.ts), on a few small migrations. On the real ones
// the smoke job compares it with what wrangler's own apply leaves (.github/workflows/ci.yml).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyMigrations,
  contentsOf,
  differences,
  migrationsIn,
  withLocalDatabase,
  type Contents,
  type Migration,
} from "../../../scripts/lib/local-database.ts";

const COLOURS = { name: "0001_colours.sql", sql: "CREATE TABLE colours (name TEXT NOT NULL, made_at TEXT);" };
const STAMP = {
  name: "0002_stamp.sql",
  sql: `CREATE TRIGGER colours_stamped AFTER INSERT ON colours BEGIN
          UPDATE colours SET made_at = CURRENT_TIMESTAMP WHERE rowid = NEW.rowid;
        END;
        INSERT INTO colours (name) VALUES ('it''s; brown');`,
};
/** Its first statement works and its second does not. */
const BROKEN = { name: "0003_broken.sql", sql: "CREATE TABLE sizes (name TEXT);\nINSERT INTO nowhere VALUES (1);" };

let folder = "";
beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), "mm-local-database-test-"));
});
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** What `migrations` leave in a database of their own, and what stopped them, if anything did. */
async function made(name: string, migrations: readonly Migration[]): Promise<{ contents: Contents; refused: string }> {
  return withLocalDatabase(path.join(folder, name), async (db) => {
    const refused = await applyMigrations(db, migrations).then(
      () => "",
      (error: unknown) => String(error),
    );
    return { contents: await contentsOf(db), refused };
  });
}

describe("the local D1 made in one go", () => {
  it("holds what each migration makes, in order, and the record that each ran", async () => {
    const { contents, refused } = await made("whole", [COLOURS, STAMP]);
    expect(refused).toBe("");
    expect(contents.get("the rows of colours")).toBe('[{"name":"it\'s; brown","made_at":"<time>"}]');
    expect(contents.has("trigger colours_stamped")).toBe(true);
    expect(JSON.parse(contents.get("the rows of d1_migrations") ?? "")).toEqual([
      { id: 1, name: COLOURS.name, applied_at: "<time>" },
      { id: 2, name: STAMP.name, applied_at: "<time>" },
    ]);
  });

  it("stops at a migration that fails, names it, and keeps nothing of it or of any after it", async () => {
    const { contents, refused } = await made("broken", [COLOURS, BROKEN, STAMP]);
    expect(refused).toContain("migrations/0003_broken.sql does not apply");
    expect(refused).toContain("nowhere");
    expect(contents.has("table sizes")).toBe(false);
    expect(contents.has("trigger colours_stamped")).toBe(false);
    expect(contents.get("the rows of d1_migrations")).not.toContain(BROKEN.name);
  });

  it("is still there for the next program that opens it", async () => {
    await made("kept", [COLOURS]);
    const again = await withLocalDatabase(path.join(folder, "kept"), contentsOf);
    expect(again.has("table colours")).toBe(true);
  });
});

describe("the comparison of two databases", () => {
  it("names every object, row and record that differs, whichever of the two holds it", async () => {
    const [one, other] = await Promise.all([
      made("one", [COLOURS, STAMP]),
      made("other", [COLOURS, { ...STAMP, sql: STAMP.sql.replace("brown", "black") }, { name: "0003.sql", sql: "" }]),
    ]);
    const expected = ["the rows of colours", "the rows of d1_migrations", "the rows of sqlite_sequence"];
    expect(differences(one.contents, other.contents).sort()).toEqual(expected);
    expect(differences(other.contents, one.contents).sort()).toEqual(expected);
    expect(differences(one.contents, one.contents)).toEqual([]);
    expect(differences(new Map(), one.contents)).toContain("trigger colours_stamped");
  });
});

it("reads the migrations by name, in order, and nothing else in their folder", () => {
  const source = mkdtempSync(path.join(folder, "migrations-"));
  for (const file of ["0002_b.sql", "0001_a.sql", "notes.md"]) writeFileSync(path.join(source, file), `-- ${file}`);
  expect(migrationsIn(source)).toEqual([
    { name: "0001_a.sql", sql: "-- 0001_a.sql" },
    { name: "0002_b.sql", sql: "-- 0002_b.sql" },
  ]);
});
