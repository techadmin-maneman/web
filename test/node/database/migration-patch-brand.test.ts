// The migration that keeps another brand's hair patch: whoever has a service of their own hair patch booked or done is
// on record as wearing one, under an ID the API's schemas take.

import { expect, it } from "vitest";
import { z } from "zod";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_patch_brand.sql");

it("marks each person with a service of their own hair patch, once, under a UUID", () => {
  const db = databaseBefore(THIS);
  db.exec(`
    INSERT INTO people (id, created_at, mobile_e164, name) VALUES
      ('booked', '2026-12-01T06:30:00.000Z', '+919810000001', 'Kabir Anand'),
      ('called-off', '2026-12-01T06:30:00.000Z', '+919810000002', 'Dev Suri');
    INSERT INTO appointments (id, fsm_id, person_id, type, tier, status, window_start, window_end, synced_at, first_seen_at)
    VALUES
      ('v1', 'v1', 'booked', 'service', 'own_patch', 'completed', '2026-12-02T04:30:00.000Z',
       '2026-12-02T05:30:00.000Z', '2026-12-01T06:30:00.000Z', '2026-12-01T06:30:00.000Z'),
      ('v2', 'v2', 'booked', 'service', 'own_patch', 'scheduled', '2026-12-28T04:30:00.000Z',
       '2026-12-28T05:30:00.000Z', '2026-12-03T06:30:00.000Z', '2026-12-03T06:30:00.000Z'),
      ('v3', 'v3', 'called-off', 'service', 'own_patch', 'cancelled', '2026-12-28T04:30:00.000Z',
       '2026-12-28T05:30:00.000Z', '2026-12-03T06:30:00.000Z', '2026-12-03T06:30:00.000Z');
  `);
  apply(db, THIS);
  const marks = db.prepare("SELECT id, person_id, kind, appointment_id, recorded_from FROM current_patches").all();
  expect(marks).toEqual([
    {
      id: expect.anything() as string,
      person_id: "booked",
      kind: "not_known",
      appointment_id: "v1",
      recorded_from: "booking",
    },
  ]);
  expect(z.uuid().safeParse(marks[0]?.id).success).toBe(true);
  db.close();
});
