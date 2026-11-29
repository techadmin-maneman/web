// The last national Admin, kept in the write itself (src/domain/ops/last-admin.ts): two admins who each passed the
// route's check before either wrote cannot both take the other's Admin, by role or by grant, by taking a role back,
// switching someone off, or taking them off the list.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { takeRole } from "../../../src/domain/ops/roles.ts";
import { deleteStaffMember, saveStaffMember } from "../../../src/domain/ops/staff.ts";
import { NATIONAL, type StaffEntry } from "../../../src/policy/access.ts";
import { markDatabase } from "../helpers.ts";
import { listStaff } from "./staff-fixtures.ts";

const ONE = "one@maneman.in";
const TWO = "two@maneman.in";
const NOW = new Date("2026-11-29T10:00:00.000Z");
const change = { actor: { kind: "staff", id: ONE } as const, requestId: "req", now: NOW };

const ADMIN: StaffEntry = { active: true, grants: [{ department: "admin", level: "manage", place: NATIONAL }] };

async function giveAdminRole(email: string): Promise<number> {
  const row = await env.DB.prepare(
    `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
     VALUES (?1, 'admin', 'national', NULL, ?1, ?2) RETURNING id`,
  )
    .bind(email, NOW.toISOString())
    .first<{ id: number }>();
  return row?.id ?? 0;
}

const held = (id: number, email: string) => ({
  id,
  email,
  role: "admin",
  place: NATIONAL,
  givenBy: email,
  givenAt: NOW.toISOString(),
});

const listed = async (email: string) =>
  (await env.DB.prepare("SELECT active FROM staff WHERE email = ?1").bind(email).first<{ active: number }>()) ?? null;

beforeEach(async () => {
  await markDatabase();
  await listStaff(ONE, ["admin:manage:national"]);
  await listStaff(TWO, ["admin:manage:national"]);
});

describe("the last national Admin, in the write", () => {
  it("keeps one Admin role when two are taken back at once", async () => {
    const [one, two] = [await giveAdminRole(ONE), await giveAdminRole(TWO)];
    expect(await takeRole(env.DB, { held: held(one, ONE), holderActive: true, ...change })).toBe(true);
    expect(await takeRole(env.DB, { held: held(two, TWO), holderActive: true, ...change })).toBe(false);
    const left = await env.DB.prepare("SELECT email FROM staff_roles WHERE role = 'admin'").all();
    expect(left.results).toEqual([{ email: TWO }]);
    const audits = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'staff.role_take'").first();
    expect(audits).toEqual({ n: 1 });
  });

  it("keeps one Admin by grant when two are switched off at once", async () => {
    const off = { active: false, grants: ADMIN.grants };
    expect(await saveStaffMember(env.DB, { email: ONE, entry: off, before: ADMIN, guard: ["grants"], ...change })).toBe(
      true,
    );
    expect(await saveStaffMember(env.DB, { email: TWO, entry: off, before: ADMIN, guard: ["grants"], ...change })).toBe(
      false,
    );
    expect(await listed(TWO)).toEqual({ active: 1 });
  });

  it("keeps one Admin when two are taken off the list at once, and changes nothing of the one kept", async () => {
    await giveAdminRole(ONE);
    await giveAdminRole(TWO);
    const guard = ["grants", "roles"] as const;
    expect(await deleteStaffMember(env.DB, { email: ONE, before: ADMIN, wasRoles: "", guard, ...change })).toBe(true);
    expect(await deleteStaffMember(env.DB, { email: TWO, before: ADMIN, wasRoles: "", guard, ...change })).toBe(false);
    expect(await listed(ONE)).toBeNull();
    expect(await listed(TWO)).toEqual({ active: 1 });
    const kept = await env.DB.prepare("SELECT COUNT(*) AS n FROM staff_roles WHERE email = ?1").bind(TWO).first();
    expect(kept).toEqual({ n: 1 });
  });

  it("writes a change that takes no Admin as before", async () => {
    const entry: StaffEntry = {
      active: true,
      grants: [...ADMIN.grants, { department: "growth", level: "view", place: NATIONAL }],
    };
    expect(await saveStaffMember(env.DB, { email: TWO, entry, before: ADMIN, ...change })).toBe(true);
  });

  it("takes back an inactive holder's Admin role, which keeps no one in, though no active person holds one", async () => {
    await listStaff("three@maneman.in", [], false);
    const three = await giveAdminRole("three@maneman.in");
    expect(await takeRole(env.DB, { held: held(three, "three@maneman.in"), holderActive: false, ...change })).toBe(
      true,
    );
  });
});
