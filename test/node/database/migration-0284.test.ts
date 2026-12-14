// Migration 0284: Leads, for Growth (docs/decisions/0413-leads-for-growth.md), applied to a database that already holds
// leads, some marked lost. Every name and number is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_leads_for_growth.sql");
const on = (day: number) => `2026-12-${String(day).padStart(2, "0")}T06:30:00.000Z`;

const aDatabase = () => {
  const db = databaseBefore(THIS);
  let nth = 0;
  const lead = (id: string, day = 1) => {
    nth += 1;
    db.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?, ?, ?, 'A Lead')").run(
      ...[id, on(day), `+9198100000${String(nth).padStart(2, "0")}`],
    );
    db.prepare("INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES (?, ?, ?, 'form', 'r')").run(
      ...[`l-${id}`, id, on(day)],
    );
  };
  const lost = (id: string) =>
    db
      .prepare("INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?, 'price', ?, ?)")
      .run(id, on(5), on(5));
  const visit = (person: string, over: { type?: string; tier?: string | null; status?: string; day?: number } = {}) => {
    const { type = "consultation", tier = null, status = "scheduled", day = 8 } = over;
    db.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, tier, status, fsm_status, fsm_modified_at, window_start,
         window_end, first_seen_at, synced_at) VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?5, ?6, ?6, ?6, ?6, ?6)`,
    ).run(`v-${person}`, person, type, tier, status, on(day));
  };
  const wrote = (person: string, day: number) =>
    db
      .prepare(
        "INSERT INTO conversations (id, person_id, mobile_e164, opened_at, last_message_at, last_inbound_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4, ?4, ?4, ?4)",
      )
      .run(`c-${person}`, person, `+9177000000${String(nth).padStart(2, "0")}`, on(day));
  return { db, lead, lost, visit, wrote };
};

it("opens the leads lost who have come back since, and no other", () => {
  const { db, lead, lost, visit, wrote } = aDatabase();
  for (const id of ["still", "left", "booked", "cancelled", "before", "wrote", "stopped"]) {
    lead(id);
    lost(id);
    if (id === "booked") visit(id);
    if (id === "cancelled") visit(id, { status: "cancelled" });
    if (id === "before") visit(id, { status: "completed", day: 3 });
    if (id === "wrote") wrote(id, 8);
    if (id === "stopped") wrote(id, 8);
    if (id === "before") wrote(id, 4);
  }
  db.prepare(
    "INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES ('l2', 'left', ?, 'form', 'r')",
  ).run(on(8));
  db.prepare(
    `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
     VALUES ('s', 'stopped', 'whatsapp_visits', 'withdrawal', 0, ?, 'whatsapp_stop')`,
  ).run(on(8));
  apply(db, THIS);
  expect(
    db.prepare("SELECT person_id FROM person_attribution WHERE lost_reason IS NOT NULL ORDER BY person_id").all(),
  ).toEqual(["before", "cancelled", "still", "stopped"].map((id) => ({ person_id: id })));
});

it("gives an owner to wait for to each lead never fitted, a service of their own patch fitting nobody", () => {
  const { db, lead, visit } = aDatabase();
  for (const id of ["new", "own", "fitted", "served"]) lead(id);
  visit("own", { type: "service", tier: "own_patch", status: "completed" });
  visit("fitted", { type: "first_fit", status: "completed" });
  visit("served", { type: "service", status: "completed" });
  apply(db, THIS);
  expect(db.prepare("SELECT person_id, email, since FROM lead_owners ORDER BY person_id").all()).toEqual([
    { person_id: "new", email: null, since: on(1) },
    { person_id: "own", email: null, since: on(1) },
  ]);
});
