// Migration 0321: who asked us to stop before stops of calls were kept is not called either. A STOP on WhatsApp and a
// word to staff ended their messages, and end their calls too; a stop link in a message ends that kind of message alone.

import type { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_calls.sql");

const client = (db: DatabaseSync, id: string, erasedAt: string | null = null) =>
  db
    .prepare("INSERT INTO people (id, created_at, mobile_e164, name, erased_at) VALUES (?, '2026-10-01', ?, 'A', ?)")
    .run(id, `+9198100000${String(id.length + 70)}`, erasedAt);

const says = (db: DatabaseSync, person: string, purpose: string, granted: 0 | 1, source: string, at: string) =>
  db
    .prepare(
      `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
       VALUES (?, ?, ?, 'v1', ?, ?, ?)`,
    )
    .run(`${person}-${purpose}-${at}`, person, purpose, granted, at, source);

it("stops the calls of whoever had asked us to stop, from when they last did", () => {
  const db = databaseBefore(THIS);
  client(db, "a");
  says(db, "a", "contact", 1, "site_booking", "2026-10-01");
  says(db, "a", "whatsapp_visits", 0, "whatsapp_stop", "2026-11-02");
  says(db, "a", "whatsapp_launches", 0, "told_staff", "2026-11-20");
  client(db, "bb");
  says(db, "bb", "whatsapp_visits", 0, "message_link", "2026-11-02");
  client(db, "ccc");
  says(db, "ccc", "whatsapp_visits", 1, "whatsapp_stop", "2026-11-02");
  client(db, "dddd", "2026-11-30");
  says(db, "dddd", "whatsapp_visits", 0, "whatsapp_stop", "2026-11-02");

  apply(db, THIS);

  expect(db.prepare("SELECT person_id, source, at FROM call_stops").all()).toEqual([
    { person_id: "a", source: "told_staff", at: "2026-11-20" },
  ]);
});
