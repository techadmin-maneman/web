// Makes the local D1 the browser tests start from: every migration, in order, on an empty one.
//
//   node scripts/ci/local-database.ts
//
// With --check it makes one in a folder of its own and fails unless the local D1, which `wrangler d1 migrations apply`
// has just made, holds the same: every object, every row and the record of what ran. The smoke job runs that, so what a
// release applies its migrations with and what the browser tests start from are held to each other on every run.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  applyMigrations,
  contentsOf,
  differences,
  LOCAL_STATE,
  migrationsIn,
  withLocalDatabase,
} from "../lib/local-database.ts";

const migrations = migrationsIn("migrations");

if (process.argv[2] === "--check") {
  const scratch = mkdtempSync(path.join(tmpdir(), "mm-local-database-check-"));
  try {
    const byWrangler = await withLocalDatabase(LOCAL_STATE, contentsOf);
    const inOneGo = await withLocalDatabase(scratch, async (db) => {
      await applyMigrations(db, migrations);
      return contentsOf(db);
    });
    const different = differences(byWrangler, inOneGo);
    for (const name of different) console.error(`::error::not what wrangler's own apply leaves: ${name}`);
    if (different.length > 0) process.exitCode = 1;
    else console.log(`the same database both ways: ${String(byWrangler.size)} parts compared`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
} else {
  await withLocalDatabase(LOCAL_STATE, (db) => applyMigrations(db, migrations));
  console.log(`${String(migrations.length)} migrations applied`);
}
