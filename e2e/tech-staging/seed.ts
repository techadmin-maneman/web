// The fixtures the technician app's real-wire proof runs on, written straight
// into the **staging** database, the way e2e/app/fitted.ts writes the local one:
//
//   a technician   invented, with a random test mobile number, marked as a
//                  test record
//   a client       invented, with a Gurgaon address that has coordinates
//   three jobs     today, tomorrow and three days out, so the day-before unlock
//                  can be seen from both sides
//   a session      bound to one phone, because the right code cannot be read
//
// **Staging only.** Every call names `maneman-staging` and passes `--env staging`,
// so there is no path from here to production.
//
// No real person. Both numbers are random `9xxxxxxxxx` test numbers, the house's
// convention since M2; India publishes no reserved test range for mobiles. Both
// records are named "Staging test…", so nothing is ever sent to either, code or
// message, unless the number is also on staging's allowlist (isStagingTestRecord,
// src/policy/staging-test-records.ts; ADR 0097): the technician's own sign-in
// below still answers 202 and logs `login_code_not_sent`, "number not on the
// allowlist", exactly as it did before that ruling.
//
// **Why the session is written rather than logged in to.** A code is stored as an
// HMAC under `OTP_PEPPER`, a Worker secret, and staging has no fixed code
// (`OTP_FIXED_CODE` is refused outside local, src/config/settings.ts). So the one
// leg of sign-in a desktop cannot walk is the right code; the proof walks the rest
// through the app and writes the session `openTechnicianSession` would have
// written (src/domain/dispatch/technicians.ts). The token is generated here and never
// printed.

import { d1Query } from "../../scripts/lib/d1.ts";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { sqlLiteral, sqlRow } from "../../scripts/lib/sql-literal.ts";
import { addDays, indiaDate } from "../../src/lib/india-time.ts";
import { EVERY_VISIT_UPKEEP } from "../../scripts/lib/every-visit-upkeep.ts";

const run = promisify(execFile);
const WRANGLER = resolve("node_modules/wrangler/bin/wrangler.js");
const DATABASE = "maneman-staging";
const BUCKET = "mm-staging-client-photos";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Where the global setup leaves the fixtures for the tests, as e2e/app/fitted.ts does. */
const HANDOVER = "MM_TECH_STAGING";

/** Everything the proof needs to know about what was seeded. */
export interface StagingFixture {
  /** Marks every row this run wrote, so the teardown can find them all. */
  readonly tag: string;
  /** When the seed ran, which bounds what the teardown may take out. */
  readonly startedAt: string;
  readonly technicianId: string;
  readonly technicianName: string;
  /** Ten digits, as the sign-in's field takes them. */
  readonly technicianMobile: string;
  /** A number no technician is listed under, for the leg of sign-in that must send nothing at all. */
  readonly unknownMobile: string;
  readonly deviceId: string;
  /** The mm_tech cookie's value. Never logged. */
  readonly sessionToken: string;
  readonly personId: string;
  readonly clientName: string;
  readonly today: Job;
  readonly tomorrow: Job;
  readonly later: Job;
  /** The address the geofence measures against. */
  readonly address: { readonly lat: number; readonly lng: number };
  readonly sector: string;
}

export interface Job {
  readonly id: string;
  /** India's calendar date, YYYY-MM-DD. */
  readonly date: string;
}

/** The address the proof's jobs are at: a Gurgaon office block, not anybody's home. */
const ADDRESS = { lat: 28.4595, lng: 77.0266 } as const;
const SECTOR = "Sector 24";

/** A point about 40 m from the address: inside the 200 m fence. */
export const INSIDE = { latitude: 28.4598, longitude: 77.0268, accuracy: 12 } as const;
/** A point about 610 m from the address: outside it. */
export const OUTSIDE = { latitude: 28.465, longitude: 77.0266, accuracy: 25 } as const;

const wrangler = (...args: string[]) => run(process.execPath, [WRANGLER, ...args], { cwd: resolve(".") });

/**
 * Runs SQL on the staging database. A file, not a command, so quoting is the
 * file's problem and not the shell's. It is tried twice: D1 answered one
 * teardown with `{"D1_RESET_DO":true}` and left the fixtures behind, and a
 * teardown that does not finish leaves a technician in the mirror.
 */
async function execute(statements: readonly string[]): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "mm-tech-staging-"));
  try {
    const file = join(folder, "statements.sql");
    await writeFile(file, statements.join("\n"));
    try {
      await wrangler("d1", "execute", DATABASE, "--env", "staging", "--remote", "--file", file);
    } catch {
      await wrangler("d1", "execute", DATABASE, "--env", "staging", "--remote", "--file", file);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Reads rows from the staging database (scripts/lib/d1.ts). */
export function query<T>(sql: string): Promise<T[]> {
  return Promise.resolve(d1Query<T>("staging", sql));
}

/** India's calendar date `days` from today. */
function indiaDay(days: number): string {
  return addDays(indiaDate(new Date()), days);
}

/** The morning window on an India date, as UTC instants: 10:00 to 11:30 India. */
function morning(date: string): { start: string; end: string } {
  return { start: `${date}T04:30:00.000Z`, end: `${date}T06:00:00.000Z` };
}

/** A random ten-digit test number, as every staging proof since M2 has used. */
const testMobile = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;

export async function seedStaging(): Promise<StagingFixture> {
  const id = () => crypto.randomUUID();
  const tag = id().slice(0, 8);
  const now = new Date().toISOString();
  const [technicianId, personId, addressId] = [id(), id(), id()];
  const jobs = { today: id(), tomorrow: id(), later: id() };
  const dates = { today: indiaDay(0), tomorrow: indiaDay(1), later: indiaDay(3) };

  // The cookie's token, and the SHA-256 of it that the sessions table holds
  // (src/domain/sign-in/sessions.ts). The token itself is never stored and never logged.
  const sessionToken = randomBytes(32).toString("base64url");
  const sessionId = createHash("sha256").update(sessionToken).digest("hex");
  const deviceId = id();
  const expiresAt = new Date(Date.now() + 90 * DAY_MS).toISOString();

  const technicianMobile = testMobile();
  // STAGING_TEST_MOBILE, when set, in place of a random number: either way the client's name below keeps it
  // silent unless that number is also on staging's allowlist (isStagingTestRecord, ADR 0097).
  const clientMobile = process.env.STAGING_TEST_MOBILE ?? testMobile();
  // "Staging test…", so both records here are held to the allowlist regardless of message class
  // (isStagingTestRecord, src/policy/staging-test-records.ts): the technician's number is always random and very
  // likely a real person's.
  const technicianName = "Staging test technician";
  const clientName = "Staging test";

  const appointment = (jobId: string, date: string) => {
    const when = morning(date);
    return sqlRow(
      jobId,
      `tech-proof-${tag}-${jobId}`,
      personId,
      "service",
      when.start,
      when.end,
      technicianId,
      "scheduled",
      "Scheduled",
      "Gurgaon",
      "122022",
      now,
      now,
    );
  };

  await execute([
    `INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at, mobile_e164, hand_written, test_record)
       VALUES ${sqlRow(technicianId, `tech-proof-${tag}`, technicianName, "ST", 1, now, `+91${technicianMobile}`, 1, 1)};`,
    `INSERT INTO people (id, created_at, mobile_e164, name, contactable, test_record)
       VALUES ${sqlRow(personId, now, `+91${clientMobile}`, clientName, 1, 1)};`,
    `INSERT INTO addresses (id, person_id, created_at, line1, line2, locality, city, pincode, access_notes, lat, lng,
       geocoded_at)
       VALUES ${sqlRow(addressId, personId, now, "Tower C, 14th floor", null, SECTOR, "Gurgaon", "122022", "PLACEHOLDER Gate code on the proof fixture", ADDRESS.lat, ADDRESS.lng, now)};`,
    `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, technician_id, status,
       fsm_status, service_city, service_pincode, fsm_modified_at, synced_at) VALUES
       ${appointment(jobs.today, dates.today)},
       ${appointment(jobs.tomorrow, dates.tomorrow)},
       ${appointment(jobs.later, dates.later)};`,
    // What the visits written here keep up beside them, as the domain's own writes keep it.
    ...EVERY_VISIT_UPKEEP,
    `INSERT INTO sessions (id, subject_kind, subject_id, created_at, last_seen_at, expires_at, device_label)
       VALUES ${sqlRow(sessionId, "technician", technicianId, now, now, expiresAt, "Chrome on the proof’s desktop")};`,
    `INSERT INTO technician_devices (id, technician_id, device_id, session_id, label, created_at, last_seen_at)
       VALUES ${sqlRow(id(), technicianId, deviceId, sessionId, "Chrome on the proof’s desktop", now, now)};`,
  ]);

  const fixture: StagingFixture = {
    tag,
    startedAt: now,
    technicianId,
    technicianName,
    technicianMobile,
    unknownMobile: testMobile(),
    deviceId,
    sessionToken,
    personId,
    clientName,
    today: { id: jobs.today, date: dates.today },
    tomorrow: { id: jobs.tomorrow, date: dates.tomorrow },
    later: { id: jobs.later, date: dates.later },
    address: ADDRESS,
    sector: SECTOR,
  };
  process.env[HANDOVER] = JSON.stringify(fixture);
  return fixture;
}

/** The fixtures the global setup seeded. */
export function stagingFixture(): StagingFixture {
  const handed = process.env[HANDOVER];
  if (handed === undefined) throw new Error("no staging fixture: e2e/tech-staging/global-setup.ts seeds one");
  return JSON.parse(handed) as StagingFixture;
}

/**
 * Takes every row and every photograph this run wrote back out of staging.
 * It runs promptly, so nothing else using staging sees the invented client or books their technician.
 *
 * The holds go too. An active technician in the mirror is a technician the
 * booking availability offers, so anything else using staging can take a slot
 * on them while the proof runs; one did on 23 September. Such a hold exists only
 * because of this fixture, and it is what stops the technician being deleted.
 */
export async function clearStaging(fixture: StagingFixture): Promise<void> {
  const ids = [fixture.today.id, fixture.tomorrow.id, fixture.later.id].map(sqlLiteral).join(", ");

  const photos = await query<{ r2_key: string }>(
    `SELECT p.r2_key FROM photos p JOIN photo_sets s ON s.id = p.photo_set_id WHERE s.appointment_id IN (${ids});`,
  );
  for (const photo of photos) {
    await wrangler("r2", "object", "delete", `${BUCKET}/${photo.r2_key}`, "--remote").catch(() => undefined);
  }

  await execute([
    // A job's use and what was used point at its events, and the kit's stock at the technician. A
    // transfer goes with both its rows, so the central store holds what it held before it.
    `DELETE FROM stock_movements WHERE appointment_id IN (${ids}) OR technician_id = ${sqlLiteral(fixture.technicianId)}
       OR transfer_id IN (SELECT transfer_id FROM stock_movements WHERE technician_id = ${sqlLiteral(fixture.technicianId)});`,
    `DELETE FROM consumables_used WHERE appointment_id IN (${ids});`,
    `DELETE FROM job_events WHERE appointment_id IN (${ids});`,
    `DELETE FROM no_show_cases WHERE appointment_id IN (${ids});`,
    `DELETE FROM checkins WHERE appointment_id IN (${ids});`,
    `DELETE FROM photos WHERE photo_set_id IN (SELECT id FROM photo_sets WHERE appointment_id IN (${ids}));`,
    `DELETE FROM photo_sets WHERE appointment_id IN (${ids});`,
    // Where they were on the visit, and any SOS tried (docs/decisions/0248-safety.md).
    `DELETE FROM visit_positions WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM sos_alerts WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM kit_requests WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    // What they were sent (docs/decisions/0374-tools-and-kits.md), which the stock's own transfers name.
    `UPDATE stock_transfers SET delivery_id = NULL WHERE delivery_id IN
       (SELECT id FROM kit_deliveries WHERE technician_id = ${sqlLiteral(fixture.technicianId)});`,
    `DELETE FROM kit_deliveries WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM reschedule_requests WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    // Their alerts, which the cron and a change to the jobs write, and their phone's pushes (ADR 0250).
    `DELETE FROM tech_alerts WHERE technician_id = ${sqlLiteral(fixture.technicianId)} OR appointment_id IN (${ids});`,
    `DELETE FROM tech_alert_kinds_off WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM push_subscriptions WHERE device_id IN
       (SELECT id FROM technician_devices WHERE technician_id = ${sqlLiteral(fixture.technicianId)});`,
    `DELETE FROM appointments WHERE id IN (${ids});`,
    `DELETE FROM addresses WHERE person_id = ${sqlLiteral(fixture.personId)};`,
    `DELETE FROM people WHERE id = ${sqlLiteral(fixture.personId)};`,
    `DELETE FROM otp_challenges WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    // The challenge for a number no technician has holds no technician and no code hash.
    `DELETE FROM otp_challenges WHERE technician_login = 1 AND technician_id IS NULL
       AND created_at >= ${sqlLiteral(fixture.startedAt)};`,
    `DELETE FROM technician_devices WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM sessions WHERE subject_kind = 'technician' AND subject_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM slot_claims WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM slot_holds WHERE technician_id = ${sqlLiteral(fixture.technicianId)};`,
    `DELETE FROM stock_places WHERE id = ${sqlLiteral(fixture.technicianId)} AND kind = 'kit';`,
    `DELETE FROM technicians WHERE id = ${sqlLiteral(fixture.technicianId)};`,
  ]);
}
