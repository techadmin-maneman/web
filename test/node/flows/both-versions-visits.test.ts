// Many visits served by the engine itself under each version of the visit day's flow, pass by pass
// (docs/decisions/0440-flows-move-by-events.md): what one run walked by hand cannot show, as a visit moved starts another,
// a city has an hour of its own, and a pass sends twenty of a kind. Everyone is made up.

import type { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { moveTold } from "../../../src/domain/flows/moving.ts";
import { serveTimed } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createLogger } from "../../../src/log.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { PERSON_LIMITS } from "../../../src/policy/person-limits.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../../src/policy/job-visibility.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { asD1, migratedDatabase } from "../d1-over-sqlite.ts";

const FIGURES = {
  checkInDays: { first: 2, second: 21 },
  creditReminderDays: { first: 30, last: 7 },
  nextVisitDays: NEXT_VISIT_DAYS,
  ownPatchNudgeDays: 3,
  personLimits: PERSON_LIMITS,
  promotionTimes: PROMOTION_TIMES,
  reminderHour: DAY_BEFORE_REMINDER_HOUR,
};
const HOURS = { national: 18, cities: new Map([["Pune", 20]]) };
const AT_NOON = "2026-09-22T06:30:00.000Z";
const AT_FIVE = "2026-09-22T11:30:00.000Z";
const RECORDED = "2026-09-21T06:30:00.000Z";

function visit(db: DatabaseSync, id: string, city: string): void {
  db.prepare(
    "INSERT INTO people (id, name, mobile_e164, created_at) VALUES (?1, 'Arjun', '+9198765' || substr('00000' || ?2, -5), ?3)",
  ).run(id, id.replace(/\D/g, ""), RECORDED);
  db.prepare(
    `INSERT INTO consents (id, person_id, purpose, granted, notice_version, source, created_at)
     VALUES (?1, ?1, 'whatsapp_visits', 1, 'v', 'site', ?2)`,
  ).run(id, RECORDED);
  db.prepare(
    `INSERT INTO appointments (id, fsm_id, person_id, type, status, window_start, window_end, tier, service_city,
       first_seen_at, synced_at)
     VALUES (?1, ?1, ?1, 'consultation', 'scheduled', ?2, ?2, 'standard', ?3, ?4, ?4)`,
  ).run(id, AT_NOON, city, RECORDED);
}

/** What went about each visit, and when, with `moved` moved to later that day after seven and back after nine. */
async function sentOn(version: 1 | 2, visits: readonly (readonly [string, string])[], moved: readonly string[]) {
  const db = migratedDatabase();
  db.exec("UPDATE flows SET begins_at = '2026-01-01T00:00:00.000Z'");
  if (version === 1) db.exec("DELETE FROM flow_versions WHERE version = 2");
  for (const [id, city] of visits) visit(db, id, city);
  const move = (start: string) => {
    for (const id of moved) db.prepare("UPDATE appointments SET window_start = ?2 WHERE id = ?1").run(id, start);
  };
  const pass = {
    db: asD1(db),
    log: createLogger(),
    hours: HOURS,
    figures: FIGURES,
    held: { awaiting: new Set<never>() },
  };
  const before = new Map([
    ["2026-09-21T13:31:00.000Z", AT_FIVE],
    ["2026-09-21T15:31:00.000Z", AT_NOON],
  ]);
  const evening = ["12:31", "13:31", "14:31", "15:31", "16:31"].map((time) => `2026-09-21T${time}:00.000Z`);
  for (const time of [...evening, "2026-09-22T04:46:00.000Z", "2026-09-22T05:46:00.000Z"]) {
    const start = before.get(time);
    if (start !== undefined) move(start);
    const now = new Date(time);
    await moveTold({ db: pass.db, now, log: pass.log }, () => Promise.resolve(FIGURES));
    for (const source of [EVENING_BEFORE, TWO_HOURS_BEFORE]) await serveTimed({ ...pass, now }, [source]);
  }
  return db
    .prepare("SELECT subject_id || ' ' || kind || ' ' || created_at AS went FROM outbound_messages ORDER BY went")
    .all()
    .map(({ went }) => String(went));
}

const many = Array.from({ length: 45 }, (_, index) => [`v${String(index + 100)}`, "Delhi"] as const);

it.each([
  ["a visit moved and moved back", [["v1", "Delhi"]], ["v1"]],
  ["one in a city with an hour of its own", [["v1", "Pune"]], ["v1"]],
  ["more than twenty of a kind", many, many.slice(0, 40).map(([id]) => id)],
] as const)("both versions send the same reminders at the same pass, each once: %s", async (_, visits, moved) => {
  const [was, is] = [await sentOn(1, visits, moved), await sentOn(2, visits, moved)];
  expect(is).toEqual(was);
  const reminded = is.filter((went) => went.includes("visit_reminder")).map((went) => went.split(" ")[0]);
  expect(reminded).toEqual(visits.map(([id]) => id));
});
