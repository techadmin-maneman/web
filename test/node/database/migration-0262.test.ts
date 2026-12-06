// Migration 0262: a STOP reply received before ADR 0367 from a client who had said nothing on our WhatsApp messages
// becomes their no, as one received since is (src/domain/messages/stop-messages.ts), so they are on no call list. The
// replies it reads as stops are exactly those isStopReply reads as stops.

import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { isStopReply } from "../../../src/policy/consents.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_stop_replies_are_noes.sql");
const EARLY = "2026-11-02T05:00:00.000Z";
const LATER = "2026-11-20T05:00:00.000Z";

let people = 0;

/** A client, their Care thread, and the messages in it: each [direction, text, sent at]. */
function clientWriting(db: DatabaseSync, messages: readonly (readonly [string, string | null, string])[]): string {
  people += 1;
  const id = `p${String(people)}`;
  const mobile = `+9198100${String(10000 + people)}`;
  db.prepare(
    "INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES (?, '2026-10-01T00:00:00Z', ?, 'A', 1)",
  ).run(id, mobile);
  db.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, opened_at, last_message_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(`c-${id}`, id, mobile, EARLY, LATER, EARLY, LATER);
  messages.forEach(([direction, text, at], index) => {
    db.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(`m-${id}-${String(index)}`, `c-${id}`, direction, direction === "in" ? "client" : "system", text, at, at);
  });
  return id;
}

function consent(db: DatabaseSync, personId: string, purpose: string, granted: 0 | 1) {
  db.prepare(
    `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
     VALUES (?, ?, ?, 'v1', ?, '2026-10-01T00:00:00Z', 'site_booking')`,
  ).run(`${personId}-${purpose}`, personId, purpose, granted);
}

const noes = (db: DatabaseSync, personId: string) =>
  db
    .prepare(
      `SELECT purpose, granted, notice_version, created_at, source FROM consents
       WHERE person_id = ? AND source = 'whatsapp_stop' ORDER BY purpose`,
    )
    .all(personId);

describe("migration 0262", () => {
  it("reads a reply as a stop exactly where isStopReply does", () => {
    const db = databaseBefore(THIS);
    const replies = [
      "STOP",
      "stop",
      "Stop.",
      "STOP!",
      "  stop  ",
      "Stop all",
      "STOP ALL!!",
      "stop-all",
      "UNSUBSCRIBE",
      "unsubscribe 🙏",
      "STOP2",
      "Stop करो",
      "stopall",
      "please stop",
      "STOP STOP",
      "stop sending me this",
      "all stop",
      "Unsubscribe me",
      "ok",
      "",
      "s t o p",
    ];
    const writers = replies.map((text) => clientWriting(db, [["in", text, EARLY]]));
    apply(db, THIS);

    const stopped = writers.filter((id) => noes(db, id).length > 0).map((id) => replies[writers.indexOf(id)]);
    expect(stopped).toEqual(replies.filter((text) => isStopReply(text)));
    db.close();
  });

  it("records a no, dated at the first stop, to each WhatsApp purpose the client had said nothing on", () => {
    const db = databaseBefore(THIS);
    const none = clientWriting(db, [
      ["in", "Hi, when can you come?", EARLY],
      ["in", "STOP", "2026-11-05T05:00:00.000Z"],
      ["in", "stop", LATER],
    ]);
    const visitsOnly = clientWriting(db, [["in", "Stop", EARLY]]);
    consent(db, visitsOnly, "whatsapp_visits", 1);
    const said = clientWriting(db, [["in", "Stop", EARLY]]);
    consent(db, said, "whatsapp_visits", 0);
    consent(db, said, "whatsapp_launches", 1);
    apply(db, THIS);

    const no = (purpose: string, at: string) => ({
      purpose,
      granted: 0,
      notice_version: "withdrawal",
      created_at: at,
      source: "whatsapp_stop",
    });
    expect(noes(db, none)).toEqual([
      no("whatsapp_launches", "2026-11-05T05:00:00.000Z"),
      no("whatsapp_visits", "2026-11-05T05:00:00.000Z"),
    ]);
    expect(noes(db, visitsOnly)).toEqual([no("whatsapp_launches", EARLY)]);
    expect(noes(db, said)).toEqual([]);
    db.close();
  });

  it("reads only what the client wrote, of a client not erased", () => {
    const db = databaseBefore(THIS);
    const ours = clientWriting(db, [
      ["out", "Reply STOP to stop these messages", EARLY],
      ["note", "STOP", EARLY],
    ]);
    const erased = clientWriting(db, [["in", "STOP", EARLY]]);
    db.prepare("UPDATE people SET erased_at = ? WHERE id = ?").run(LATER, erased);
    const blanked = clientWriting(db, [["in", null, EARLY]]);
    apply(db, THIS);

    expect([...noes(db, ours), ...noes(db, erased), ...noes(db, blanked)]).toEqual([]);
    db.close();
  });

  it("logs each no as the client's own switch, as a STOP received now is", () => {
    const db = databaseBefore(THIS);
    const client = clientWriting(db, [["in", "STOP", EARLY]]);
    apply(db, THIS);

    expect(
      db
        .prepare(
          `SELECT surface, actor_kind, actor, action, subject_kind, request_id, detail FROM audit_log
           WHERE action = 'consent.switch' ORDER BY detail`,
        )
        .all(),
    ).toEqual(
      ["whatsapp_launches", "whatsapp_visits"].map((purpose) => ({
        surface: "public",
        actor_kind: "client",
        actor: client,
        action: "consent.switch",
        subject_kind: null,
        request_id: null,
        detail: JSON.stringify({ purpose, granted: false, source: "whatsapp_stop" }),
      })),
    );
    db.close();
  });
});
