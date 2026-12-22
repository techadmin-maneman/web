// The local D1 the browser tests start from, made with one local D1 kept open. `wrangler d1 migrations apply` starts and
// stops one for every migration, which is nearly all of its time. What each migration is sent as is wrangler's own: its
// file and the record that it ran, in one batch, so a migration that fails leaves nothing of itself and stops the rest.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from "wrangler";
import { z } from "zod";
import { readJsonc } from "./jsonc.ts";

/** Where wrangler keeps the local D1, and everything else it stands in for. */
export const LOCAL_STATE = ".wrangler/state/v3";

const Config = z.object({
  compatibility_date: z.string(),
  d1_databases: z.array(z.object({ binding: z.string(), database_name: z.string(), database_id: z.string() })),
});

export interface Migration {
  readonly name: string;
  readonly sql: string;
}

/** The migrations in `folder`, in the order wrangler applies them. */
export function migrationsIn(folder: string): Migration[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(path.join(folder, name), "utf8") }));
}

/** `work` with the local D1 kept under `state`, from a config of that database alone: nothing else of the Worker's starts. */
export async function withLocalDatabase<T>(state: string, work: (db: D1Database) => Promise<T>): Promise<T> {
  const config = Config.parse(readJsonc("wrangler.jsonc"));
  const scratch = mkdtempSync(path.join(tmpdir(), "mm-local-database-"));
  const configPath = path.join(scratch, "wrangler.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      name: "mm-local-database",
      compatibility_date: config.compatibility_date,
      d1_databases: config.d1_databases.filter((each) => each.binding === "DB"),
    }),
  );
  try {
    const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath, persist: { path: path.resolve(state) } });
    try {
      return await work(proxy.env.DB);
    } finally {
      await proxy.dispose();
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// Wrangler's own words for its record of what ran, spaces included: the database keeps a table's SQL as it was written.
const RECORD_TABLE = `CREATE TABLE IF NOT EXISTS "d1_migrations"(
		id         INTEGER PRIMARY KEY AUTOINCREMENT,
		name       TEXT UNIQUE,
		applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
);`;

/** Applies `migrations` in order to an empty database, each in a transaction of its own. */
export async function applyMigrations(db: D1Database, migrations: readonly Migration[]): Promise<void> {
  await db.prepare(RECORD_TABLE).run();
  for (const { name, sql } of migrations) {
    const queries = splitSqlQuery(
      `${sql}\nINSERT INTO "d1_migrations" (name)\nvalues ('${name.replaceAll("'", "''")}');`,
    );
    try {
      await db.batch(queries.map((query) => db.prepare(query)));
    } catch (error) {
      throw new Error(`migrations/${name} does not apply: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
  }
}

/** What a database holds, by name: each object's SQL, the order they were made in, and each table's rows. */
export type Contents = ReadonlyMap<string, string>;

// A row's time is when its migration ran, so times are compared as times, not as moments.
const MOMENT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?Z?$/;

export async function contentsOf(db: D1Database): Promise<Contents> {
  const master = await db
    .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT GLOB '_cf_*' ORDER BY rowid")
    .all<{ type: string; name: string; tbl_name: string; sql: string | null }>();
  const contents = new Map<string, string>();
  contents.set("the order they were made in", master.results.map((each) => `${each.type} ${each.name}`).join("\n"));
  for (const each of master.results)
    contents.set(`${each.type} ${each.name}`, JSON.stringify([each.tbl_name, each.sql]));
  for (const { name } of master.results.filter((each) => each.type === "table")) {
    const { results } = await db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
    const rows = JSON.stringify(results, (_, value: unknown) =>
      typeof value === "string" && MOMENT.test(value) ? "<time>" : value,
    );
    contents.set(`the rows of ${name}`, rows);
  }
  return contents;
}

/** The names under which two databases differ, those only one of them holds included. */
export function differences(one: Contents, other: Contents): string[] {
  return [...new Set([...one.keys(), ...other.keys()])].filter((name) => one.get(name) !== other.get(name));
}
