// The wait past the day a service falls due, taken out of Settings into its flow.

import { expect, it } from "vitest";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_next_service_wait.sql");

/** Each version of Next service once this is applied, with what ops had set the booking days to: its waits past the day due. */
function waitsAfter(stored: object | null) {
  const db = databaseBefore(THIS);
  if (stored !== null)
    db.prepare(
      `INSERT INTO ops_settings (name, value, set_by, set_at)
       VALUES ('booking_days', ?, 'asha@example.com', '2026-12-01T06:30:00.000Z')`,
    ).run(JSON.stringify(stored));
  apply(db, THIS);
  const versions = db.prepare("SELECT version, definition FROM flow_versions WHERE flow_id = 'next' ORDER BY version");
  return versions.all().map(({ version, definition }) => ({
    version,
    waits: FlowDefinition.parse(JSON.parse(String(definition))).steps.flatMap((step) =>
      step.kind === "wait" && "after" in step.until ? [[step.id, step.until.by]] : [],
    ),
  }));
}

const ofDays = (days: number) => [
  { version: 1, waits: [["past_due", { days }]] },
  {
    version: 2,
    waits: [
      ["past_due", { days }],
      ["past_booked", { days }],
    ],
  },
];

it("gives each wait the figure ops had set, and the one the code starts with where they had set none", () => {
  expect(waitsAfter({ ...NEXT_VISIT_DAYS, at_risk_after_due: 10 })).toEqual(ofDays(10));
  expect(waitsAfter({ reminder_before_due: 5 })).toEqual(ofDays(NEXT_VISIT_DAYS.at_risk_after_due));
  expect(waitsAfter(null)).toEqual(ofDays(NEXT_VISIT_DAYS.at_risk_after_due));
});

it("changes no other flow, and leaves the reminder's own wait linked as it was", () => {
  const db = databaseBefore(THIS);
  const others = db.prepare("SELECT flow_id, version, definition FROM flow_versions WHERE flow_id <> 'next'");
  const was = others.all();
  apply(db, THIS);
  expect(others.all()).toEqual(was);
  const links = db.prepare("SELECT definition FROM flow_versions WHERE flow_id = 'next'").all();
  for (const { definition } of links) {
    expect(definition).toContain('{"setting":"booking_days","key":"reminder_before_due"}');
    expect(definition).not.toContain("at_risk_after_due");
  }
});
