// Migration 0345: staff's notes of a wrong number made before it are kept though the lead is lost no more, but for one
// taken back and one whose number changed since (docs/decisions/0479-told-of-their-own-visit.md). Everyone is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_a_number_noted_wrong.sql");
const at = (day: number) => `2026-12-0${String(day)}T06:30:00.000Z`;

it("keeps the notes that stand, and ends each as its number changes", () => {
  const db = databaseBefore(THIS);
  const said = (person: string, day: number, action: string, reason: string | null) =>
    db
      .prepare(
        `INSERT INTO audit_log (at, surface, actor_kind, actor, action, subject_kind, subject_id, detail)
         VALUES (?, 'ops', 'staff', 'asha@maneman.test', ?, 'person', ?, ?)`,
      )
      .run(at(day), action, person, reason === null ? null : JSON.stringify({ lost_reason: reason }));
  for (const [nth, person] of [
    "lifted",
    "taken-back",
    "changed",
    "again",
    "price",
    "never",
    "other-back",
    "corrected",
  ].entries())
    db.exec(`INSERT INTO people (id, created_at, mobile_e164, name)
        VALUES ('${person}', '${at(1)}', '+91981000008${String(nth)}', 'A Lead');
      INSERT INTO person_attribution (person_id, updated_at) VALUES ('${person}', '${at(1)}');`);
  for (const person of ["lifted", "taken-back", "changed", "again", "other-back", "corrected"])
    said(person, 2, "client.lost", "wrong_number");
  for (const person of ["taken-back", "again"]) said(person, 3, "client.lost_taken_back", null);
  said("again", 4, "client.lost", "wrong_number");
  said("price", 2, "client.lost", "price");
  // Lost again for something else, and that loss alone taken back; and one where it cannot be told which was meant.
  for (const person of ["other-back", "corrected"]) said(person, 3, "client.lost", "price");
  said("other-back", 4, "client.lost_taken_back", null);
  db.exec(`INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, decided_at)
    VALUES ('n1', 'changed', '${at(2)}', '+919810000082', 'confirmed', '${at(3)}')`);
  apply(db, THIS);

  const noted = () =>
    db
      .prepare(
        "SELECT person_id, number_wrong_at FROM person_attribution WHERE number_wrong_at IS NOT NULL ORDER BY person_id",
      )
      .all();
  expect(noted()).toEqual([
    { person_id: "again", number_wrong_at: at(4) },
    { person_id: "corrected", number_wrong_at: at(2) },
    { person_id: "lifted", number_wrong_at: at(2) },
    { person_id: "other-back", number_wrong_at: at(2) },
  ]);
  db.exec("UPDATE people SET name = 'Another Name' WHERE id = 'again'");
  db.exec("UPDATE people SET mobile_e164 = '+919810000099' WHERE id = 'lifted'");
  expect(noted()).toEqual([
    { person_id: "again", number_wrong_at: at(4) },
    { person_id: "corrected", number_wrong_at: at(2) },
    { person_id: "other-back", number_wrong_at: at(2) },
  ]);
});

it("keeps a note the Worker before it writes, which knows of the reason alone, and none that a merge brings", () => {
  const db = databaseBefore(THIS);
  apply(db, THIS);
  for (const [nth, person] of ["first", "since", "merged"].entries())
    db.exec(`INSERT INTO people (id, created_at, mobile_e164, name)
      VALUES ('${person}', '${at(1)}', '+91981000009${String(nth)}', 'A Lead')`);
  db.exec(
    `INSERT INTO person_attribution (person_id, updated_at) VALUES ('since', '${at(1)}'), ('merged', '${at(1)}')`,
  );
  for (const person of ["first", "since"])
    db.exec(`INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at)
      VALUES ('${person}', 'wrong_number', '${at(2)}', '${at(2)}')
      ON CONFLICT (person_id) DO UPDATE SET lost_reason = excluded.lost_reason, updated_at = excluded.updated_at`);
  db.exec("UPDATE person_attribution SET lost_reason = 'wrong_number' WHERE person_id = 'merged'");
  const noted = "SELECT person_id, number_wrong_at FROM person_attribution ORDER BY person_id";
  expect(db.prepare(noted).all()).toEqual([
    { person_id: "first", number_wrong_at: at(2) },
    { person_id: "merged", number_wrong_at: null },
    { person_id: "since", number_wrong_at: at(2) },
  ]);
});
