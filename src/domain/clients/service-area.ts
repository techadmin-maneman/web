// Where we go, and from when (serviceable_pincodes, migration 0021;
// docs/decisions/0061-ops-editable-inputs.md).
//
// `served` decides whether a visit is booked at a pincode at all, on the site
// or in the app; a pincode we do not hold is not served. A client at one we do
// not serve is offered the waitlist instead. `launched_at`
// is the day a technician started coming, and it is a promise: a referral
// invite held for that area lapses twelve months from it, and the waitlist
// alert goes out against it (ADR 0048). So it is dated and `served` is not.
//
// Most rows are loaded from data/pincodes/ncr-pincodes.csv by
// scripts/ops/import-pincodes.ts, which is where a pincode's city and first name
// for its area come from. Ops change the two columns that are theirs, and may
// give the area a better name. They may also add a pincode the file does not
// hold, in one of our cities, which starts unserved; nobody removes one.
//
// Serving a pincode here is a launch, as marking it live on the waitlist is:
// whoever waits there and asked to be told is told, once
// (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { deletablePincodes, pincodeDeletable } from "./pincode-delete.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { isLaunchInFuture } from "../../policy/launch.ts";
import { namedArea } from "./area-names.ts";
import { launchReadiness } from "./launch-readiness.ts";
import { outOfTrainingSql } from "../../policy/training.ts";
import { auditStatement, type AuditActor, type AuditEntry } from "../platform/audit.ts";
import { isActiveCity } from "../cities/cities.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";
import {
  launchPreview,
  launchStatements,
  writtenAlerts,
  waitingByPincode,
  type LaunchAlert,
  type LaunchedPincode,
} from "../booking/waitlist.ts";

/** A pincode we hold, and whether a technician works there. */
export interface Pincode {
  readonly pincode: string;
  /** Null until ops have named the area. */
  readonly area: string | null;
  readonly city: string;
  readonly served: number;
  /** When a technician started or starts coming; null where nobody has said. */
  readonly launched_at: string | null;
  /** India's date a paused pincode takes new clients again; null when it is not paused. */
  readonly paused_until: string | null;
}

/** The pincode as we hold it; null for one we do not. */
export function pincodeOf(db: D1Database, pin: string): Promise<Pincode | null> {
  return db
    .prepare(
      `SELECT pincode, ${namedArea("p")} AS area, city, served, launched_at, paused_until FROM serviceable_pincodes p
       WHERE pincode = ?1`,
    )
    .bind(pin)
    .first<Pincode>();
}

/**
 * Whether a pincode takes a new client on this India date: served, and not paused. A client we already come to books
 * there regardless; a pause holds back only new consultations (docs/decisions/0221-launches-scheduled-paused-and-checked.md).
 */
export const takesNewClientsOn = (pincode: Pincode | null, today: string): boolean =>
  pincode?.served === 1 && (pincode.paused_until === null || pincode.paused_until <= today);

/** Whether a pincode takes a new client today. */
export async function takesNewClients(db: D1Database, pin: string, now: Date): Promise<boolean> {
  return takesNewClientsOn(await pincodeOf(db, pin), indiaDate(now));
}

/** Whether a technician comes to this pincode. */
export async function isServed(db: D1Database, pin: string): Promise<boolean> {
  return (await pincodeOf(db, pin))?.served === 1;
}

/** A launch date as India's date. Stored as midnight in India, which is the evening before in UTC. */
const launchDateOf = (launchedAt: string | null): string | null =>
  launchedAt === null ? null : indiaDate(new Date(launchedAt));

/** A pincode we hold, as a launch reads it. */
export const launchedPincode = (held: Pincode): LaunchedPincode => ({
  pincode: held.pincode,
  served: held.served === 1,
  launchOn: launchDateOf(held.launched_at),
});

export interface AreaPincode {
  readonly pincode: string;
  readonly area: string;
  /** The names people know it by, beside its one area name (docs/decisions/0347-a-pincodes-neighbourhoods.md). */
  readonly neighbourhoods: string[];
  readonly city: string;
  readonly served: boolean;
  /** India's date it started or starts, or null where nobody has said. */
  readonly launch_on: string | null;
  /** How many are on its waitlist, and how many serving it would tell now. */
  readonly waiting: number;
  readonly to_alert: number;
  /** India's date a paused pincode takes new clients again; null when it is not paused. */
  readonly paused_until: string | null;
  /** Whether it may be deleted: we do not go there and nothing names it. */
  readonly deletable: boolean;
}

/** One pincode's two columns, as ops send them, and a new name for its area, or its neighbourhoods, if they gave them. */
interface AreaChange {
  readonly pincode: string;
  readonly served: boolean;
  readonly launch_on: string | null;
  readonly area?: string | undefined;
  readonly neighbourhoods?: readonly string[] | undefined;
}

type Row = {
  pincode: string;
  area: string;
  neighbourhoods: string;
  city: string;
  served: number;
  launched_at: string | null;
  paused_until: string | null;
};

/** Every pincode we hold, by city and then by pincode, as the console lists them. */
export async function serviceArea(db: D1Database): Promise<AreaPincode[]> {
  const { results } = await db
    .prepare(
      `SELECT pincode, area, neighbourhoods, city, served, launched_at, paused_until FROM serviceable_pincodes
       ORDER BY city, pincode`,
    )
    .all<Row>();
  const [waiting, deletable] = await Promise.all([waitingByPincode(db), deletablePincodes(db)]);
  return results.map((row) => ({
    pincode: row.pincode,
    area: row.area,
    neighbourhoods: JSON.parse(row.neighbourhoods) as string[],
    city: row.city,
    served: row.served === 1,
    launch_on: launchDateOf(row.launched_at),
    waiting: waiting.get(row.pincode)?.waiting ?? 0,
    to_alert: waiting.get(row.pincode)?.toAlert ?? 0,
    paused_until: row.paused_until,
    deletable: deletable.has(row.pincode),
  }));
}

/** Why a change cannot be made. */
type AreaRefusal =
  | { readonly kind: "unknown"; readonly pincodes: readonly string[] }
  | { readonly kind: "launch_in_future"; readonly pincodes: readonly string[] }
  | { readonly kind: "no_technician"; readonly pincodes: readonly string[] }
  | { readonly kind: "not_ready"; readonly pincodes: readonly string[] }
  | { readonly kind: "empty_area" };

/**
 * The pincodes among these in a city no active technician out of training works in. Served there, a pincode would
 * tell its waitlist and the site that we come, and offer nothing to book
 * (docs/decisions/0117-a-technician-takes-visits-in-their-own-city.md).
 */
export async function pincodesWithNoTechnician(
  db: D1Database,
  pincodes: readonly string[],
  today: string,
): Promise<string[]> {
  if (pincodes.length === 0) return [];
  const { results } = await db
    .prepare(
      `SELECT p.pincode FROM serviceable_pincodes p
       WHERE p.pincode IN (SELECT value FROM json_each(?1))
         AND NOT EXISTS (SELECT 1 FROM technicians t
                         WHERE t.active = 1 AND ${outOfTrainingSql("t", "?2")} AND t.city = p.city)`,
    )
    .bind(JSON.stringify(pincodes), today)
    .all<{ pincode: string }>();
  return results.map((row) => row.pincode);
}

interface AreaResult {
  /** The pincodes this actually altered: served, launch date or name. */
  readonly changed: readonly AreaChange[];
  readonly served: number;
  /** The launch alerts queued for the pincodes it began serving. */
  readonly alerts: readonly LaunchAlert[];
}

const servingChanged = (was: AreaPincode, change: AreaChange) =>
  was.served !== change.served || was.launch_on !== change.launch_on;

const renamed = (was: AreaPincode, change: AreaChange) => change.area !== undefined && change.area !== was.area;

const renamedNeighbourhoods = (was: AreaPincode, change: AreaChange) =>
  change.neighbourhoods !== undefined && JSON.stringify(change.neighbourhoods) !== JSON.stringify(was.neighbourhoods);

/** A change that would serve a pincode from a day still to come, which /book would take bookings for at once. */
function servesLater(was: AreaPincode, change: AreaChange, today: string): boolean {
  if (!change.served || change.launch_on === null || !servingChanged(was, change)) return false;
  return isLaunchInFuture(change.launch_on, today);
}

/** Why a change of the service area is refused before anything is written; null where it may go ahead. */
async function refusalOf(
  db: D1Database,
  input: {
    changes: readonly AreaChange[];
    held: ReadonlyMap<string, AreaPincode>;
    today: string;
    notReadyReason: string | null;
  },
): Promise<AreaRefusal | null> {
  const { changes, held, today } = input;
  const unknown = changes.filter((change) => !held.has(change.pincode)).map((change) => change.pincode);
  if (unknown.length > 0) return { kind: "unknown", pincodes: unknown };

  const later = changes.filter((change) => {
    const was = held.get(change.pincode);
    return was !== undefined && servesLater(was, change, today);
  });
  if (later.length > 0) return { kind: "launch_in_future", pincodes: later.map((change) => change.pincode) };

  const launching = changes.filter((change) => change.served && held.get(change.pincode)?.served === false);
  const unstaffed = await pincodesWithNoTechnician(
    db,
    launching.map((change) => change.pincode),
    today,
  );
  if (unstaffed.length > 0) return { kind: "no_technician", pincodes: unstaffed };
  if (input.notReadyReason !== null) return null;
  const notReady = await pincodesNotReady(
    db,
    launching.map((change) => held.get(change.pincode)),
    today,
  );
  return notReady.length > 0 ? { kind: "not_ready", pincodes: notReady } : null;
}

/**
 * The pincodes among these in a city not ready to launch: nobody there trained to fit, or no stockroom. Served there,
 * a pincode would be consulted in with nobody to fit. A missing GST registration is the console's to warn of, not a
 * reason to wait.
 */
export async function pincodesNotReady(
  db: D1Database,
  launching: readonly ({ readonly pincode: string; readonly city: string } | undefined)[],
  today: string,
): Promise<string[]> {
  const cities = [...new Set(launching.flatMap((pincode) => (pincode?.city ? [pincode.city] : [])))];
  const unready = new Set<string>();
  for (const city of cities) {
    const checks = await launchReadiness(db, { city, pincodes: [], today });
    if (checks.some((check) => (check.check === "fitters" || check.check === "stockroom") && !check.ready)) {
      unready.add(city);
    }
  }
  return launching.flatMap((pincode) => (pincode?.city && unready.has(pincode.city) ? [pincode.pincode] : []));
}

type NamingAction = "pincode.rename" | "pincode.neighbourhoods";

/** A pincode's area renamed, and its neighbourhoods changed, each audited with what it was. */
function namingStatements(
  db: D1Database,
  input: {
    readonly was: AreaPincode;
    readonly change: AreaChange;
    readonly entry: (action: NamingAction, pincode: string) => AuditEntry;
    readonly actorId: string;
    readonly now: Date;
  },
): D1PreparedStatement[] {
  const { was, change, entry, now } = input;
  const statements: D1PreparedStatement[] = [];
  if (change.area !== undefined && renamed(was, change)) {
    statements.push(
      auditStatement(
        db,
        { ...entry("pincode.rename", change.pincode), detail: { from: was.area, to: change.area } },
        now,
      ),
      db
        .prepare("UPDATE serviceable_pincodes SET area = ?2, area_named_by = ?3 WHERE pincode = ?1")
        .bind(change.pincode, change.area, input.actorId),
    );
  }
  if (change.neighbourhoods !== undefined && renamedNeighbourhoods(was, change)) {
    const detail = { from: was.neighbourhoods.join("; "), to: change.neighbourhoods.join("; ") };
    statements.push(
      auditStatement(db, { ...entry("pincode.neighbourhoods", change.pincode), detail }, now),
      db
        .prepare("UPDATE serviceable_pincodes SET neighbourhoods = ?2 WHERE pincode = ?1")
        .bind(change.pincode, JSON.stringify(change.neighbourhoods)),
    );
  }
  return statements;
}

/**
 * Sets `served` and `launch_on` on the pincodes named, and the area's name and
 * neighbourhoods where ops gave them, and nothing else. Every pincode altered gets its own
 * audit entry naming what it was and what it is, and the whole change goes in
 * one batch with them: a change that is not recorded does not happen (ADR 0031).
 *
 * A pincode it begins serving is launched in the same batch, as the waitlist's
 * launch does, from the date the row gives or today: the alerts are queued and
 * counted in a launch's own audit entry, so nobody who asked to be told is left
 * waiting by the screen ops used.
 *
 * Three refusals: a pincode we do not hold; one served from a day still to come;
 * and a change that would leave no served pincode at all, which would put every
 * client on the waitlist.
 */
export async function setServiceArea(
  db: D1Database,
  input: {
    readonly changes: readonly AreaChange[];
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
    /** Why an Admin serves a city not ready to launch; null holds the launch until it is. */
    readonly notReadyReason?: string | null;
  },
): Promise<AreaResult | AreaRefusal> {
  const { changes, actor, requestId, now } = input;
  const notReadyReason = input.notReadyReason ?? null;
  const today = indiaDate(now);
  const held = new Map((await serviceArea(db)).map((pincode) => [pincode.pincode, pincode]));

  const refused = await refusalOf(db, { changes, held, today, notReadyReason });
  if (refused !== null) return refused;

  const after = new Map(held);
  const pincodeSet = (was: AreaPincode, change: AreaChange, launchOn: string | null) =>
    setAudit({ db, entry: entry("pincode.set", change.pincode), was, change, launchOn, now, notReadyReason });

  for (const change of changes) {
    const was = held.get(change.pincode);
    if (was !== undefined) after.set(change.pincode, { ...was, served: change.served, launch_on: change.launch_on });
  }
  const served = [...after.values()].filter((pincode) => pincode.served).length;
  if (served === 0) return { kind: "empty_area" };

  const statements: D1PreparedStatement[] = [];
  const changed: AreaChange[] = [];
  const alerts: LaunchAlert[] = [];
  const entry = (
    action: "pincode.set" | "pincode.rename" | "pincode.neighbourhoods" | "pincode.launch",
    pincode: string,
  ) => ({
    surface: "ops" as const,
    actor,
    action,
    subject: { kind: "pincode", id: pincode },
    requestId,
  });

  for (const change of changes) {
    const was = held.get(change.pincode);
    if (
      was === undefined ||
      (!servingChanged(was, change) && !renamed(was, change) && !renamedNeighbourhoods(was, change))
    ) {
      continue;
    }
    changed.push(change);

    if (!was.served && change.served) {
      const launch = await launchStatements(db, {
        pincode: { pincode: was.pincode, served: was.served, launchOn: was.launch_on },
        launchDay: change.launch_on ?? today,
        audit: entry("pincode.launch", change.pincode),
        now,
        before: [...alerts],
      });
      alerts.push(...launch.alerts);
      statements.push(pincodeSet(was, change, launch.launchOn));
      statements.push(...launch.statements);
    } else if (servingChanged(was, change)) {
      statements.push(
        pincodeSet(was, change, change.launch_on),
        db.prepare("UPDATE serviceable_pincodes SET served = ?2, launched_at = ?3 WHERE pincode = ?1").bind(
          change.pincode,
          change.served ? 1 : 0,
          // Midnight in India on the day, as every other time in the database is an instant.
          change.launch_on === null ? null : indiaInstant(change.launch_on, "00:00").toISOString(),
        ),
      );
    }

    statements.push(...namingStatements(db, { was, change, entry, actorId: actor.id, now }));
  }

  if (statements.length > 0) await db.batch(statements);
  return { changed, served, alerts: await writtenAlerts(db, alerts) };
}

/** The audit entry of a pincode's served and launch date set: what they were, and what they are now. */
function setAudit({
  db,
  entry,
  was,
  change,
  launchOn,
  now,
  notReadyReason = null,
}: {
  db: D1Database;
  entry: AuditEntry;
  was: AreaPincode;
  change: AreaChange;
  launchOn: string | null;
  now: Date;
  /** An Admin's reason for serving a city not ready to launch, kept with the pincode it served. */
  notReadyReason?: string | null;
}): D1PreparedStatement {
  const detail = {
    served_from: was.served,
    served_to: change.served,
    launch_from: was.launch_on ?? "",
    launch_to: launchOn ?? "",
    ...(notReadyReason !== null && change.served && !was.served ? { not_ready_reason: notReadyReason } : {}),
  };
  return auditStatement(db, { ...entry, detail }, now);
}

/** A pincode ops add: its number, what messages call its area, and the city it is in. */
interface NewPincode {
  readonly pincode: string;
  readonly area: string;
  readonly city: string;
}

/** Why a pincode cannot be added: we hold it already, or its city is not one of ours. */
type AddRefusal = "held" | "unknown_city";

/**
 * Adds a pincode the reference file does not hold, unserved, with the name ops gave its area, in one batch with its
 * audit entry. Launching it is a step of its own, which says first who it would tell.
 */
export async function addPincode(
  db: D1Database,
  input: { readonly pincode: NewPincode; readonly actor: AuditActor; readonly requestId: string; readonly now: Date },
): Promise<AreaPincode | AddRefusal> {
  const { pincode, actor, requestId, now } = input;
  if ((await pincodeOf(db, pincode.pincode)) !== null) return "held";
  if (!(await isActiveCity(db, pincode.city))) return "unknown_city";

  await db.batch([
    db
      .prepare(
        `INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at, area_named_by)
         VALUES (?1, ?2, ?3, 0, NULL, ?4)`,
      )
      .bind(pincode.pincode, pincode.area, pincode.city, actor.id),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "pincode.add",
        subject: { kind: "pincode", id: pincode.pincode },
        requestId,
        detail: { city: pincode.city },
      },
      now,
    ),
  ]);
  const waiting = await launchPreview(db, pincode.pincode);
  return {
    ...pincode,
    neighbourhoods: [],
    served: false,
    launch_on: null,
    waiting: waiting.waiting,
    to_alert: waiting.alerts,
    paused_until: null,
    deletable: await pincodeDeletable(db, pincode.pincode),
  };
}

const UNCOVERED = "city_uncovered:";

/**
 * Each city with a pincode served and no active technician, told once until a technician works there again or it
 * is served no more: a technician switched off can leave a city live with nobody, and the site then shows every day
 * full. Asked at a switch-off or back on, and each morning for whatever else changed.
 */
export async function tellOfUncoveredCities(
  db: D1Database,
  deps: { readonly alertOnce: AlertOnce; readonly resolveAlert: ResolveAlert; readonly now: () => Date },
): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT p.city, COUNT(*) AS pincodes FROM serviceable_pincodes p
       WHERE p.served = 1 AND p.city NOT IN (SELECT t.city FROM technicians t
                                             WHERE t.active = 1 AND ${outOfTrainingSql("t", "?1")} AND t.city IS NOT NULL)
       GROUP BY p.city`,
    )
    .bind(indiaDate(deps.now()))
    .all<{ city: string; pincodes: number }>();
  for (const uncovered of results) {
    await deps.alertOnce({
      key: `${UNCOVERED}${uncovered.city}`,
      message: ALERT_WORDS.city_uncovered(uncovered),
      link: "/technicians",
    });
  }
  const still = new Set(results.map((row) => `${UNCOVERED}${row.city}`));
  const { results: open } = await db
    .prepare("SELECT key FROM alerts WHERE resolved_at IS NULL AND key >= ?1 AND key < ?2")
    .bind(UNCOVERED, `${UNCOVERED.slice(0, -1)};`)
    .all<{ key: string }>();
  for (const { key } of open) if (!still.has(key)) await deps.resolveAlert(key);
}
