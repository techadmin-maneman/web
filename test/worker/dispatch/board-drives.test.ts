// The drive to each visit on the dispatch board (docs/decisions/0384-drives-on-past-days-and-the-console.md): the
// console had none on a day, so ops and the technician could not see the same one. NOW is Monday 21 September 2026,
// 12 noon in India. Every name, number and address here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { driveRulesOf } from "../../../src/domain/dispatch/day-drives.ts";
import { dispatchBoard } from "../../../src/domain/dispatch/dispatch-board.ts";
import { pastWeek } from "../../../src/domain/field/past-jobs.ts";
import { jobsOn } from "../../../src/domain/field/tech-jobs.ts";
import { createCachedOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { anAddress, aPerson, aTechnician } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import {
  A,
  B,
  type BoardBody,
  FIT,
  IMRAN,
  insertJob,
  REPLACEMENT,
  ROHIT,
  SAMEER,
  TUESDAY,
  VIKRAM,
} from "./dispatch-fixtures.ts";

const HOME = { lat: 28.4, lng: 77.0 };
const PLACES = { [ROHIT]: { lat: 28.45, lng: 77.05 }, [VIKRAM]: { lat: 28.5, lng: 77.1 } };
const TUESDAYS_DATE = "2026-09-22";
/** The Tuesday before, gone by: its date, and visits that day at 9 and 2 in India. */
const LAST_TUESDAY = { date: "2026-09-15", nine: "2026-09-15T03:30:00.000Z", two: "2026-09-15T08:30:00.000Z" };
const LONG_BEFORE = "2026-08-01T06:30:00.000Z";

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: IMRAN, home_lat: HOME.lat, home_lng: HOME.lng });
  await aTechnician({ id: SAMEER, name: "Sameer Bhatt", initials: "SB" });
  for (const [id, place] of Object.entries(PLACES)) {
    await aPerson({ id });
    await anAddress(id, { created_at: LONG_BEFORE, ...place });
  }
});

/** The drives a technician's visits have on the board, by visit, on the board's first day. */
async function drives(query = `from=${TUESDAYS_DATE}`): Promise<Record<string, unknown>> {
  const ops = appFor("local", fakeDependencies(), {}, "ops");
  const board = await (await request(ops, `/api/dispatch?${query}`)).json<BoardBody>();
  const blocks = board.technicians.flatMap((row) => row.days[0]?.blocks ?? []);
  return Object.fromEntries(blocks.map((block) => [block.appointment_id as string, block.drive_minutes]));
}

/** The same visits' drives, as the technician's own app gives them on its day's list. */
async function inTheApp(technicianId: string): Promise<Record<string, unknown>> {
  const inputs = await createCachedOpsInputs()(env.DB, NOW);
  const jobs = await jobsOn({
    db: env.DB,
    technicianId,
    date: TUESDAYS_DATE,
    now: NOW,
    unlockHour: inputs.addressUnlockHour,
    rules: driveRulesOf(inputs),
  });
  return Object.fromEntries(jobs.map((job) => [job.id, job.drive_minutes]));
}

/** Imran's drives last week, as their app gives a past week. */
async function inTheAppLastWeek(): Promise<Record<string, unknown>> {
  const rules = driveRulesOf(await createCachedOpsInputs()(env.DB, NOW));
  const days = await pastWeek(env.DB, { technicianId: IMRAN, from: "2026-09-14", rules });
  return Object.fromEntries(days.flatMap((day) => day.jobs).map((job) => [job.id, job.drive_minutes]));
}

/** A visit of Imran's last Tuesday morning at Rohit's, done, and one ended that afternoon at Vikram's. */
async function lastTuesday(): Promise<void> {
  const each = { type: "service", technician: IMRAN } as const;
  await insertJob(A, { ...each, start: LAST_TUESDAY.nine, status: "completed" });
  await insertJob(B, { ...each, start: LAST_TUESDAY.two, status: "terminated", person: VIKRAM });
}

/** Rohit moves 60 km away, after last Tuesday. */
async function rohitMoves(): Promise<void> {
  const at = "2026-09-18T06:30:00.000Z";
  await env.DB.prepare("UPDATE addresses SET replaced_at = ?2 WHERE person_id = ?1").bind(ROHIT, at).run();
  await anAddress(ROHIT, { created_at: at, lat: PLACES[ROHIT].lat + 0.5, lng: PLACES[ROHIT].lng });
}

describe("the drive to a visit on the board", () => {
  it("is the one the technician's app gives, from home to the day's first and from each visit to the next", async () => {
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
    await insertJob(B, { type: "service", start: TUESDAY["14:00"], technician: IMRAN, person: VIKRAM });

    const onTheBoard = await drives();
    expect(onTheBoard).toEqual(await inTheApp(IMRAN));
    expect(onTheBoard[A]).toBeGreaterThan(0);
    expect(onTheBoard[B]).toBeGreaterThan(0);
  });

  it("stays on a visit done or ended, and on a day gone by", async () => {
    await lastTuesday();

    const past = await drives(`from=${LAST_TUESDAY.date}`);
    expect(past).toEqual(await inTheAppLastWeek());
    expect(Object.values(past)).toEqual([expect.any(Number), expect.any(Number)]);
  });

  it("is to where a visit gone by was, in both, once its client has moved; one ahead is to where they live now", async () => {
    await lastTuesday();
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["09:00"], technician: IMRAN });
    const before = await drives(`from=${LAST_TUESDAY.date}`);
    const ahead = await drives();
    await rohitMoves();

    expect(await drives(`from=${LAST_TUESDAY.date}`)).toEqual(before);
    expect(await inTheAppLastWeek()).toEqual(before);
    expect((await drives())[FIT]).toBeGreaterThan(ahead[FIT] as number);
  });

  // Such a visit said ten minutes, however far it was, where booking had left the time to get there.
  it("is to the pincode's centre where the address has no place on the map, on every screen, as booking counts it", async () => {
    await env.DB.batch([
      env.DB.prepare("UPDATE addresses SET lat = NULL, lng = NULL WHERE person_id = ?1").bind(ROHIT),
      env.DB.prepare(
        `INSERT INTO serviceable_pincodes (pincode, area, city, served, centre_lat, centre_lng)
         VALUES ('122018', 'Sector 65', 'Gurgaon', 1, ?1, ?2)`,
      ).bind(HOME.lat + 0.1, HOME.lng),
    ]);
    const { least } = driveRulesOf(await createCachedOpsInputs()(env.DB, NOW)).drive;
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
    await insertJob(B, { type: "service", start: LAST_TUESDAY.nine, technician: IMRAN, status: "completed" });

    const ahead = await drives();
    expect(ahead[A]).toBeGreaterThan(least);
    expect(await inTheApp(IMRAN)).toEqual(ahead);
    const past = await drives(`from=${LAST_TUESDAY.date}`);
    expect(past[B]).toBeGreaterThan(least);
    expect(await inTheAppLastWeek()).toEqual(past);
  });

  it("is none for the day's first from a home with no pin, and counts from the first for the next", async () => {
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: SAMEER });
    await insertJob(B, { type: "service", start: TUESDAY["14:00"], technician: SAMEER, person: VIKRAM });

    expect(await drives()).toEqual({ [A]: null, [B]: expect.any(Number) as number });
  });

  it("is the same on a board narrowed to the visits' city", async () => {
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
    await insertJob(B, { type: "service", start: TUESDAY["14:00"], technician: IMRAN, person: VIKRAM });

    expect(await drives(`from=${TUESDAYS_DATE}&city=Gurgaon`)).toEqual(await drives());
  });

  it("takes each technician's own visits, and no other's", async () => {
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
    await insertJob(FIT, { type: "first_fit", start: TUESDAY["10:30"], technician: SAMEER, person: VIKRAM });
    await insertJob(B, { type: "service", start: TUESDAY["14:00"], technician: IMRAN, person: VIKRAM });
    const before = await drives();
    await insertJob(REPLACEMENT, { type: "replacement", start: TUESDAY["12:00"], technician: SAMEER });

    expect(await drives()).toMatchObject(before);
    expect(before).toMatchObject(await inTheApp(IMRAN));
  });

  it("is none from the home of a technician outside the cities the caller reaches", async () => {
    // Imran lives in Gurgaon, and this visit of theirs is in Delhi, the one city the caller reaches.
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN, city: "Delhi" });
    const driveRules = driveRulesOf(await createCachedOpsInputs()(env.DB, NOW));
    const reach = { kind: "cities", cities: new Set(["Delhi"]) } as const;
    const drive = async () => {
      const board = await dispatchBoard(env.DB, { from: TUESDAYS_DATE, city: null, reach, now: NOW, driveRules });
      return board.technicians.find((row) => row.technician_id === IMRAN)?.days[0]?.blocks[0]?.drive_minutes;
    };

    expect(await drive()).toBeNull();
    await env.DB.prepare("UPDATE technicians SET city = 'Delhi' WHERE id = ?1").bind(IMRAN).run();
    expect(await drive()).toBeGreaterThan(0);
  });

  it("gives no one's place away: not a client's, and not the technician's home", async () => {
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const text = await (await request(ops, `/api/dispatch?from=${TUESDAYS_DATE}`)).text();

    expect(text).toContain('"drive_minutes":');
    for (const place of ['"lat"', '"lng"', String(HOME.lat), String(PLACES[ROHIT].lat)]) {
      expect(text).not.toContain(place);
    }
  });

  it("takes the pace learned of the technician's own city, as the app does", async () => {
    await insertJob(A, { type: "service", start: TUESDAY["09:00"], technician: IMRAN });
    const estimated = await drives();
    const learned = (city: string, pct: number) =>
      Array.from({ length: 24 }, (_, hour) =>
        env.DB.prepare(
          `INSERT INTO drive_factors (city, day_kind, hour, factor_pct, drives, learned_at)
           VALUES (?1, 'weekday', ?2, ?3, 50, ?4)`,
        ).bind(city, hour, pct, NOW.toISOString()),
      );
    await env.DB.batch(learned("Delhi", 300));
    expect(await drives()).toEqual(estimated);

    await env.DB.batch(learned("Gurgaon", 200));
    const paced = await drives();
    expect(paced).toEqual(await inTheApp(IMRAN));
    expect(paced[A]).toBeGreaterThan(estimated[A] as number);
  });
});
