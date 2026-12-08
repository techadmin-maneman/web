// The drive to each visit on the dispatch board (docs/decisions/0384-drives-on-past-days-and-the-console.md): the
// console had none on a day, so ops and the technician could not see the same one. NOW is Monday 21 September 2026,
// 12 noon in India. Every name, number and address here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { driveRulesOf } from "../../../src/domain/dispatch/day-drives.ts";
import { jobsOn } from "../../../src/domain/field/tech-jobs.ts";
import { createCachedOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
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

beforeEach(async () => {
  await markDatabase();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at, city, fits_trained, home_lat, home_lng)
       VALUES (?1, ?1, 'Imran Qureshi', 'IQ', 1, ?3, 'Gurgaon', 1, ?4, ?5),
              (?2, ?2, 'Sameer Bhatt', 'SB', 1, ?3, 'Gurgaon', 1, NULL, NULL)`,
    ).bind(IMRAN, SAMEER, NOW.toISOString(), HOME.lat, HOME.lng),
    ...Object.entries(PLACES).flatMap(([person, place], at) => [
      env.DB.prepare(
        "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, 'Rohit Malhotra')",
      ).bind(person, NOW.toISOString(), `+91981000990${String(at)}`),
      env.DB.prepare(
        `INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode, lat, lng)
         VALUES (?1, ?1, ?2, 'House 1', 'Sector 45', 'Gurgaon', '122003', ?3, ?4)`,
      ).bind(person, NOW.toISOString(), place.lat, place.lng),
    ]),
  ]);
});

/** The drives a technician's visits have on the board, by visit, on the board's first day. */
async function drives(query = `from=${TUESDAYS_DATE}`): Promise<Record<string, unknown>> {
  const ops = appFor("local", fakeDependencies(), {}, "ops");
  const board = await (await request(ops, `/api/dispatch?${query}`)).json<BoardBody>();
  const blocks = board.technicians.flatMap((row) => row.days[0]?.blocks ?? []);
  return Object.fromEntries(blocks.map((block) => [block.appointment_id as string, block.drive_minutes]));
}

/** The same visits' drives, as the technician's own app gives them. */
async function inTheApp(technicianId: string, date = TUESDAYS_DATE): Promise<Record<string, unknown>> {
  const inputs = await createCachedOpsInputs()(env.DB, NOW);
  const jobs = await jobsOn({
    db: env.DB,
    technicianId,
    date,
    now: NOW,
    unlockHour: inputs.addressUnlockHour,
    rules: driveRulesOf(inputs),
  });
  return Object.fromEntries(jobs.map((job) => [job.id, job.drive_minutes]));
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
    await insertJob(A, { type: "service", start: "2026-09-15T03:30:00.000Z", technician: IMRAN, status: "completed" });
    await insertJob(B, { type: "service", start: "2026-09-15T08:30:00.000Z", technician: IMRAN, status: "terminated" });

    const past = await drives("from=2026-09-15");
    expect(past).toEqual(await inTheApp(IMRAN, "2026-09-15"));
    expect(Object.values(past)).toEqual([expect.any(Number), expect.any(Number)]);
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
