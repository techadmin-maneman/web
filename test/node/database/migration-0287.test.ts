// Migration 0287: current_patches widened to a type that is none of our range's
// (docs/decisions/0420-the-demo-and-the-hair-patch.md), applied to a database that already holds some. Every name and
// number is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_other_current_patch.sql");
const ON = "2026-12-01T06:30:00.000Z";
const ROWS = "SELECT * FROM current_patches ORDER BY rowid";

it("keeps every hair patch recorded as it was, and takes one of another type", () => {
  const db = databaseBefore(THIS);
  db.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p', ?, '+919810000001', 'A Lead')").run(
    ON,
  );
  const record = (id: string, kind: string, replacedAt: string | null) =>
    db
      .prepare(
        `INSERT INTO current_patches (id, person_id, kind, fitted_month, ends_month, calls_stopped_at, recorded_at,
           replaced_at) VALUES (?, 'p', ?, '2026-09', '2027-03', ?, ?, ?)`,
      )
      .run(id, kind, ON, ON, replacedAt);
  record("first", "french_lace", ON);
  record("now", "silk", null);
  const before = db.prepare(ROWS).all();

  apply(db, THIS);

  expect(db.prepare(ROWS).all()).toEqual(before);
  // One stands at a time, as before.
  expect(() => record("second", "other", null)).toThrow(/UNIQUE/);
  db.prepare("UPDATE current_patches SET replaced_at = ? WHERE id = 'now'").run(ON);
  record("second", "other", null);
  expect(() => record("third", "lace", ON)).toThrow(/CHECK/);
});
