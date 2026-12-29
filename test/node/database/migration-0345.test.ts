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

/** A database of made-up records, each on a number of its own, and what the log says of them. */
function before() {
  const db = databaseBefore(THIS);
  const logs = (person: string, day: number, action: string, detail: object | null) =>
    db
      .prepare(
        `INSERT INTO audit_log (at, surface, actor_kind, actor, action, subject_kind, subject_id, detail)
         VALUES (?, 'ops', 'staff', 'asha@maneman.test', ?, ?, ?, ?)`,
      )
      .run(
        at(day),
        action,
        action === "number_change.decide" ? "number_change" : "person",
        person,
        JSON.stringify(detail),
      );
  const people = (...ids: string[]) => {
    for (const id of ids) {
      const { n } = db.prepare("SELECT COUNT(*) AS n FROM people").get() as { n: number };
      db.exec(`INSERT INTO people (id, created_at, mobile_e164, name)
          VALUES ('${id}', '${at(1)}', '+9198100001${String(n).padStart(2, "0")}', 'A Lead');
        INSERT INTO person_attribution (person_id, updated_at) VALUES ('${id}', '${at(1)}');`);
    }
  };
  /** The number of `id` given to a client who proved it. */
  const givesUp = (id: string, day: number) => {
    logs(`change-of-${id}`, day, "number_change.decide", { decision: "confirm", released_from: id });
    db.exec(`UPDATE people SET mobile_e164 = 'released:${id}' WHERE id = '${id}'`);
  };
  /** One record merged into another by the statements the Worker before this one writes. */
  const merges = (kept: string, merged: string, day: number) => {
    logs(kept, day, "client.merge", { merged, spoke_to_client: true });
    db.exec(`UPDATE people SET merged_into = '${kept}' WHERE id = '${merged}';
      UPDATE people SET merged_into = '${kept}' WHERE merged_into = '${merged}';
      UPDATE calls SET person_id = '${kept}' WHERE person_id = '${merged}';
      UPDATE second_numbers SET person_id = '${kept}' WHERE person_id = '${merged}';
      INSERT INTO second_numbers (mobile_e164, person_id, added_at)
        SELECT mobile_e164, '${kept}', '${at(day)}' FROM people WHERE id = '${merged}' AND mobile_e164 LIKE '+%';
      UPDATE people SET mobile_e164 = 'merged:' || id, erased_at = '${at(day)}' WHERE id = '${merged}';
      UPDATE people SET mobile_e164 = COALESCE((SELECT mobile_e164 FROM second_numbers WHERE person_id = '${kept}'
        ORDER BY added_at DESC, mobile_e164 LIMIT 1), mobile_e164) WHERE id = '${kept}' AND NOT mobile_e164 LIKE '+%';
      DELETE FROM second_numbers WHERE mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = '${kept}');
      DELETE FROM person_attribution WHERE person_id = '${merged}'`);
  };
  const changes = (id: string, day: number) => {
    db.exec(`UPDATE people SET mobile_e164 = '+919820000${String(day)}01' WHERE id = '${id}';
      INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, decided_at)
      VALUES ('n-${id}', '${id}', '${at(day)}', '+919820000${String(day)}01', 'confirmed', '${at(day)}')`);
  };
  /** Whose own number is noted, and whose second one. */
  const noted = () => ({
    own: db.prepare("SELECT person_id FROM person_attribution WHERE number_wrong_at IS NOT NULL ORDER BY 1").all(),
    second: db.prepare("SELECT person_id FROM second_numbers WHERE number_wrong_at IS NOT NULL ORDER BY 1").all(),
  });
  const wrong = (id: string, day: number) => logs(id, day, "client.lost", { lost_reason: "wrong_number" });
  return { db, logs, people, givesUp, merges, changes, noted, wrong };
}

it("gives a note made before it to the number of a merge made before it, and to nobody whose number is right", () => {
  const { db, logs, people, givesUp, merges, changes, noted, wrong } = before();
  const pairs = ["has-own", "had-none", "changed-since", "taken-off", "given-away", "was-given-up"];
  for (const kept of pairs) people(kept, `${kept}-other`);
  for (const kept of pairs) wrong(`${kept}-other`, 2);
  for (const kept of ["had-none", "changed-since", "given-away"]) givesUp(kept, 3);
  givesUp("was-given-up-other", 3);
  for (const kept of pairs) merges(kept, `${kept}-other`, 4);
  changes("changed-since", 5);
  logs("taken-off", 5, "client.number_remove", null);
  db.exec("DELETE FROM second_numbers WHERE person_id = 'taken-off'");
  givesUp("given-away", 5);
  // One merged into a record that had given its number up, and that one into a record with a number of its own.
  people("last", "between", "first");
  wrong("first", 2);
  givesUp("between", 3);
  merges("between", "first", 4);
  merges("last", "between", 5);

  apply(db, THIS);
  expect(noted()).toEqual({ own: [{ person_id: "had-none" }], second: [{ person_id: "has-own" }] });
});

it("carries a note with its number in the statements of the Worker before it", () => {
  const { db, people, givesUp, merges, changes, noted } = before();
  apply(db, THIS);
  people("has-own", "a", "had-none", "b", "had-none-of-a-call", "c", "right", "d", "proves", "e");
  const notes = (id: string) => {
    db.exec(
      `UPDATE person_attribution SET lost_reason = 'wrong_number', updated_at = '${at(2)}' WHERE person_id = '${id}'`,
    );
  };
  for (const id of ["a", "b", "e"]) notes(id);
  db.exec(`DELETE FROM person_attribution WHERE person_id IN ('c', 'had-none-of-a-call');
    INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, placed_at, ended_at,
      result, created_at) VALUES ('call', 'c', 'waitlist', 'first', 1, 'ended', 1, 2, '${at(2)}', '${at(2)}', '${at(2)}',
      'wrong_number', '${at(2)}')`);
  for (const id of ["had-none", "had-none-of-a-call", "right"]) givesUp(id, 3);
  for (const [kept, merged] of [
    ["has-own", "a"],
    ["had-none", "b"],
    ["had-none-of-a-call", "c"],
    ["right", "d"],
    ["proves", "e"],
  ] as const)
    merges(kept, merged, 4);
  expect(noted()).toEqual({
    own: [{ person_id: "had-none" }, { person_id: "had-none-of-a-call" }],
    second: [{ person_id: "has-own" }, { person_id: "proves" }],
  });
  // A code entered on the second number, and then on another.
  db.exec(`UPDATE people SET mobile_e164 = (SELECT mobile_e164 FROM second_numbers WHERE person_id = 'proves') WHERE id = 'proves';
    DELETE FROM second_numbers WHERE person_id = 'proves'`);
  changes("had-none", 5);
  expect(noted()).toEqual({ own: [{ person_id: "had-none-of-a-call" }], second: [{ person_id: "has-own" }] });
});
