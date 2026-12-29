// Migration 0345: staff's notes of a wrong number made before it are kept though the lead is lost no more, but for one
// taken back and one whose number changed since (docs/decisions/0479-told-of-their-own-visit.md). Everyone is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_a_number_noted_wrong.sql");
const at = (day: number) => new Date(Date.UTC(2026, 11, day, 6, 30)).toISOString();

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

/** The same chances each time for a seed (mulberry32). */
function chanceOf(seed: number): () => number {
  let state = Math.imul(seed, 2_654_435_761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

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
          VALUES ('${id}', '${at(1)}', '+91981${String(n).padStart(7, "0")}', 'A Lead');
        INSERT INTO person_attribution (person_id, updated_at) VALUES ('${id}', '${at(1)}');`);
    }
  };
  /** Left with no number, they sign in with the second one they had last. */
  const signsIn = (id: string) => {
    db.exec(`UPDATE people SET mobile_e164 = COALESCE((SELECT mobile_e164 FROM second_numbers WHERE person_id = '${id}'
        ORDER BY added_at DESC, mobile_e164 LIMIT 1), mobile_e164) WHERE id = '${id}' AND NOT mobile_e164 LIKE '+%';
      DELETE FROM second_numbers WHERE mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = '${id}')`);
  };
  /** The number of `id` given to a client who proved it. */
  const givesUp = (id: string, day: number) => {
    logs(`change-of-${id}`, day, "number_change.decide", { decision: "confirm", released_from: id });
    db.exec(`UPDATE people SET mobile_e164 = 'released:${id}' WHERE id = '${id}'`);
    signsIn(id);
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
      DELETE FROM person_attribution WHERE person_id = '${merged}'`);
    signsIn(kept);
  };
  const changes = (id: string, day: number) => {
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM number_change_requests").get() as { n: number };
    const to = `+91982${String(n).padStart(7, "0")}`;
    db.exec(`UPDATE people SET mobile_e164 = '${to}' WHERE id = '${id}';
      INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, decided_at)
      VALUES ('n-${String(n)}', '${id}', '${at(day)}', '${to}', 'confirmed', '${at(day)}')`);
  };
  /** Whose own number is noted, and whose second one. */
  const noted = () => ({
    own: db.prepare("SELECT person_id FROM person_attribution WHERE number_wrong_at IS NOT NULL ORDER BY 1").all(),
    second: db.prepare("SELECT person_id FROM second_numbers WHERE number_wrong_at IS NOT NULL ORDER BY 1").all(),
  });
  const wrong = (id: string, day: number) => logs(id, day, "client.lost", { lost_reason: "wrong_number" });
  return { db, logs, people, givesUp, merges, changes, noted, wrong };
}

it("notes every number of whoever a record noted wrong was merged into before it, and of nobody else", () => {
  const { db, people, givesUp, merges, noted, wrong } = before();
  people("own-then-given", "a", "given-then-merged", "b", "good", "c", "gone-before", "d", "last", "between", "first");
  for (const id of ["a", "b", "d", "first"]) wrong(id, 2);
  // Its own number given away after the merge, and before it.
  merges("own-then-given", "a", 3);
  givesUp("own-then-given", 4);
  givesUp("given-then-merged", 3);
  merges("given-then-merged", "b", 4);
  // Nothing was ever noted of the one; the other's number went, before the merge, to a client who proved it.
  merges("good", "c", 4);
  givesUp("d", 3);
  merges("gone-before", "d", 4);
  // Through a record between, which had no number of its own.
  givesUp("between", 3);
  merges("between", "first", 4);
  merges("last", "between", 5);

  apply(db, THIS);
  expect(noted()).toEqual({
    own: [{ person_id: "given-then-merged" }, { person_id: "last" }, { person_id: "own-then-given" }],
    second: [{ person_id: "last" }],
  });
});

it("leaves no number noted wrong without its note, over 200 histories of merges, changes and gifts", () => {
  const { db, logs, people, givesUp, merges, changes } = before();
  /** The history of each number noted wrong as it ends. */
  const told = new Map<string, string>();
  for (let seed = 1; seed <= 200; seed += 1) {
    const chance = chanceOf(seed);
    const standing = [1, 2, 3, 4, 5].map((nth) => `p${String(seed)}-${String(nth)}`);
    people(...standing);
    /** Of whom each number was noted, and what each was last lost for. */
    const notes = new Map<string, Set<string>>();
    const lostFor = new Map<string, string>();
    const did: string[] = [];
    for (let day = 2; day < 12; day += 1) {
      const nth = Math.floor(chance() * standing.length);
      const id = standing[nth] ?? "";
      const { m: mobile } = db.prepare("SELECT mobile_e164 AS m FROM people WHERE id = ?").get(id) as { m: string };
      const what = Math.floor(chance() * 7);
      did.push(`${id} ${String(what)}`);
      if (what < 2 && standing.length > 1) {
        const [other = ""] = standing.splice((nth + 1) % standing.length, 1);
        merges(id, other, day);
      } else if (what === 2 && mobile.startsWith("+")) {
        givesUp(id, day);
        notes.delete(mobile);
      } else if (what === 3) {
        changes(id, day);
        notes.delete(mobile);
      } else if (what === 4 && lostFor.has(id)) {
        logs(id, day, "client.lost_taken_back", null);
        if (lostFor.get(id) === "wrong_number") for (const of of notes.values()) of.delete(id);
        lostFor.delete(id);
      } else if (what > 4) {
        const reason = chance() < 0.2 ? "price" : "wrong_number";
        logs(id, day, "client.lost", { lost_reason: reason });
        lostFor.set(id, reason);
        if (reason === "wrong_number" && mobile.startsWith("+"))
          notes.set(mobile, (notes.get(mobile) ?? new Set<string>()).add(id));
      }
    }
    for (const [mobile, of] of notes) if (of.size > 0) told.set(mobile, did.join(", "));
  }
  apply(db, THIS);
  const without = db
    .prepare(
      `SELECT p.mobile_e164 AS mobile FROM people p LEFT JOIN person_attribution a ON a.person_id = p.id
         WHERE a.number_wrong_at IS NULL
       UNION ALL SELECT mobile_e164 FROM second_numbers WHERE number_wrong_at IS NULL`,
    )
    .all() as { mobile: string }[];
  expect(told.size).toBeGreaterThan(100);
  expect(without.flatMap(({ mobile }) => told.get(mobile) ?? [])).toEqual([]);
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
