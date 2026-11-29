// Roles (migrations/0242_roles.sql, docs/decisions/0335-roles.md): the business's own roles and their levels, and the
// roles each member of staff holds at a place. The built-in roles are src/policy/roles.ts's. Every change is audited
// in its own batch; who may make it is src/policy/role-edits.ts.

import { LEVELS, type Grant, type Level, type Place } from "../../policy/access.ts";
import { AREAS, type Area } from "../../policy/areas.ts";
import { BUILT_IN_ROLES, type BuiltInRole, type RoleLevels } from "../../policy/roles.ts";
import { isOneOf } from "../../lib/one-of.ts";
import { auditStatement, auditStatementWhen, type AuditActor } from "../platform/audit.ts";
import { guardOf, wentThrough } from "./last-admin.ts";
import { placeOf } from "./staff.ts";

/** One of the business's own roles. */
export interface CustomRole {
  readonly id: string;
  readonly name: string;
  readonly levels: RoleLevels;
}

/** A role a member of staff holds, at its place. */
export interface StaffRole {
  readonly id: number;
  readonly email: string;
  readonly role: string;
  readonly place: Place;
  readonly givenBy: string;
  readonly givenAt: string;
}

export interface RolesBook {
  readonly custom: readonly CustomRole[];
  readonly held: readonly StaffRole[];
  /** Whether grants or roles decide what each person may do. */
  readonly model: "grants" | "roles";
  /** When roles took over; null while grants decide. */
  readonly rolesSince: string | null;
}

interface Change {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

type LevelRow = { role_id: string; area: string; level: string };
type HeldRow = {
  id: number;
  email: string;
  role: string;
  geography: string;
  place: string | null;
  given_by: string;
  given_at: string;
};

const isArea = (value: string): value is Area => isOneOf(AREAS, value);
const isLevel = (value: string): value is Level => isOneOf(LEVELS, value);
export const isBuiltIn = (role: string): role is BuiltInRole => Object.hasOwn(BUILT_IN_ROLES, role);

export async function readRolesBook(db: D1Database): Promise<RolesBook> {
  const [roles, levels, held, mode] = await db.batch([
    db.prepare("SELECT id, name FROM roles ORDER BY name"),
    db.prepare("SELECT role_id, area, level FROM role_levels"),
    db.prepare(
      "SELECT id, email, role, geography, place, given_by, given_at FROM staff_roles ORDER BY email, given_at, id",
    ),
    db.prepare("SELECT model, roles_since FROM staff_access_mode WHERE id = 1"),
  ]);
  const levelRows = (levels?.results ?? []) as LevelRow[];
  const custom = ((roles?.results ?? []) as { id: string; name: string }[]).map((role) => ({
    id: role.id,
    name: role.name,
    levels: Object.fromEntries(
      levelRows
        .filter((row) => row.role_id === role.id && isArea(row.area) && isLevel(row.level))
        .map((row) => [row.area, row.level]),
    ),
  }));
  const heldRoles = ((held?.results ?? []) as HeldRow[]).flatMap((row) => {
    const place = placeOf(row.geography, row.place);
    return place === null
      ? []
      : [{ id: row.id, email: row.email, role: row.role, place, givenBy: row.given_by, givenAt: row.given_at }];
  });
  const row = ((mode?.results ?? []) as { model: string; roles_since: string | null }[])[0];
  const model = row?.model === "roles" ? "roles" : "grants";
  return { custom, held: heldRoles, model, rolesSince: row?.roles_since ?? null };
}

const placeName = (place: Place): string | null => (place.geography === "national" ? null : place.name);

/** A role's levels as the audit keeps them: "dispatch:manage;money:view". */
const levelsCode = (levels: RoleLevels): string =>
  Object.entries(levels)
    .map(([area, level]) => `${area}:${level}`)
    .join(";");

/** A place as the audit keeps it, as a grant's: "national", "zone:NCR", "city:Gurgaon". */
const placeCode = (place: Place): string =>
  place.geography === "national" ? "national" : `${place.geography}:${place.name}`;

/** Who held a role, as the audit keeps them: "asha@maneman.in@national;imran@maneman.in@city:Gurgaon". */
const holdersCode = (held: readonly StaffRole[]): string =>
  held.map((each) => `${each.email}@${placeCode(each.place)}`).join(";");

/** The roles a person held, as the audit keeps them: "viewer:national;city_manager:city:Gurgaon". */
export const rolesCode = (held: readonly StaffRole[]): string =>
  held.map((each) => `${each.role}:${placeCode(each.place)}`).join(";");
const levelRows = (db: D1Database, id: string, levels: RoleLevels) =>
  Object.entries(levels).map(([area, level]) =>
    db.prepare("INSERT INTO role_levels (role_id, area, level) VALUES (?1, ?2, ?3)").bind(id, area, level),
  );

/** One of the business's own roles added, named and with a level in each area it reaches. */
export async function addRole(
  db: D1Database,
  input: Change & { readonly id: string; readonly name: string; readonly levels: RoleLevels },
): Promise<void> {
  const { id, name, levels, actor, requestId, now } = input;
  await db.batch([
    db
      .prepare("INSERT INTO roles (id, name, created_by, created_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(id, name, actor.id, now.toISOString()),
    ...levelRows(db, id, levels),
    auditStatement(
      db,
      { surface: "ops", actor, action: "role.add", requestId, detail: { role: id, name, levels: levelsCode(levels) } },
      now,
    ),
  ]);
}

/** One of the business's own roles renamed and its levels replaced whole. */
export async function changeRole(
  db: D1Database,
  input: Change & { readonly was: CustomRole; readonly name: string; readonly levels: RoleLevels },
): Promise<void> {
  const { was, name, levels, actor, requestId, now } = input;
  const { id } = was;
  await db.batch([
    db
      .prepare("UPDATE roles SET name = ?2, changed_by = ?3, changed_at = ?4 WHERE id = ?1")
      .bind(id, name, actor.id, now.toISOString()),
    db.prepare("DELETE FROM role_levels WHERE role_id = ?1").bind(id),
    ...levelRows(db, id, levels),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "role.change",
        requestId,
        detail: { role: id, name, levels: levelsCode(levels), was_name: was.name, was_levels: levelsCode(was.levels) },
      },
      now,
    ),
  ]);
}

/** One of the business's own roles deleted: taken back from everyone who holds it first, then its levels. */
export async function deleteRole(
  db: D1Database,
  input: Change & { readonly role: CustomRole; readonly holders: readonly StaffRole[] },
) {
  const { role, holders, actor, requestId, now } = input;
  const { id } = role;
  await db.batch([
    db.prepare("DELETE FROM staff_roles WHERE role = ?1").bind(id),
    db.prepare("DELETE FROM role_levels WHERE role_id = ?1").bind(id),
    db.prepare("DELETE FROM roles WHERE id = ?1").bind(id),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "role.delete",
        requestId,
        detail: { role: id, name: role.name, levels: levelsCode(role.levels), held: holdersCode(holders) },
      },
      now,
    ),
  ]);
}

/** A role given to a member of staff at a place; one they hold there already is left as it is. */
export async function giveRole(
  db: D1Database,
  input: Change & { readonly email: string; readonly role: string; readonly place: Place },
): Promise<void> {
  const { email, role, place, actor, requestId, now } = input;
  await db.batch([
    db
      .prepare(
        `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT DO NOTHING`,
      )
      .bind(email, role, place.geography, placeName(place), actor.id, now.toISOString()),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "staff.role_give",
        subject: { kind: "staff", id: email },
        requestId,
        detail: { role, place: placeName(place) ?? "national" },
      },
      now,
    ),
  ]);
}

/**
 * A role taken back, and audited. Taking a national Admin role is written only while another active person holds one
 * (./last-admin.ts); false where it was not.
 */
export async function takeRole(
  db: D1Database,
  input: Change & { readonly held: StaffRole; readonly holderActive: boolean },
): Promise<boolean> {
  const { held, actor, requestId, now } = input;
  const admin = held.role === "admin" && held.place.geography === "national" && input.holderActive;
  const by = admin ? (["roles"] as const) : [];
  const entry = {
    surface: "ops",
    actor,
    action: "staff.role_take",
    subject: { kind: "staff", id: held.email },
    requestId,
    detail: { role: held.role, place: placeName(held.place) ?? "national" },
  } as const;
  const results = await db.batch([
    db.prepare(`DELETE FROM staff_roles WHERE id = ?1 AND ${guardOf("?2", by)} AND ?2 = ?2`).bind(held.id, held.email),
    auditStatementWhen(db, entry, now, { sql: `${guardOf("?10", by)} AND ?11 = ?11`, binds: [held.email, held.id] }),
    db.prepare(`SELECT (${guardOf("?1", by)} AND ?2 = ?2) AS kept`).bind(held.email, held.id),
  ]);
  return wentThrough(results);
}

/**
 * The built-in roles nearest a grant, for the switch from grants, each to be confirmed there. A role that holds Money
 * is proposed only where the grant held it, or where a City or Zone manager's own place is the grant's.
 */
function nearestRoles(grant: Grant): readonly { readonly role: BuiltInRole; readonly place: Place }[] {
  const at = (role: BuiltInRole) => ({ role, place: grant.place });
  const { department, level, place } = grant;
  if (level === "view") return [at("viewer")];
  if (department === "customer_care") return [at(level === "act" ? "care_agent" : "care_manager")];
  if (department === "finance") return [at("finance")];
  if (department === "growth") return [at("growth")];
  const managesPlace = level === "manage" && place.geography !== "national";
  if (department === "admin" && level === "manage" && place.geography === "national") return [at("admin")];
  if (managesPlace) return [at(place.geography === "zone" ? "zone_manager" : "city_manager")];
  // Operations ACT anywhere, Operations MANAGE nationally, or Admin short of MANAGE: the field and the stock, at
  // the grant's place, without Money.
  return [at("dispatcher"), at("supply_chain")];
}

/** The roles proposed for a person's grants, each to be confirmed at the switch, once each at a place. */
export function proposedRoles(grants: readonly Grant[]): { readonly role: BuiltInRole; readonly place: Place }[] {
  const seen = new Set<string>();
  return grants.flatMap(nearestRoles).filter(({ role, place }) => {
    const key = `${role}@${place.geography}:${placeName(place) ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
