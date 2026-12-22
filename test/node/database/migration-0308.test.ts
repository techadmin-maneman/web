// Migration 0308: the number proofs app sessions show, kept on the lead before the sweeper deletes the sessions
// (docs/decisions/0419-a-number-not-checked.md). Every name and number is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_number_proofs_from_sessions.sql");
const on = (day: number) => `2026-12-${String(day).padStart(2, "0")}T06:30:00.000Z`;

const aDatabase = () => {
  const db = databaseBefore(THIS);
  let nth = 0;
  const person = (id: string, over: { erased?: boolean; number?: string } = {}) => {
    nth += 1;
    const number = over.number ?? `+9198100000${String(nth).padStart(2, "0")}`;
    db.prepare("INSERT INTO people (id, created_at, mobile_e164, name, erased_at) VALUES (?, ?, ?, 'A Client', ?)").run(
      ...[id, on(1), number, over.erased === true ? on(9) : null],
    );
    db.prepare("INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES (?, ?, ?, 'form', 'r')").run(
      ...[`l-${id}`, id, on(1)],
    );
  };
  const session = (subject: string, day: number, kind = "client") =>
    db
      .prepare(
        `INSERT INTO sessions (id, subject_kind, subject_id, created_at, last_seen_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, ?4, ?4)`,
      )
      .run(`s-${subject}-${String(day)}-${kind}`, kind, subject, on(day));
  const numberChanged = (id: string, day: number) =>
    db
      .prepare(
        `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, decided_at)
         VALUES (?1, ?2, ?3, '+919810009999', 'confirmed', ?3)`,
      )
      .run(`n-${id}`, id, on(day));
  const proved = () =>
    Object.fromEntries(
      db
        .prepare("SELECT id, number_proved_at FROM leads ORDER BY id")
        .all()
        .map((row) => [String(row.id), row.number_proved_at]),
    );
  return { db, person, session, numberChanged, proved };
};

it("keeps on the last lead the earliest session since the number last changed, and nothing else", () => {
  const { db, person, session, numberChanged, proved } = aDatabase();
  person("signed");
  session("signed", 6);
  session("signed", 3);
  db.prepare(
    "INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES ('l-signed-2', 'signed', ?, 'form', 'r')",
  ).run(on(2));
  person("kept");
  session("kept", 4);
  db.prepare("UPDATE leads SET number_proved_at = ? WHERE id = 'l-kept'").run(on(2));
  person("tech");
  session("tech", 4, "technician");
  person("changed");
  session("changed", 3);
  numberChanged("changed", 5);
  person("again");
  session("again", 3);
  numberChanged("again", 5);
  session("again", 7);
  person("erased", { erased: true });
  session("erased", 3);
  person("given", { number: "released:given" });
  session("given", 3);
  person("never");

  apply(db, THIS);
  expect(proved()).toEqual({
    "l-again": on(7),
    "l-changed": null,
    "l-erased": null,
    "l-given": null,
    "l-kept": on(2),
    "l-never": null,
    "l-signed": null,
    "l-signed-2": on(3),
    "l-tech": null,
  });
  db.close();
});
