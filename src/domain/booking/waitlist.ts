// The waitlist by pincode or by city, and what launching one does (Ops Console, C3; docs/decisions/0048-referrals.md).
// Launching marks the pincode served from a day, and tells those who asked to be told. The alerts are paced, so
// a launch does not send a hundred WhatsApps in a second and cost us the number.

import type { Composed } from "../messages/visit-message-text.ts";
import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import type { EnvironmentName } from "../../config/environments.ts";
import { indiaInstant } from "../../lib/india-time.ts";
import type { PlacesReached } from "../../policy/access.ts";
import { launchDateAfter } from "../../policy/launch.ts";
import { cityServedWith } from "../cities/cities.ts";
import { namedArea } from "../clients/area-names.ts";
import { placesNamed } from "../clients/india-cities.ts";
import { auditStatementCountingAlerts, type AuditEntry } from "../platform/audit.ts";
import { consentGiven, latestConsentSql } from "../privacy/consents.ts";
import { joinPacedLine } from "../messages/paced-line.ts";
import { reachBinding, withinReach } from "../clients/places.ts";
import { firstNameOf } from "../../lib/names.ts";
import { hasName } from "../../lib/person-name.ts";
import { hindiPlace } from "../../policy/hindi-messages.ts";
import { cityOfDistrict } from "../../policy/india-cities.ts";
import { hearsOfLaunches, launchConsentAtSql, stillWaitsSql, toldOfItsCitySql } from "./city-waitlist.ts";

interface WaitlistArea {
  /** Null for those who gave a city and no pincode, one row for each city (./city-waitlist.ts). */
  readonly pincode: string | null;
  /** Null until ops have named the area, and for a pincode we do not know. */
  readonly area: string | null;
  /** The city it is held in, or the one they gave with no pincode; null for a pincode we do not hold. */
  readonly city: string | null;
  /** The city as a list says it, with its state where it is none of ours; null for a pincode India Post does not list. */
  readonly place: string | null;
  readonly served: boolean;
  readonly launchedAt: string | null;
  readonly waiting: number;
  readonly oldest: string | null;
  /** How many of them came through an invite. */
  readonly referred: number;
  /** How many asked to be told when we launch, or of those who gave a city alone, have agreed to hear from us. */
  readonly alerts: number;
}

/** Whether a waitlist entry `w` by city is of one who has agreed to hear of a launch there. */
const CITY_HEARS = `${launchConsentAtSql("w.person_id")} IS NOT NULL`;

/**
 * The pincodes with someone waiting within reach, and the cities with someone who gave no pincode, the longest wait
 * first, `limit` of them at most. One in none of our cities is seen only by a role given nationally. Once a pincode or a
 * city is live, only those still to be told of it wait: the rest were told, or asked not to be.
 */
export async function waitlistByPincode(
  db: D1Database,
  limit: number,
  reached: PlacesReached,
): Promise<WaitlistArea[]> {
  const { results } = await db
    .prepare(
      `SELECT w.pincode, ${namedArea("p")} AS area, iif(w.pincode IS NULL, w.city, p.city) AS city,
         MAX(w.city) AS joined_city, d.district, d.state,
         p.served, p.launched_at, COUNT(*) AS waiting, MIN(w.created_at) AS oldest,
         SUM(CASE WHEN w.referral_code IS NOT NULL THEN 1 ELSE 0 END) AS referred,
         SUM(iif(w.pincode IS NULL, ${CITY_HEARS}, w.launch_alert)) AS alerts
       FROM waitlist_entries w LEFT JOIN serviceable_pincodes p ON p.pincode = w.pincode
         LEFT JOIN pincode_directory d ON d.pincode = w.pincode
       WHERE ${withinReach("waitlist_entry", "w", "?2")}
         AND iif(w.pincode IS NULL, ${stillWaitsSql("w")},
           COALESCE(p.served, 0) = 0 OR (w.launch_alert = 1 AND w.alerted_at IS NULL))
       GROUP BY w.pincode, iif(w.pincode IS NULL, w.city, NULL) ORDER BY oldest, w.pincode, w.city LIMIT ?1`,
    )
    .bind(limit, reachBinding(reached))
    .all<{
      pincode: string | null;
      area: string | null;
      city: string | null;
      joined_city: string | null;
      district: string | null;
      state: string | null;
      served: number | null;
      launched_at: string | null;
      waiting: number;
      oldest: string | null;
      referred: number;
      alerts: number;
    }>();
  const places = await placesNamed(
    db,
    results.map(({ city, joined_city, district, state }) => ({
      // "NA" is the state the directory gives a pincode it puts in none.
      city:
        city ??
        joined_city ??
        (district === null || state === null || state === "NA" ? null : cityOfDistrict({ district, state })),
      state,
    })),
  );
  return results.map((row, nth) => ({
    pincode: row.pincode,
    area: row.area,
    city: row.city,
    place: places[nth] ?? null,
    served: row.served === 1,
    launchedAt: row.launched_at,
    waiting: row.waiting,
    oldest: row.oldest,
    referred: row.referred,
    alerts: row.alerts,
  }));
}

/**
 * Whose entry a launch answers, as a condition on a waitlist entry `w` and its
 * person `p`: they asked to be told, have not been yet, are not erased, and
 * still consent to launch alerts; of those who gave a city alone, they have
 * agreed to hear from us.
 */
const ANSWERED_ON_LAUNCH = `w.alerted_at IS NULL AND p.erased_at IS NULL AND iif(w.pincode IS NULL, ${CITY_HEARS},
  w.launch_alert = 1 AND ${latestConsentSql("w.person_id", "whatsapp_launches")} = 1)`;

/**
 * Who a launch tells: those it answers, but one already told of the city by
 * their other entry. The one rule, for the count ops see before a launch and
 * for the launch itself.
 */
const TOLD_ON_LAUNCH = `${ANSWERED_ON_LAUNCH} AND NOT ${toldOfItsCitySql("w")}`;

/** The entries waiting for the pincode bound at ?1, or for its city with no pincode given, by ID. */
const WAITING_FOR = `(SELECT own.id FROM waitlist_entries own WHERE own.pincode = ?1
  UNION ALL SELECT by_city.id FROM waitlist_entries by_city WHERE by_city.pincode IS NULL
    AND by_city.city = (SELECT launched.city FROM serviceable_pincodes launched WHERE launched.pincode = ?1)
    AND NOT EXISTS (SELECT 1 FROM waitlist_entries own WHERE own.person_id = by_city.person_id AND own.pincode = ?1))`;

interface ToAlert {
  readonly id: string;
  readonly person_id: string;
  /** Whether they gave the city alone. */
  readonly by_city: number;
  /** The city of the pincode launched. */
  readonly city: string | null;
  /** Whether their other entry has told them of the city already, so this one is marked told with no message. */
  readonly heard: number;
}

/** Those waiting for a pincode, or for its city, whose entry a launch answers. */
async function toAlert(db: D1Database, pincode: string): Promise<ToAlert[]> {
  const { results } = await db
    .prepare(
      `SELECT w.id, w.person_id, w.pincode IS NULL AS by_city,
         (SELECT launched.city FROM serviceable_pincodes launched WHERE launched.pincode = ?1) AS city,
         ${toldOfItsCitySql("w")} AS heard
       FROM waitlist_entries w JOIN people p ON p.id = w.person_id
       WHERE w.id IN ${WAITING_FOR} AND ${ANSWERED_ON_LAUNCH}
       ORDER BY w.created_at`,
    )
    .bind(pincode)
    .all<ToAlert>();
  return results;
}

interface LaunchPreview {
  readonly waiting: number;
  /** Those waiting for its city, who gave no pincode. */
  readonly inCity: number;
  readonly alerts: number;
}

/** What launching a pincode would do: how many hear about it. */
export async function launchPreview(db: D1Database, pincode: string): Promise<LaunchPreview> {
  const waiting = await db
    .prepare(
      `SELECT COALESCE(SUM(w.pincode IS NOT NULL), 0) AS waiting, COALESCE(SUM(w.pincode IS NULL), 0) AS in_city
       FROM waitlist_entries w WHERE w.id IN ${WAITING_FOR} AND (w.pincode IS NOT NULL OR ${stillWaitsSql("w")})`,
    )
    .bind(pincode)
    .first<{ waiting: number; in_city: number }>();
  return {
    waiting: waiting?.waiting ?? 0,
    inCity: waiting?.in_city ?? 0,
    alerts: (await toAlert(db, pincode)).filter((entry) => entry.heard === 0).length,
  };
}

/** For every pincode anyone waits for: how many wait, and how many a launch would tell now. */
export async function waitingByPincode(
  db: D1Database,
): Promise<ReadonlyMap<string, { readonly waiting: number; readonly toAlert: number }>> {
  const { results } = await db
    .prepare(
      `SELECT w.pincode, COUNT(*) AS waiting, SUM(CASE WHEN ${TOLD_ON_LAUNCH} THEN 1 ELSE 0 END) AS to_alert
       FROM waitlist_entries w JOIN people p ON p.id = w.person_id WHERE w.pincode IS NOT NULL
       GROUP BY w.pincode`,
    )
    .all<{ pincode: string; waiting: number; to_alert: number }>();
  return new Map(results.map((row) => [row.pincode, { waiting: row.waiting, toAlert: row.to_alert }]));
}

export interface WaitingInCity {
  readonly city: string;
  readonly waiting: number;
  readonly to_alert: number;
}

/** For every city anyone waits for with no pincode: how many are still to hear, and how many the next launch there tells. */
export async function waitingByCity(db: D1Database): Promise<WaitingInCity[]> {
  const { results } = await db
    .prepare(
      `SELECT w.city, COUNT(*) AS waiting, SUM(CASE WHEN ${TOLD_ON_LAUNCH} THEN 1 ELSE 0 END) AS to_alert
       FROM waitlist_entries w JOIN people p ON p.id = w.person_id WHERE w.pincode IS NULL AND ${stillWaitsSql("w")}
       GROUP BY w.city ORDER BY w.city`,
    )
    .all<WaitingInCity>();
  return results;
}

/** A launch alert queued, with the seconds to hold it back so the alerts leave in a paced line. */
export interface LaunchAlert {
  readonly id: string;
  /** The waitlist entry it answers. */
  readonly entryId: string;
  readonly personId: string;
  /** The city launched in, and whether they gave it alone. */
  readonly city: string | null;
  readonly byCity: boolean;
  readonly delaySeconds: number;
}

/** A pincode as a launch reads it: whether it is served, and the launch date it holds, as India's date. */
export interface LaunchedPincode {
  readonly pincode: string;
  readonly served: boolean;
  readonly launchOn: string | null;
}

/** The launch alerts for one pincode's waitlist, and the statements that queue them and mark each entry told. */
async function alertStatements(
  db: D1Database,
  input: { pincode: string; now: Date; before: readonly LaunchAlert[] },
): Promise<{ alerts: LaunchAlert[]; statements: D1PreparedStatement[] }> {
  const at = input.now.toISOString();
  // Someone waiting for the city hears once, of the first of several pincodes launched together or on different days,
  // whichever of two entries of theirs it answers.
  const toldEntries = new Set(input.before.map((alert) => alert.entryId));
  const waiting = (await toAlert(db, input.pincode)).filter((entry) => !toldEntries.has(entry.id));
  if (waiting.length === 0) return { alerts: [], statements: [] };
  const heardOf = (entry: ToAlert): boolean =>
    entry.heard === 1 ||
    input.before.some(
      (alert) =>
        alert.personId === entry.person_id && alert.city === entry.city && (alert.byCity || entry.by_city === 1),
    );
  const newAlerts = waiting
    .filter((entry) => !heardOf(entry))
    .map((entry) => ({
      id: crypto.randomUUID(),
      entryId: entry.id,
      personId: entry.person_id,
      city: entry.city,
      byCity: entry.by_city === 1,
    }));
  const alerts = await joinPacedLine(db, input.now, newAlerts, input.before.length);
  // Each statement writes everyone, as D1 allows a request only so many, but whoever another launch has told since.
  const statements = [
    db
      .prepare(
        `INSERT INTO outbound_messages
           (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at, due_at)
         SELECT json_each.value ->> '$.id', ?2, json_each.value ->> '$.personId', 'launch_alert', 'pincode', ?3, 'queued', ?2,
           json_each.value ->> '$.dueAt'
         FROM json_each(?1) JOIN waitlist_entries w ON w.id = json_each.value ->> '$.entryId' AND w.alerted_at IS NULL`,
      )
      .bind(JSON.stringify(alerts), at, input.pincode),
    db
      .prepare(
        `UPDATE waitlist_entries SET alerted_at = ?2
         WHERE alerted_at IS NULL AND id IN (SELECT value FROM json_each(?1))`,
      )
      .bind(JSON.stringify(waiting.map((entry) => entry.id)), at),
  ];
  return { alerts: alerts.map(({ dueAt: _, ...alert }) => alert), statements };
}

/**
 * Everything one launch writes, for the caller's batch, from either tab of Areas: the pincode served from its launch
 * date (src/policy/launch.ts), its city switched on (docs/decisions/0327-a-city-switched-off.md), an alert queued for
 * each person who asked to be told, and the launch's audit entry, which counts the alerts. `before` is the alerts the
 * batch queues ahead of these, so several pincodes launched together still leave in one paced line
 * (src/domain/messages/paced-line.ts), and tell no one waiting for the city twice.
 */
export async function launchStatements(
  db: D1Database,
  input: { pincode: LaunchedPincode; launchDay: string; audit: AuditEntry; now: Date; before: readonly LaunchAlert[] },
): Promise<{ launchOn: string; alerts: LaunchAlert[]; statements: D1PreparedStatement[] }> {
  const pin = input.pincode.pincode;
  const launchOn = launchDateAfter(input.pincode, input.launchDay);
  const queued = await alertStatements(db, { pincode: pin, now: input.now, before: input.before });
  const serve = db
    .prepare("UPDATE serviceable_pincodes SET served = 1, launched_at = ?2 WHERE pincode = ?1")
    // Midnight in India on the day, as every other time in the database is an instant.
    .bind(pin, indiaInstant(launchOn, "00:00").toISOString());
  const audited = auditStatementCountingAlerts(
    db,
    input.audit,
    input.now,
    queued.alerts.map((alert) => alert.id),
  );
  return {
    launchOn,
    alerts: queued.alerts,
    statements: [serve, cityServedWith(db, pin), ...queued.statements, audited],
  };
}

/** Of the alerts a batch was to queue, those it did: another launch in the city at that moment may have told the rest. */
export async function writtenAlerts(db: D1Database, alerts: readonly LaunchAlert[]): Promise<LaunchAlert[]> {
  if (alerts.length === 0) return [];
  const { results } = await db
    .prepare("SELECT id FROM outbound_messages WHERE id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(alerts.map((alert) => alert.id)))
    .all<{ id: string }>();
  const written = new Set(results.map((row) => row.id));
  return alerts.filter((alert) => written.has(alert.id));
}

/** Launches one pincode in one batch. Returns the alerts, each with the seconds to hold it back. */
export async function launchPincode(
  db: D1Database,
  input: { pincode: LaunchedPincode; launchDay: string; audit: AuditEntry; now: Date },
): Promise<{ alerts: LaunchAlert[] }> {
  const { alerts, statements } = await launchStatements(db, { ...input, before: [] });
  await db.batch(statements);
  return { alerts: await writtenAlerts(db, alerts) };
}

/**
 * What a launch alert says: the area we now come to, its city until ops have named it, and where to book. Paced
 * alerts leave minutes after the launch, so what lets us send it is read again here: a no since then stops it.
 */
export async function composeLaunchAlert(
  db: D1Database,
  pincode: string,
  personId: string,
  environment: EnvironmentName,
): Promise<Composed> {
  if (!(await hearsOfLaunches(db, personId))) return { skip: "no consent to WhatsApp about launches" };
  const row = await db
    .prepare(
      `SELECT p.name, ${namedArea("s")} AS area, s.city, s.served FROM people p
       LEFT JOIN serviceable_pincodes s ON s.pincode = ?2
       WHERE p.id = ?1`,
    )
    .bind(personId, pincode)
    .first<{ name: string; area: string | null; city: string | null; served: number | null }>();
  if (row === null) return { skip: "no such person" };
  if (row.served !== 1) return { skip: "the pincode is not served after all" };
  return {
    template: "launch_alert_v1",
    // WhatsApp refuses a template with an empty word in it.
    params: [
      hasName(row.name) ? firstNameOf(row.name) : "there",
      row.area ?? row.city ?? pincode,
      `${PUBLIC_ORIGIN[environment]}/book`,
    ],
    hindi: { 2: hindiPlace(row.area ?? row.city, pincode) },
  };
}

/**
 * The confirmation of a place on a pincode's list (ADR 0041 lists it), about the person's entry there,
 * once: joining again writes nothing. For the same batch as the entry, which it reads its ID from; the message's
 * ID comes back from the batch, as `RETURNING id`.
 */
export function waitlistConfirmation(
  db: D1Database,
  input: { personId: string; pincode: string; now: Date },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       SELECT ?1, ?2, ?3, 'waitlist_confirmation', 'waitlist_entry', w.id, 'queued', ?2
       FROM waitlist_entries w WHERE w.pincode = ?4 AND w.person_id = ?3
         AND NOT EXISTS (
           SELECT 1 FROM outbound_messages m WHERE m.subject_id = w.id AND m.kind = 'waitlist_confirmation')
       RETURNING id`,
    )
    .bind(crypto.randomUUID(), input.now.toISOString(), input.personId, input.pincode);
}

/** How a waitlist confirmation names the place: the area once ops have named it, else the pincode, "pincode 400050". */
const waitedFor = (area: string | null, pincode: string): string => area ?? `pincode ${pincode}`;

/**
 * What the confirmation says: the place they wait for, and that they will hear of its launch only if they asked
 * to and still consent to it. Sent only while they consent to being contacted about the request, which joining
 * the list asks for (the landing's notice `waitlist-v1`).
 */
export async function composeWaitlistConfirmation(
  db: D1Database,
  entryId: string,
  personId: string,
): Promise<Composed> {
  if (!(await consentGiven(db, personId, "contact"))) return { skip: "no consent to be contacted about the request" };
  const row = await db
    .prepare(
      `SELECT p.name, w.pincode, w.launch_alert, ${namedArea("s")} AS area
       FROM waitlist_entries w JOIN people p ON p.id = w.person_id
       LEFT JOIN serviceable_pincodes s ON s.pincode = w.pincode
       WHERE w.id = ?1 AND w.person_id = ?2 AND w.pincode IS NOT NULL`,
    )
    .bind(entryId, personId)
    .first<{ name: string; pincode: string; launch_alert: number; area: string | null }>();
  if (row === null) return { skip: "no longer on the waitlist" };
  const told = row.launch_alert === 1 && (await consentGiven(db, personId, "whatsapp_launches"));
  return {
    template: told ? "waitlist_listed_alert_v1" : "waitlist_listed_v1",
    params: [firstNameOf(row.name), waitedFor(row.area, row.pincode)],
    hindi: { 2: hindiPlace(row.area, row.pincode) },
  };
}
