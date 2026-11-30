// The Staff list as a test sets it up (migrations/0069_staff_and_access.sql, 0242_roles.sql): people and the roles they
// hold, service tokens, and the switch. Every address and ID is made up.

import { env } from "cloudflare:workers";
import type { App } from "../../../src/http/context.ts";
import { DEPARTMENTS, type Department } from "../../../src/policy/access.ts";
import { AREAS, type Area } from "../../../src/policy/areas.ts";
import { DEPARTMENT_AREAS } from "../../../src/policy/decide.ts";
import type { AccessIdentity } from "../../../src/providers/cloudflare-access.ts";
import { appFor, fakeDependencies, NOW } from "../helpers.ts";

/**
 * What a test gives someone, "finance:view:city:Delhi": a role over one department's areas (DEPARTMENT_AREAS), or over
 * one area ("reports:view:national"), at a level, given at a place. "admin:manage:national" is the built-in Admin role,
 * given nationally.
 */
export type GrantCode = `${string}:${string}:${string}`;

/** The ops console, called as this identity, as Access would name it. */
export function opsAs(identity: AccessIdentity): App {
  const access = { verify: () => Promise.resolve({ ok: true as const, identity }) };
  return appFor("local", fakeDependencies({ access }), {}, "ops");
}

export const person = (email: string): AccessIdentity => ({ kind: "staff", email });
export const token = (clientId: string): AccessIdentity => ({ kind: "service", clientId });

const isDepartment = (value: string): value is Department => DEPARTMENTS.some((each) => each === value);
const isArea = (value: string): value is Area => AREAS.some((each) => each === value);

/** The areas a code's first part names: a department's, or one area's own. */
function areasOf(name: string): readonly Area[] {
  if (isDepartment(name)) return DEPARTMENT_AREAS[name];
  if (isArea(name)) return [name];
  throw new Error(`no department or area ${name}`);
}

/**
 * The role a code gives, made once: the built-in Admin for "admin:manage" given nationally, the only place it is given;
 * else one over the code's areas.
 */
async function roleOf(name: string, level: string, geography: string | undefined): Promise<string> {
  if (name === "admin" && level === "manage" && geography === "national") return "admin";
  const id = `test-${name}-${level}`;
  const at = NOW.toISOString();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO roles (id, name, created_by, created_at) VALUES (?1, ?1, 'test', ?2) ON CONFLICT DO NOTHING",
    ).bind(id, at),
    ...areasOf(name).map((area) =>
      env.DB.prepare("INSERT INTO role_levels (role_id, area, level) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING").bind(
        id,
        area,
        level,
      ),
    ),
  ]);
  return id;
}

export async function listStaff(email: string, codes: readonly GrantCode[], active = true): Promise<void> {
  const at = NOW.toISOString();
  await env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, ?2, 'test', ?3)")
    .bind(email, active ? 1 : 0, at)
    .run();
  for (const code of codes) {
    const [name = "", level = "", geography, place = null] = code.split(":");
    await env.DB.prepare(
      `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
       VALUES (?1, ?2, ?3, ?4, 'test', ?5) ON CONFLICT DO NOTHING`,
    )
      .bind(email, await roleOf(name, level, geography), geography, place, at)
      .run();
  }
}

/** A built-in role given to someone listed: "care_agent", or "city_manager" at "city:Gurgaon". */
export async function holdRole(email: string, role: string, where = "national"): Promise<void> {
  const [geography = "national", place = null] = where.split(":");
  await env.DB.prepare(
    `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at) VALUES (?1, ?2, ?3, ?4, 'test', ?5)`,
  )
    .bind(email, role, geography, place, NOW.toISOString())
    .run();
}

export async function allowToken(clientId: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO staff_service_tokens (client_id, label, added_by, added_at) VALUES (?1, 'CI', 'test', ?2)",
  )
    .bind(clientId, NOW.toISOString())
    .run();
}

export async function enforce(): Promise<void> {
  await env.DB.prepare("UPDATE staff_access_mode SET enforced = 1 WHERE id = 1").run();
}

export const post = (app: App, path: string, body: unknown) =>
  Promise.resolve(
    app.request(
      `https://maneman.test${path}`,
      {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      env,
    ),
  );
