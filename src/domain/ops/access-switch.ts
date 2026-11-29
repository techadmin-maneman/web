// The switch from grants to roles (docs/decisions/0337-the-switch.md). Use roles gives the roles the admin confirmed,
// makes roles decide and turns access control on, in one batch; for a week after, grants may decide again, with access
// control left on. Each is audited with what it changed.

import type { Place } from "../../policy/access.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";

/** How long after the switch grants may decide again; after it, grants are dropped. */
export const UNDO_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

interface Change {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/** A role given at the switch. */
export interface Given {
  readonly email: string;
  readonly role: string;
  readonly place: Place;
}

/** What decides, and since when roles have. */
export interface AccessModel {
  readonly model: "grants" | "roles";
  readonly rolesSince: string | null;
  readonly enforced: boolean;
}

export async function accessModel(db: D1Database): Promise<AccessModel> {
  const row = await db
    .prepare("SELECT model, roles_since, enforced FROM staff_access_mode WHERE id = 1")
    .first<{ model: string; roles_since: string | null; enforced: number }>();
  return {
    model: row?.model === "roles" ? "roles" : "grants",
    rolesSince: row?.roles_since ?? null,
    enforced: row?.enforced === 1,
  };
}

/** Whether grants may still decide again: within UNDO_DAYS of the switch. */
export const mayUndo = (rolesSince: string | null, now: Date): boolean =>
  rolesSince !== null && now.getTime() - Date.parse(rolesSince) < UNDO_DAYS * DAY_MS;

const placeName = (place: Place): string | null => (place.geography === "national" ? null : place.name);

/** "viewer:national;city_manager:city:Gurgaon", by person: what the switch gave. */
const givenCode = (given: readonly Given[]): string =>
  given
    .map((each) =>
      [each.email, each.role, each.place.geography, placeName(each.place)].filter((part) => part !== null).join(":"),
    )
    .join(";");

/** Roles take over: each confirmed role given (one already held is kept), roles decide, and access control is on. */
export async function useRoles(db: D1Database, input: Change & { readonly give: readonly Given[] }): Promise<void> {
  const { give, actor, requestId, now } = input;
  const at = now.toISOString();
  const before = await accessModel(db);
  await db.batch([
    ...give.map((each) =>
      db
        .prepare(
          `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT DO NOTHING`,
        )
        .bind(each.email, each.role, each.place.geography, placeName(each.place), actor.id, at),
    ),
    db
      .prepare(
        `UPDATE staff_access_mode SET model = 'roles', roles_since = ?1, enforced = 1, set_by = ?2, set_at = ?1
         WHERE id = 1`,
      )
      .bind(at, actor.id),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "access.roles_use",
        requestId,
        detail: { gave: givenCode(give), was_enforced: before.enforced },
      },
      now,
    ),
  ]);
}

/** Grants decide again, within the week after the switch; access control stays on, and the roles stay held. */
export async function useGrants(db: D1Database, input: Change & { readonly rolesSince: string }): Promise<void> {
  const { actor, requestId, now } = input;
  await db.batch([
    db
      .prepare(
        "UPDATE staff_access_mode SET model = 'grants', roles_since = NULL, set_by = ?1, set_at = ?2 WHERE id = 1",
      )
      .bind(actor.id, now.toISOString()),
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "access.roles_back",
        requestId,
        detail: { roles_since: input.rolesSince },
      },
      now,
    ),
  ]);
}
