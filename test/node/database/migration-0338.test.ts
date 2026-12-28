// Migration 0338: every call we placed is there after the table is made again, column for column, with what the database
// keeps by itself; and a call to us can be kept beside them, with no flow, only once it is over.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_calls_to_us.sql");
const AT = "2026-12-20T06:30:00.000Z";

type Row = Readonly<Record<string, string | number | null>>;
const put = (db: DatabaseSync, table: string, row: Row) =>
  db
    .prepare(
      `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row)
        .map(() => "?")
        .join(", ")})`,
    )
    .run(...Object.values(row));

const PLACED = {
  ...{ id: "c1", person_id: "p1", flow_id: "f1", flow_step: "call", flow_version: 2, state: "ended", tries: 2 },
  ...{ tries_most: 3, due_at: AT, placed_at: AT, provider: "bolna", provider_call_id: "theirs-1", result: "done" },
  ...{ seconds: 61, transcript: "[]", note: "A note", answers: "{}", created_at: AT, ended_at: AT, missed: 1 },
  ...{ missed_on: "2026-12-20", kind_id: "service_due", kind_version: 1, scored: "{}", score: 80, cost_cents: 4.5 },
  ...{ judged: "{}", score_now: 70, broken_now: 1, reviewed_by: "neha@maneman.test", reviewed_at: AT, reviews: 2 },
  first_placed_at: "2026-12-14T06:30:00.000Z",
};
const WAITING = {
  ...{ id: "c2", person_id: "p1", flow_id: "f1", flow_step: "again", flow_version: 2, state: "due" },
  ...{ tries_most: 1, due_at: AT, created_at: AT },
};
const TO_US = {
  ...{ id: "c3", person_id: "p1", made_to_us: 1, state: "ended", tries: 1, tries_most: 1, due_at: AT, placed_at: AT },
  ...{ provider: "bolna", provider_call_id: "theirs-3", result: "hung_up", created_at: AT, ended_at: AT },
};

function withCalls(): DatabaseSync {
  const db = databaseBefore(THIS);
  db.exec("PRAGMA foreign_keys = OFF");
  put(db, "people", { id: "p1", created_at: AT, mobile_e164: "+919810000071", name: "A" });
  put(db, "people", { id: "p2", created_at: AT, mobile_e164: "+919810000072", name: "B" });
  put(db, "calls", PLACED);
  put(db, "calls", WAITING);
  return db;
}
const all = (db: DatabaseSync) => db.prepare("SELECT * FROM calls ORDER BY id").all() as Row[];
const guards = (db: DatabaseSync): unknown[] =>
  db
    .prepare(
      `SELECT sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND sql IS NOT NULL
         AND (tbl_name = 'calls' OR name LIKE 'calls_%')`,
    )
    .all()
    .map(({ sql }) => String(sql).replace(/\s+/g, " "));

describe("the calls made again", () => {
  it("keeps every call and every column as they were, none of them made to us", () => {
    const db = withCalls();
    const before = all(db);
    apply(db, THIS);
    const added = { made_to_us: 0, passed: null, told_problem: 0, settled_at: null, call_back_at: null };
    expect(before).toHaveLength(2);
    expect(all(db)).toEqual(before.map((row) => ({ ...row, ...added })));
  });

  it("keeps every index and trigger there was, word for word, but one that takes in a call back asked for too", () => {
    const db = withCalls();
    const isAsked = (sql: unknown) => String(sql).startsWith("CREATE INDEX calls_asked_for_person ");
    const before = guards(db);
    apply(db, THIS);
    expect(before.length).toBeGreaterThan(8);
    expect(guards(db)).toEqual(expect.arrayContaining(before.filter((sql) => !isAsked(sql))));
    expect(guards(db).find(isAsked)).toMatch(/result = 'asked_for_person' OR call_back_at IS NOT NULL/);
  });

  it("keeps a call's reviews, which move with it and go with it", () => {
    const db = withCalls();
    const review = { call_id: "c1", person_id: "p1", nth: 1, what: "agreed", by: "neha@maneman.test", at: AT };
    put(db, "call_reviews", { id: "r1", ...review });
    apply(db, THIS);
    const whose = () => db.prepare("SELECT person_id FROM call_reviews").all();
    expect(whose()).toEqual([{ person_id: "p1" }]);
    db.exec("UPDATE calls SET person_id = 'p2' WHERE id = 'c1'");
    expect(whose()).toEqual([{ person_id: "p2" }]);
    db.exec("DELETE FROM calls WHERE id = 'c1'");
    expect(whose()).toEqual([]);
  });

  it("marks the calls of a number that changes, and of a record merged into another", () => {
    const db = withCalls();
    apply(db, THIS);
    db.exec("UPDATE people SET mobile_e164 = '+919810000073' WHERE id = 'p1'");
    expect(all(db).map((row) => row.number_left_at)).toEqual([expect.any(String), expect.any(String)]);
    db.exec("UPDATE calls SET number_left_at = NULL");
    db.exec("UPDATE calls SET person_id = 'p2' WHERE id = 'c1'");
    expect(all(db).map((row) => row.number_left_at)).toEqual([expect.any(String), null]);
  });

  it("takes a call of a flow as the release before writes one", () => {
    const db = withCalls();
    apply(db, THIS);
    put(db, "calls", { ...WAITING, id: "c9", flow_step: "third" });
    expect(all(db)).toHaveLength(3);
  });
});

describe("a call made to us", () => {
  const kept = (change: Row) => () => {
    const db = withCalls();
    apply(db, THIS);
    put(db, "calls", { ...TO_US, ...change });
    return all(db).length;
  };
  it("is kept with no flow, once it is over", () => {
    expect(kept({})()).toBe(3);
  });
  it.each<[string, Row]>([
    ["is not over", { state: "placed", result: null }],
    ["has a flow", { flow_id: "f1", flow_step: "call", flow_version: 1 }],
    ["is the same one again", { provider_call_id: "theirs-1" }],
  ])("is refused where it %s", (_, change) => {
    expect(kept(change)).toThrow();
  });
  it.each<[string, Row]>([
    ["has no flow", { made_to_us: 0, result: "done" }],
    [
      "was settled as one to us is",
      { ...PLACED, id: "c8", provider_call_id: "theirs-8", made_to_us: 0, settled_at: AT },
    ],
    ["was passed to Care", { ...PLACED, id: "c8", provider_call_id: "theirs-8", made_to_us: 0, passed: "taken" }],
  ])("one we placed is refused where it %s", (_, change) => {
    expect(kept(change)).toThrow();
  });

  it("goes on being its caller's once they give up the number, and nobody's else, until it is settled", () => {
    const db = withCalls();
    apply(db, THIS);
    db.exec("PRAGMA foreign_keys = OFF");
    put(db, "second_numbers", { mobile_e164: "+919810000074", person_id: "p2", added_at: AT });
    const heard = { provider: "bolna", heard_at: AT };
    put(db, "calls_to_us", { ...heard, id: "h1", provider_call_id: "x1", mobile_e164: "+919810000071" });
    put(db, "calls_to_us", { ...heard, id: "h2", provider_call_id: "x2", mobile_e164: "+919810000074" });
    put(db, "calls_to_us", { ...heard, id: "h3", provider_call_id: "x3", mobile_e164: "+919810000079" });
    const whose = () =>
      db
        .prepare("SELECT let_go_by AS who FROM calls_to_us ORDER BY id")
        .all()
        .map(({ who }) => who);
    db.exec("UPDATE people SET name = 'C' WHERE id = 'p1'");
    expect(whose()).toEqual([null, null, null]);
    db.exec("UPDATE people SET mobile_e164 = '+919810000073' WHERE id = 'p1'");
    db.exec("DELETE FROM second_numbers");
    expect(whose()).toEqual(["p1", "p2", null]);
    // Whoever has the number after them, and gives it up too, did not make the call.
    db.exec("UPDATE people SET mobile_e164 = '+919810000071' WHERE id = 'p2'");
    db.exec("UPDATE people SET mobile_e164 = '+919810000075' WHERE id = 'p2'");
    expect(whose()).toEqual(["p1", "p2", null]);
  });

  it("leaves no number in the list of those heard of, once it is settled", () => {
    const db = withCalls();
    apply(db, THIS);
    const heard = { id: "h1", provider: "bolna", provider_call_id: "x", mobile_e164: "+919810000071", heard_at: AT };
    put(db, "calls_to_us", heard);
    expect(() => {
      db.exec(`UPDATE calls_to_us SET settled_at = '${AT}'`);
    }).toThrow(/CHECK/);
    db.exec(`UPDATE calls_to_us SET settled_at = '${AT}', mobile_e164 = NULL`);
    expect(() => put(db, "calls_to_us", { ...heard, id: "h2" })).toThrow(/UNIQUE/);
  });
});
