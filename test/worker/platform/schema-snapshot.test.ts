import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// The Worker tests start from test/node/database/worker-schema.ts's statements, built on Node's SQLite, not from
// applyD1Migrations. This holds the two to the same database: every object's SQL, the order triggers fire in, and every
// row. A row's time is when its migration ran, so times are compared as times, not as moments.

const MOMENT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?Z?$/;

function withoutMoments(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        typeof value === "string" && MOMENT.test(value) ? "<time>" : value,
      ]),
    ),
  );
}

async function state(): Promise<unknown> {
  const master = await env.DB.prepare(
    `SELECT type, name, tbl_name, sql FROM sqlite_master
     WHERE name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*' AND name <> 'd1_migrations' ORDER BY type, name`,
  ).all<{ type: string; name: string }>();
  const tables = master.results.filter((entry) => entry.type === "table").map((entry) => entry.name);
  const rows = await env.DB.batch(tables.map((table) => env.DB.prepare(`SELECT * FROM "${table}" ORDER BY rowid`)));
  const triggers = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY rowid").all();
  return {
    master: master.results,
    rows: rows.map((result) => withoutMoments(result.results as Record<string, unknown>[])),
    triggers: triggers.results,
  };
}

describe("the migrated database the Worker tests start from", () => {
  it("is what applying every migration in D1 leaves", async () => {
    const fromSnapshot = await state();
    await reset();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    expect(await state()).toEqual(fromSnapshot);
  }, 120_000);
});
