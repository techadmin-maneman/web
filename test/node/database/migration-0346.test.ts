// Migration 0346: every version of a kind of call begins again with the first voice and model, in words the release before
// can read too (docs/decisions/0480-every-call-as-the-owners-agent.md). Everything said is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_the_voice_calls_begin_with.sql");

it("gives every version no voice and the first model, and changes nothing else of it", () => {
  const db = databaseBefore(THIS);
  const add = (version: number, shape: object, approved: string | null) =>
    db
      .prepare(
        `INSERT INTO call_kind_versions (id, kind_id, version, shape, revision, set_at, approved_by, approved_at)
         VALUES (?, 'demo_booking', ?, ?, ?, '2026-12-01', ?, ?)`,
      )
      .run(`v${String(version)}`, version, JSON.stringify(shape), `r${String(version)}`, approved, approved);
  add(2, { brief: "Ask.", voice: "meera", model: "model_2", told: ["area"] }, "2026-12-02");
  add(3, { brief: "Ask again.", voice: "asha", model: "model_1" }, null);
  apply(db, THIS);
  const kept = db.prepare("SELECT shape, revision FROM call_kind_versions WHERE version > 1 ORDER BY version").all();
  expect(kept.map(({ shape, revision }) => [JSON.parse(String(shape)) as unknown, revision])).toEqual([
    [{ brief: "Ask.", voice: null, model: "model_1", told: ["area"] }, "r2"],
    [{ brief: "Ask again.", voice: null, model: "model_1" }, "r3"],
  ]);
  const others = db
    .prepare("SELECT DISTINCT shape ->> '$.voice' AS voice, shape ->> '$.model' AS model FROM call_kind_versions")
    .all();
  expect(others).toEqual([{ voice: null, model: "model_1" }]);
});
