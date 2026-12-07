// Migration 0267: technicians' alerts as they were, in a table that also takes the kit's
// (docs/decisions/0378-tools-and-kits.md), and the triggers that write a job's alerts still writing them.

import { describe, expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_kit_alerts.sql");

describe("migration 0267", () => {
  it("keeps every alert, its indexes and triggers, and takes the kit's kinds", () => {
    const db = databaseBefore(THIS);
    const named = () =>
      db.prepare("SELECT type, name FROM sqlite_master WHERE name LIKE 'tech_alerts_%' ORDER BY type, name").all();
    const before = named();
    db.prepare(
      `INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at)
       VALUES ('imran', 'imran', 'Imran Qureshi', 'IQ', 1, '2026-10-01T00:00:00Z')`,
    ).run();
    db.prepare(
      `INSERT INTO tech_alerts (id, technician_id, kind, date, starts_at, jobs, once_key, sent_at, pushed_at, read_at)
       VALUES ('a', 'imran', 'day_ahead', '2026-12-08', '2026-12-08T04:30:00.000Z', 3, 'day:2026-12-08',
         '2026-12-07T12:30:00.000Z', '2026-12-07T12:31:00.000Z', NULL)`,
    ).run();
    const alert = db.prepare("SELECT * FROM tech_alerts").get();
    apply(db, THIS);

    expect(named()).toEqual(before);
    expect(db.prepare("SELECT * FROM tech_alerts").all()).toEqual([{ ...alert, note: null }]);
    const add = db.prepare(
      `INSERT INTO tech_alerts (id, technician_id, kind, date, once_key, sent_at, note)
       VALUES (?1, 'imran', ?1, '2026-12-07', ?1, '2026-12-07T06:00:00.000Z', 'You have enough')`,
    );
    for (const kind of ["kit_sent", "items_sent", "request_declined"]) add.run(kind);
    expect(() => add.run("anything else")).toThrow(/CHECK/);
    db.close();
  });
});
