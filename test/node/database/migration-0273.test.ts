// Migration 0273: how far a lead got before they booked, and the cohort messages made again so one may go to a cohort
// of leads (docs/decisions/0391-cohorts-before-a-booking.md), applied to a database that already holds a send. Every
// name and number is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_cohorts_before_a_booking.sql");
const AT = "2026-12-01T06:30:00.000Z";

it("keeps each send as it was, and takes one to a cohort of leads, or of PostHog's, and never both or neither", () => {
  const db = databaseBefore(THIS);
  db.exec(`INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p1', '${AT}', '+919810000001', 'A Client');
    INSERT INTO usage_cohorts (posthog_id, name, posthog_count) VALUES (41, 'Booked, never paid', 1);
    INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
      VALUES ('s1', 41, 'p1', 'cohort_app_v1', '${AT}');`);
  apply(db, THIS);

  expect(db.prepare("SELECT * FROM cohort_sends").all()).toEqual([
    { id: "s1", cohort_id: 41, lead_group: null, person_id: "p1", template: "cohort_app_v1", created_at: AT },
  ]);
  const send = (id: string, cohort: number | null, group: string | null) =>
    db
      .prepare(
        `INSERT INTO cohort_sends (id, cohort_id, lead_group, person_id, template, created_at)
         VALUES (?, ?, ?, 'p1', 'cohort_consultation_v1', ?)`,
      )
      .run(id, cohort, group, AT);
  send("s2", null, "times");
  expect(() => send("s3", 41, "times")).toThrow(/CHECK/);
  expect(() => send("s4", null, null)).toThrow(/CHECK/);
  // The Worker of the release before names no cohort of leads.
  db.prepare(
    "INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at) VALUES ('s5', 41, 'p1', 'cohort_app_v1', ?)",
  ).run(AT);
  expect(db.prepare("SELECT COUNT(*) AS n FROM cohort_sends").get()).toEqual({ n: 3 });
});
