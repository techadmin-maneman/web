// The runbook's searches and mends of the flows' runs (docs/runbook/tryon-and-whatsapp.md), run as they are written there.

import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { databaseThrough } from "../database/migrations.ts";

const RUNBOOK = readFileSync("docs/runbook/tryon-and-whatsapp.md", "utf8").replaceAll("\r\n", "\n");
/** The one statement of the runbook that starts so. */
function statement(start: string): string {
  const [found, ...others] = RUNBOOK.split(/;|```sql/)
    .map((each) => each.trim())
    .filter((each) => each.startsWith(start));
  if (found === undefined || others.length > 0) throw new Error(`the runbook has not one statement of "${start}"`);
  return found;
}

let db: ReturnType<typeof databaseThrough>;
const runOf = (id: string, flow: string, person: string, subject: string, version = 2) =>
  db
    .prepare(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
         started_at, step) VALUES (?1, ?2, ?5, ?3, 'person', ?4, 'credits_ending', ?1, '2026-01-01', '2026-01-01', 'week')`,
    )
    .run(id, flow, person, subject, version);

beforeEach(() => {
  db = databaseThrough();
  for (const [id, mobile] of [
    ["placed", "+919876500001"],
    ["not_placed", "+919876500002"],
  ] as const) {
    db.prepare("INSERT INTO people (id, name, mobile_e164, created_at) VALUES (?1, 'Arjun', ?2, '2026-01-01')").run(
      id,
      mobile,
    );
  }
});

describe("the runbook's searches", () => {
  it("leave out whoever has a run about their free visits, by any of the grants that end that day", () => {
    const grant = db.prepare(
      `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, expires_at, created_at)
       VALUES (?1, ?2, 'grant', 1, 'ops', ?1, '2999-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    );
    for (const [id, person] of [
      ["one", "placed"],
      ["two", "placed"],
      ["three", "not_placed"],
    ] as const)
      grant.run(id, person);
    runOf("r", "credits", "placed", "two");
    expect(db.prepare(statement("SELECT DISTINCT g.person_id")).all()).toMatchObject([{ person_id: "not_placed" }]);
  });

  it("leave out whoever has a run about the welcome to a patch of their own", () => {
    for (const person of ["placed", "not_placed"]) {
      db.prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
         VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?1, 'own_patch_welcome', 'person', ?1, 'sent', '2026-01-01')`,
      ).run(person);
    }
    runOf("r", "own", "placed", "placed");
    expect(db.prepare(statement("SELECT DISTINCT w.person_id")).all()).toMatchObject([{ person_id: "not_placed" }]);
  });
});

describe("the runbook's rolling back", () => {
  it("gives open runs the version the release before reads, and leaves one it reads already", () => {
    runOf("new", "after", "placed", "a");
    runOf("old", "after", "placed", "b", 1);
    db.prepare(statement("UPDATE flow_runs SET step = NULL")).run();
    expect(db.prepare("SELECT id, version, step FROM flow_runs ORDER BY id").all()).toMatchObject([
      { id: "new", version: 1, step: null },
      { id: "old", version: 1, step: "week" },
    ]);
  });

  it("moves the runs of a record merged meanwhile to the one kept", () => {
    runOf("r", "after", "placed", "a");
    db.prepare("UPDATE people SET merged_into = 'not_placed' WHERE id = 'placed'").run();
    db.prepare(statement("UPDATE flow_runs SET person_id")).run();
    expect(db.prepare("SELECT person_id FROM flow_runs").all()).toMatchObject([{ person_id: "not_placed" }]);
  });
});
