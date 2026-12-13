// Patch sizes put right: a hair patch's size reads length by width, so stock codes typed the wrong way round are
// turned and every name is written again; and a grey left blank on a profile we took is none. Every name here is made up.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_patch_sizes_length_first.sql");
const AT = "2026-12-12T00:00:00.000Z";
const LATER = "2026-12-13T00:00:00.000Z";

/** A stock code as the console added it before: its name the width, then the length. */
function aPatch(db: DatabaseSync, code: string, [width, length]: readonly [number, number], colour = "1B") {
  db.prepare(
    "INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at) VALUES (?1, ?2, 'piece', 800000, ?3, ?3)",
  ).run(code, `Essential · ${String(width)} × ${String(length)} in · #${colour} · 0% grey · 120% density`, AT);
  db.prepare("INSERT INTO hair_systems VALUES (?1, 'essential', ?2, ?3, ?4, 0, 120)").run(code, width, length, colour);
}

function inUse(): DatabaseSync {
  const db = databaseBefore(THIS);
  db.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Essential', 90, 1, 'ops', ?1)`,
  ).run(AT);
  db.prepare(
    `INSERT INTO people (id, created_at, mobile_e164, name, erased_at)
     VALUES ('rohit', ?1, '+919810000001', 'Rohit', NULL), ('gone', ?1, 'erased-1', '', ?1)`,
  ).run(AT);
  db.prepare(
    "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at) VALUES ('imran', 'imran', 'Imran', 'IQ', 1, ?1)",
  ).run(AT);
  return db;
}

const patches = (db: DatabaseSync) =>
  db
    .prepare(
      `SELECT h.code, h.base_length_in AS length, h.base_width_in AS width, c.name
       FROM hair_systems h JOIN consumables c ON c.code = h.code ORDER BY h.code`,
    )
    .all();

/** Each version's grey, oldest first. */
const greys = (db: DatabaseSync) =>
  db.prepare("SELECT id, grey_percent AS grey FROM hair_profiles ORDER BY rowid").all();

describe("the migration of patch sizes", () => {
  it("turns round a stock code wider than it is long, and names every one length by width", () => {
    const db = inUse();
    aPatch(db, "typed_length_first", [8, 6]);
    aPatch(db, "typed_as_asked", [8, 10]);
    apply(db, THIS);

    expect(patches(db)).toEqual([
      {
        code: "typed_as_asked",
        length: 10,
        width: 8,
        name: "Essential · 10 × 8 in · #1B · 0% grey · 120% density",
      },
      {
        code: "typed_length_first",
        length: 8,
        width: 6,
        name: "Essential · 8 × 6 in · #1B · 0% grey · 120% density",
      },
    ]);
    db.close();
  });

  it("leaves a custom order's own code as its client was measured", () => {
    const db = inUse();
    aPatch(db, "made_for_rohit", [9, 7]);
    db.prepare(
      `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
       VALUES ('s1', 'A supplier', 'IN', 'INR', 0, 0, ?1, ?1)`,
    ).run(AT);
    db.prepare(
      `INSERT INTO custom_orders (id, number, person_id, product, base_width_in, base_length_in, colour, grey_percent,
         density_percent, supplier_id, supplier_price, amount, state, consumable_code, raised_by, raised_at, updated_at)
       VALUES ('k1', 1, 'rohit', 'essential', 9, 7, '1B', 0, 120, 's1', 1, 1, 'paid', 'made_for_rohit', 'ops', ?1, ?1)`,
    ).run(AT);
    apply(db, THIS);

    expect(patches(db)).toEqual([
      { code: "made_for_rohit", length: 7, width: 9, name: "Essential · 7 × 9 in · #1B · 0% grey · 120% density" },
    ]);
    db.close();
  });

  // A name is unique, as a spec is: the two would have stopped the release halfway.
  it("names a size and its reverse, both in stock, each as it is", () => {
    const db = inUse();
    aPatch(db, "narrow", [6, 8]);
    aPatch(db, "wide", [8, 6]);
    apply(db, THIS);

    expect(patches(db)).toEqual([
      { code: "narrow", length: 8, width: 6, name: "Essential · 8 × 6 in · #1B · 0% grey · 120% density" },
      { code: "wide", length: 6, width: 8, name: "Essential · 6 × 8 in · #1B · 0% grey · 120% density" },
    ]);
    db.close();
  });

  it("names a fitted piece as its hair patch is named now, and leaves one from elsewhere", () => {
    const db = inUse();
    aPatch(db, "typed_as_asked", [8, 10]);
    const piece = db.prepare(
      "INSERT INTO pieces (id, fsm_id, person_id, piece_code, base, synced_at) VALUES (?1, ?1, 'rohit', ?1, ?2, ?3)",
    );
    piece.run("ours", "Essential · 8 × 10 in · #1B · 0% grey · 120% density", AT);
    piece.run("theirs", "Another studio's, 8 × 10", AT);
    piece.run("unnamed", null, AT);
    apply(db, THIS);

    expect(db.prepare("SELECT id, base FROM pieces ORDER BY id").all()).toEqual([
      { id: "ours", base: "Essential · 10 × 8 in · #1B · 0% grey · 120% density" },
      { id: "theirs", base: "Another studio's, 8 × 10" },
      { id: "unnamed", base: null },
    ]);
    db.close();
  });

  it("keeps a blank grey as none from the first profile we took, and no one else's", () => {
    const db = inUse();
    const version = db.prepare(
      `INSERT INTO hair_profiles (id, person_id, technician_id, staff, created_at, base_width_in, grey_percent)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    );
    version.run("client-before", "rohit", null, null, "2026-12-11T00:00:00.000Z", null, null);
    version.run("technician", "rohit", "imran", null, AT, 5, null);
    version.run("client-after", "rohit", null, null, LATER, 5, null);
    version.run("ops-grey", "rohit", null, "ops@example.com", LATER, 5, 20);
    version.run("erased", "gone", "imran", null, AT, null, null);
    apply(db, THIS);

    expect(greys(db)).toEqual([
      { id: "client-before", grey: null },
      { id: "technician", grey: 0 },
      { id: "client-after", grey: 0 },
      { id: "ops-grey", grey: 20 },
      { id: "erased", grey: null },
    ]);
    db.close();
  });

  it("still holds a version to being blanked, never changed", () => {
    const db = inUse();
    const held = "SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'hair_profiles_only_blanked'";
    const before = db.prepare(held).get();
    apply(db, THIS);
    expect(db.prepare(held).get()).toEqual(before);
    db.close();
  });
});
