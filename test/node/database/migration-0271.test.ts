// Migration 0271: every message in the chat (docs/decisions/0388-every-message-in-the-chat.md), applied to a database
// that already holds clients we have written to: each with no chat gets one, closed and dated by our last message, and
// nobody else does. Every name and number is made up.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_every_message_in_the_chat.sql");

const FIRST = "2026-11-01T06:30:00.000Z";
const LAST = "2026-11-20T06:30:00.000Z";

/**
 * Written to and silent (p1); written to, with a chat (p2); never written to (p3); erased (p4); their message queued and
 * not gone (p5); and one whose number another chat holds (p6).
 */
function withClients(): DatabaseSync {
  const db = databaseBefore(THIS);
  const person = db.prepare("INSERT INTO people (id, created_at, mobile_e164, name, erased_at) VALUES (?, ?, ?, ?, ?)");
  for (const [id, mobile, erased] of [
    ["p1", "+919810000001", null],
    ["p2", "+919810000002", null],
    ["p3", "+919810000003", null],
    ["p4", "erased:p4", LAST],
    ["p5", "+919810000005", null],
    ["p6", "+919810000006", null],
  ] as const) {
    person.run(id, FIRST, mobile, "A Client", erased);
  }
  const message = db.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at, sent_at)
     VALUES (?, ?, ?, 'visit_reminder', ?, ?, ?, ?)`,
  );
  for (const [id, personId, state, sent] of [
    ["m1", "p1", "sent", FIRST],
    ["m2", "p1", "sent", LAST],
    ["m3", "p2", "sent", LAST],
    ["m4", "p4", "sent", FIRST],
    ["m5", "p5", "queued", null],
    ["m6", "p6", "sent", FIRST],
  ] as const) {
    message.run(id, FIRST, personId, `a-${id}`, state, FIRST, sent);
  }
  const chat = db.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
       created_at, updated_at)
     VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
  );
  chat.run("cv2", "p2", "+919810000002", FIRST, FIRST, FIRST, FIRST, FIRST);
  chat.run("cv6", null, "+919810000006", FIRST, FIRST, FIRST, FIRST, FIRST);
  return db;
}

describe("migration 0271", () => {
  it("gives each client written to with no chat one, closed and dated by our last message", () => {
    const db = withClients();
    const before = db.prepare("SELECT * FROM conversations ORDER BY id").all();
    apply(db, THIS);
    expect(
      db
        .prepare(
          `SELECT person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at, archived_through
           FROM conversations WHERE id NOT IN ('cv2', 'cv6')`,
        )
        .all(),
    ).toEqual([
      {
        person_id: "p1",
        mobile_e164: "+919810000001",
        state: "closed",
        opened_at: LAST,
        last_message_at: LAST,
        last_inbound_at: null,
        archived_through: LAST,
      },
    ]);
    expect(db.prepare("SELECT * FROM conversations WHERE id IN ('cv2', 'cv6') ORDER BY id").all()).toEqual(
      before.map((row) => ({ ...row, rang_at: null, rang_for: null, everyone_rang_at: null })),
    );
    db.close();
  });

  it("closes a chat an erasure left open, and no other", () => {
    const db = withClients();
    db.prepare("UPDATE conversations SET person_id = 'p4', mobile_e164 = 'erased:cv2' WHERE id = 'cv2'").run();
    apply(db, THIS);
    expect(db.prepare("SELECT id, state, closed_at FROM conversations WHERE id IN ('cv2', 'cv6')").all()).toEqual([
      { id: "cv2", state: "closed", closed_at: LAST },
      { id: "cv6", state: "open", closed_at: null },
    ]);
    db.close();
  });

  it("gives it an ID as the console's routes take one", () => {
    const db = withClients();
    apply(db, THIS);
    const { id } = db.prepare("SELECT id FROM conversations WHERE person_id = 'p1'").get() as { id: string };
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    db.close();
  });

  it("leaves every message as it was, with no words kept", () => {
    const db = withClients();
    const before = db.prepare("SELECT * FROM outbound_messages ORDER BY id").all();
    apply(db, THIS);
    expect(db.prepare("SELECT * FROM outbound_messages ORDER BY id").all()).toEqual(
      before.map((row) => ({ ...row, text: null, buttons: null })),
    );
    db.close();
  });
});
