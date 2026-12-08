// Migration 0270: a hair profile's version from the client's own answers
// (docs/decisions/0384-the-questions-before-a-visit.md), applied to a table that already holds versions. Every name and
// number is made up.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_a_profile_from_the_client.sql");

const AT = "2026-11-01T06:30:00.000Z";

const EVERY_VERSION = "SELECT * FROM hair_profiles ORDER BY created_at, rowid";

/** A database with a client, a technician and three versions of the client's profile, two of one moment. */
function withVersions(): DatabaseSync {
  const db = databaseBefore(THIS);
  db.exec(`
    INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p1', '${AT}', '+919810000001', 'A Client');
    INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at)
      VALUES ('t1', 'resource-1', 'A Technician', 'AT', 1, '${AT}');
    INSERT INTO hair_profiles (id, person_id, technician_id, created_at, norwood_stage, head_circumference_in, wave, remedies)
      VALUES ('z', 'p1', 't1', '${AT}', 'IV', 22.6, 'wavy', '["none"]');
    INSERT INTO hair_profiles (id, person_id, staff, created_at, norwood_stage) VALUES ('a', 'p1', 'ops@maneman.test', '${AT}', 'V');
    INSERT INTO hair_profiles (id, person_id, staff, created_at, skin_and_allergies)
      VALUES ('m', 'p1', 'ops@maneman.test', '2026-11-02T06:30:00.000Z', 'Dry');
  `);
  return db;
}

const recordedBy = (db: DatabaseSync, technician: string | null, staff: string | null) => () =>
  db
    .prepare("INSERT INTO hair_profiles (id, person_id, technician_id, staff, created_at) VALUES (?, 'p1', ?, ?, ?)")
    .run(crypto.randomUUID(), technician, staff, AT);

const running = (db: DatabaseSync, sql: string) => () => {
  db.exec(sql);
};

describe("migration 0270", () => {
  it("keeps every version as it was, in the order they were written", () => {
    const db = withVersions();
    const before = db.prepare(EVERY_VERSION).all();
    expect(before.map((row) => row.id)).toEqual(["z", "a", "m"]);
    apply(db, THIS);
    expect(db.prepare(EVERY_VERSION).all()).toEqual(before);
    db.close();
  });

  it("takes a version under neither a technician nor staff, and none under both", () => {
    const db = withVersions();
    expect(recordedBy(db, null, null)).toThrow(/CHECK/);
    apply(db, THIS);
    expect(recordedBy(db, null, null)).not.toThrow();
    expect(recordedBy(db, "t1", "ops@maneman.test")).toThrow(/CHECK/);
    db.close();
  });

  it("holds the new table as it held the old: a version is never changed or deleted, and one event lands once", () => {
    const db = withVersions();
    apply(db, THIS);
    expect(running(db, "UPDATE hair_profiles SET norwood_stage = 'VI' WHERE id = 'z'")).toThrow(/never changed/);
    expect(running(db, "DELETE FROM hair_profiles")).toThrow(/kept/);
    db.exec(
      "UPDATE hair_profiles SET norwood_stage = NULL, head_circumference_cm = NULL, remedies = NULL WHERE id = 'z'",
    );
    expect(
      db.prepare("SELECT norwood_stage, head_circumference_in, remedies FROM hair_profiles WHERE id = 'z'").get(),
    ).toEqual({ norwood_stage: null, head_circumference_in: null, remedies: null });
    expect(
      db
        .prepare(
          "SELECT name, type FROM sqlite_master WHERE tbl_name = 'hair_profiles' AND sql IS NOT NULL ORDER BY name",
        )
        .all(),
    ).toEqual([
      { name: "hair_profiles", type: "table" },
      { name: "hair_profiles_by_event", type: "index" },
      { name: "hair_profiles_by_person", type: "index" },
      { name: "hair_profiles_inches_blanked", type: "trigger" },
      { name: "hair_profiles_no_delete", type: "trigger" },
      { name: "hair_profiles_only_blanked", type: "trigger" },
    ]);
    db.close();
  });
});
