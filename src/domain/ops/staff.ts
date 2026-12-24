// The Staff list (migrations/0069_staff_and_access.sql): each member of staff by their Access e-mail and whether they
// are let in, the service tokens let in as before, the zones that group cities, and whether the console enforces the
// list yet. What each may do is the roles they hold (./roles.ts); who may change the list is src/policy/role-edits.ts.

import { LEVELS, NATIONAL, type CallerAccess, type Level, type Place, type ZoneOfCity } from "../../policy/access.ts";
import { AREAS, type Area } from "../../policy/areas.ts";
import { BUILT_IN_ROLES, type BuiltInRole, type HeldRole } from "../../policy/roles.ts";
import type { AccessIdentity } from "../../providers/cloudflare-access.ts";
import { leadsOfTheDeleted } from "../leads/lead-owners.ts";
import { auditStatement, auditStatementWhen, type AuditActor } from "../platform/audit.ts";
import { guardOf, wentThrough } from "./last-admin.ts";
import { isOneOf } from "../../lib/one-of.ts";

interface StaffMember {
  readonly email: string;
  /** What a test of a message or a call goes to (./staff-mobiles.ts). */
  readonly mobileE164: string | null;
  readonly active: boolean;
  readonly addedBy: string;
  readonly addedAt: string;
  readonly changedBy: string | null;
  readonly changedAt: string | null;
}

interface ServiceToken {
  readonly clientId: string;
  readonly label: string;
  readonly addedBy: string;
  readonly addedAt: string;
}

interface Zone {
  readonly name: string;
  readonly cities: readonly string[];
}

interface AccessMode {
  readonly enforced: boolean;
  readonly setBy: string | null;
  readonly setAt: string | null;
}

/** Everything the Staff page shows, before it is narrowed to what its viewer may see. */
export interface StaffBook {
  readonly mode: AccessMode;
  readonly people: readonly StaffMember[];
  readonly serviceTokens: readonly ServiceToken[];
  readonly zones: readonly Zone[];
  /** Every city a role may be given in, in the order the console lists cities. */
  readonly cities: readonly string[];
  readonly zoneOf: ZoneOfCity;
}

type ModeRow = { enforced: number; set_by: string | null; set_at: string | null };
type CityRow = { name: string; zone: string | null };

const isLevel = (value: string): value is Level => isOneOf(LEVELS, value);

export function placeOf(geography: string, place: string | null): Place | null {
  if (geography === "national") return NATIONAL;
  if (place === null) return null;
  if (geography === "zone" || geography === "city") return { geography, name: place };
  return null;
}

function zoneMap(rows: readonly CityRow[]): ZoneOfCity {
  const zoneOf = new Map<string, string>();
  for (const row of rows) if (row.zone !== null) zoneOf.set(row.name, row.zone);
  return zoneOf;
}

/** The switch as set; a database without its row is enforced, so a new environment starts with the list on. */
const modeOf = (row: ModeRow | undefined): AccessMode =>
  row === undefined
    ? { enforced: true, setBy: null, setAt: null }
    : { enforced: row.enforced === 1, setBy: row.set_by, setAt: row.set_at };

const MODE = "SELECT enforced, set_by, set_at FROM staff_access_mode WHERE id = 1";
const ZONED_CITIES = "SELECT name, zone FROM cities WHERE zone IS NOT NULL";

const PERSON_LISTED = "SELECT active FROM staff WHERE email = ?1";

/**
 * Who the caller is to the Staff list, with the switch, the zones and the roles they hold. A bootstrap admin
 * (STAFF_BOOTSTRAP_ADMINS) holds Admin nationally whatever the list says. On staging a listed service token may act as
 * one person on the list, with that person's roles and no more (`tokenActsAs`), never a bootstrap admin's. Every read
 * goes at once, the roles' among them, so the caller costs one round trip; side by side, not a batch: a route's first
 * batch is its own change, which tests that fail the database once it commits count on.
 */
export async function callerAccessOf(
  db: D1Database,
  identity: AccessIdentity,
  bootstrapAdmins: readonly string[] = [],
  tokenActsAs: string | null = null,
): Promise<CallerAccess> {
  const listed =
    identity.kind === "staff"
      ? db.prepare(PERSON_LISTED).bind(identity.email)
      : db.prepare("SELECT 1 AS active FROM staff_service_tokens WHERE client_id = ?1").bind(identity.clientId);
  const bootstrap = identity.kind === "staff" && bootstrapAdmins.includes(identity.email.toLowerCase());
  const actsAs = identity.kind === "service" ? tokenActsAs : null;
  // Whose roles to read: the person's, a token's stand-in's, or nobody's for a bootstrap admin.
  let rolesOf = actsAs;
  if (identity.kind === "staff") rolesOf = bootstrap ? null : identity.email;
  const [mode, cities, found, acting, roleRows] = await Promise.all([
    db.prepare(MODE).first<ModeRow>(),
    db.prepare(ZONED_CITIES).all<CityRow>(),
    listed.first<{ active: number }>(),
    actsAs === null ? null : db.prepare(PERSON_LISTED).bind(actsAs).first<{ active: number }>(),
    rolesOf === null ? null : db.prepare(PERSON_ROLES).bind(rolesOf).all<RoleRow>(),
  ]);
  const enforced = modeOf(mode ?? undefined).enforced;
  const zoneOf = zoneMap(cities.results);
  const roles = heldRoles(roleRows?.results ?? []);
  if (identity.kind === "service" && found !== null && actsAs !== null) {
    return { enforced, zoneOf, caller: { kind: "person", active: acting?.active === 1 }, roles };
  }
  if (identity.kind === "service") {
    return { enforced, zoneOf, caller: { kind: "service", allowed: found !== null }, roles: [] };
  }
  if (bootstrap) {
    return { enforced, zoneOf, caller: { kind: "person", active: true }, roles: [ADMIN_NATIONALLY] };
  }
  return { enforced, zoneOf, caller: { kind: "person", active: found?.active === 1 }, roles };
}

const PERSON_ROLES = `SELECT r.role, r.geography, r.place, l.area, l.level
  FROM staff_roles r LEFT JOIN role_levels l ON l.role_id = r.role WHERE r.email = ?1`;

type RoleRow = { role: string; geography: string; place: string | null; area: string | null; level: string | null };

/** Admin, given nationally: what a bootstrap admin holds. */
const ADMIN_NATIONALLY: HeldRole = { levels: BUILT_IN_ROLES.admin.levels, place: NATIONAL };

/** The roles a person's rows give, each with its levels: a built-in role's from the release, the business's own from rows. */
function heldRoles(results: readonly RoleRow[]): HeldRole[] {
  const holdings = new Map<string, { role: string; place: Place; levels: Partial<Record<Area, Level>> }>();
  for (const row of results) {
    const place = placeOf(row.geography, row.place);
    if (place === null) continue;
    const key = `${row.role}|${row.geography}|${row.place ?? ""}`;
    const held = holdings.get(key) ?? { role: row.role, place, levels: {} };
    if (row.area !== null && isOneOf(AREAS, row.area) && row.level !== null && isLevel(row.level)) {
      held.levels[row.area] = row.level;
    }
    holdings.set(key, held);
  }
  return [...holdings.values()].map((held) => ({
    place: held.place,
    levels: Object.hasOwn(BUILT_IN_ROLES, held.role) ? BUILT_IN_ROLES[held.role as BuiltInRole].levels : held.levels,
  }));
}

type StaffRow = {
  email: string;
  mobile_e164: string | null;
  active: number;
  added_by: string;
  added_at: string;
  changed_by: string | null;
  changed_at: string | null;
};
type TokenRow = { client_id: string; label: string; added_by: string; added_at: string };

function zonesOf(rows: readonly { name: string; city: string | null }[]): Zone[] {
  const zones = new Map<string, string[]>();
  for (const row of rows) {
    const cities = zones.get(row.name) ?? [];
    if (row.city !== null) cities.push(row.city);
    zones.set(row.name, cities);
  }
  return [...zones].map(([name, cities]) => ({ name, cities }));
}

export async function readStaffBook(db: D1Database): Promise<StaffBook> {
  const [mode, people, tokens, zones, cities, zoned] = await Promise.all([
    db.prepare(MODE).first<ModeRow>(),
    db
      .prepare(
        "SELECT email, mobile_e164, active, added_by, added_at, changed_by, changed_at FROM staff ORDER BY email",
      )
      .all<StaffRow>(),
    db
      .prepare("SELECT client_id, label, added_by, added_at FROM staff_service_tokens ORDER BY added_at, client_id")
      .all<TokenRow>(),
    db
      .prepare(
        `SELECT z.name, c.name AS city FROM zones z LEFT JOIN cities c ON c.zone = z.name AND c.active = 1
         ORDER BY z.sort, z.name, c.sort, c.name`,
      )
      .all<{ name: string; city: string | null }>(),
    db.prepare("SELECT name FROM cities WHERE active = 1 ORDER BY sort, name").all<{ name: string }>(),
    db.prepare(ZONED_CITIES).all<CityRow>(),
  ]);
  return {
    mode: modeOf(mode ?? undefined),
    people: people.results.map((row) => ({
      email: row.email,
      mobileE164: row.mobile_e164,
      active: row.active === 1,
      addedBy: row.added_by,
      addedAt: row.added_at,
      changedBy: row.changed_by,
      changedAt: row.changed_at,
    })),
    serviceTokens: tokens.results.map((row) => ({
      clientId: row.client_id,
      label: row.label,
      addedBy: row.added_by,
      addedAt: row.added_at,
    })),
    zones: zonesOf(zones.results),
    cities: cities.results.map((row) => row.name),
    zoneOf: zoneMap(zoned.results),
  };
}

interface Change {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/** The role a person is added with: a role and where it is given. */
export interface FirstRole {
  readonly role: string;
  readonly place: Place;
}

const placeCode = (place: Place): string =>
  place.geography === "national" ? "national" : `${place.geography}:${place.name}`;

/**
 * A member of staff added with their first role, or switched on or off, with its audit entry. Switching someone off is
 * written only while Admin stays held (./last-admin.ts, `guarded`); false where it was not.
 */
export async function saveStaffMember(
  db: D1Database,
  input: Change & {
    readonly email: string;
    readonly active: boolean;
    readonly before: { readonly active: boolean } | null;
    readonly firstRole: FirstRole | null;
    readonly guarded: boolean;
  },
): Promise<boolean> {
  const { email, active, before, firstRole, actor, requestId, now } = input;
  const guard = guardOf("?1", input.guarded);
  const at = now.toISOString();
  const given =
    firstRole === null
      ? []
      : [
          db
            .prepare(
              `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
               SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE ${guard} ON CONFLICT DO NOTHING`,
            )
            .bind(
              email,
              firstRole.role,
              firstRole.place.geography,
              firstRole.place.geography === "national" ? null : firstRole.place.name,
              actor.id,
              at,
            ),
        ];
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (email) DO UPDATE SET active = excluded.active, changed_by = ?3, changed_at = ?4 WHERE ${guard}`,
      )
      .bind(email, active ? 1 : 0, actor.id, at),
    ...given,
    auditStatementWhen(
      db,
      {
        surface: "ops",
        actor,
        action: "staff.set",
        subject: { kind: "staff", id: email },
        requestId,
        detail: {
          active,
          role: firstRole === null ? "" : `${firstRole.role}:${placeCode(firstRole.place)}`,
          was_listed: before !== null,
          was_active: before?.active ?? false,
        },
      },
      now,
      { sql: `${guardOf("?10", input.guarded)} AND ?10 = ?10`, binds: [email] },
    ),
    db.prepare(`SELECT (${guard} AND ?1 = ?1) AS kept`).bind(email),
  ]);
  return wentThrough(results);
}

/**
 * A member of staff taken off the list with their roles, with its audit entry, which keeps what they held. Written
 * only while Admin stays held (./last-admin.ts). What they did stays in the audit log under their e-mail.
 */
export async function deleteStaffMember(
  db: D1Database,
  input: Change & { readonly email: string; readonly wasActive: boolean; readonly wasRoles: string },
): Promise<boolean> {
  const { email, wasActive, wasRoles, actor, requestId, now } = input;
  const guard = guardOf("?1", true);
  const results = await db.batch([
    db.prepare(`DELETE FROM staff_roles WHERE email = ?1 AND ${guard}`).bind(email),
    db.prepare(`DELETE FROM staff_push_subscriptions WHERE email = ?1 AND ${guard}`).bind(email),
    db.prepare(`DELETE FROM staff WHERE email = ?1 AND ${guard}`).bind(email),
    auditStatementWhen(
      db,
      {
        surface: "ops",
        actor,
        action: "staff.delete",
        subject: { kind: "staff", id: email },
        requestId,
        detail: { was_active: wasActive, was_roles: wasRoles },
      },
      now,
      { sql: "NOT EXISTS (SELECT 1 FROM staff WHERE email = ?10)", binds: [email] },
    ),
    leadsOfTheDeleted(db, email, now.toISOString()),
    db.prepare("SELECT NOT EXISTS (SELECT 1 FROM staff WHERE email = ?1) AS kept").bind(email),
  ]);
  return wentThrough(results);
}

export async function setEnforced(db: D1Database, input: Change & { readonly enforced: boolean }): Promise<void> {
  const { enforced, actor, requestId, now } = input;
  await db.batch([
    db
      .prepare("UPDATE staff_access_mode SET enforced = ?1, set_by = ?2, set_at = ?3 WHERE id = 1")
      .bind(enforced ? 1 : 0, actor.id, now.toISOString()),
    auditStatement(db, { surface: "ops", actor, action: "staff.enforce", requestId, detail: { enforced } }, now),
  ]);
}

/** A service token let in as every caller was before the list; one already listed takes the new label. */
export async function addServiceToken(
  db: D1Database,
  input: Change & { readonly clientId: string; readonly label: string },
): Promise<void> {
  const { clientId, label, actor, requestId, now } = input;
  await db.batch([
    db
      .prepare(
        `INSERT INTO staff_service_tokens (client_id, label, added_by, added_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (client_id) DO UPDATE SET label = excluded.label`,
      )
      .bind(clientId, label, actor.id, now.toISOString()),
    auditStatement(
      db,
      { surface: "ops", actor, action: "staff.token_add", subject: { kind: "service_token", id: clientId }, requestId },
      now,
    ),
  ]);
}

/** False when no such token is listed. */
export async function removeServiceToken(
  db: D1Database,
  input: Change & { readonly clientId: string },
): Promise<boolean> {
  const { clientId, actor, requestId, now } = input;
  const label = await db
    .prepare("SELECT label FROM staff_service_tokens WHERE client_id = ?1")
    .bind(clientId)
    .first<string>("label");
  if (label === null) return false;
  await db.batch([
    db.prepare("DELETE FROM staff_service_tokens WHERE client_id = ?1").bind(clientId),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "staff.token_remove",
        subject: { kind: "service_token", id: clientId },
        requestId,
        detail: { name: label },
      },
      now,
    ),
  ]);
  return true;
}
