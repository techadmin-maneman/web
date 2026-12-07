// Migration 0266: a technician with stock already moved into their kit has been issued it
// (docs/decisions/0378-tools-and-kits.md), so no task asks for theirs. Every name is made up.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { hasKit } from "../../../src/domain/inventory/kit-issued.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_tools_and_kits.sql");

function technician(db: DatabaseSync, id: string) {
  db.prepare(
    `INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at)
     VALUES (?1, ?1, ?1, 'T', 1, '2026-10-01T00:00:00Z')`,
  ).run(id);
}

function item(db: DatabaseSync, code: string) {
  db.prepare(
    `INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at)
     VALUES (?1, ?1, 'ml', 100, '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z')`,
  ).run(code);
}

let moves = 0;

/** So much of an item into a technician's kit, or out of it, on a day. */
function moved(db: DatabaseSync, kit: string, code: string, quantity: number, at = "2026-11-01T05:00:00.000Z") {
  moves += 1;
  db.prepare(
    `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, transfer_id,
       actor_kind, actor, created_at)
     VALUES (?, ?, 'kit', ?, ?, 'transferred', 'a transfer', 'staff', 'ops@localhost', ?)`,
  ).run(`m${String(moves)}`, code, kit, quantity, at);
}

describe("migration 0266", () => {
  it("issues the kit of each technician with stock moved into theirs, at the first of it, and no other's", () => {
    const db = databaseBefore(THIS);
    for (const id of ["stocked", "new", "hair only", "emptied"]) technician(db, id);
    for (const code of ["glue", "system"]) item(db, code);
    db.prepare(
      `INSERT INTO hair_systems (code, product, base_width_in, base_length_in, colour, grey_percent, density_percent)
       VALUES ('system', 'signature', 8, 10, '1B', 0, 120)`,
    ).run();
    moved(db, "stocked", "glue", 40, "2026-11-09T05:00:00.000Z");
    moved(db, "stocked", "glue", 40, "2026-11-03T05:00:00.000Z");
    moved(db, "hair only", "system", 1);
    moved(db, "emptied", "glue", 40);
    moved(db, "emptied", "glue", -40);
    apply(db, THIS);

    expect(db.prepare("SELECT technician_id, kind, sent_at FROM kit_deliveries ORDER BY technician_id").all()).toEqual([
      { technician_id: "emptied", kind: "kit", sent_at: "2026-11-01T05:00:00.000Z" },
      { technician_id: "stocked", kind: "kit", sent_at: "2026-11-03T05:00:00.000Z" },
    ]);
    expect(db.prepare(`SELECT id FROM technicians t WHERE NOT ${hasKit("t.id")} ORDER BY id`).all()).toEqual([
      { id: "hair only" },
      { id: "new" },
    ]);
    db.close();
  });
});
