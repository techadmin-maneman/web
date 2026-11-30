// The last national Admin, kept in the write itself (src/domain/ops/last-admin.ts): two admins who each passed the
// route's check before either wrote cannot both take the other's Admin, by taking a role back, switching someone off,
// or taking them off the list; and whether the holder is active is read in the write, not before it.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { takeRole } from "../../../src/domain/ops/roles.ts";
import { deleteStaffMember, saveStaffMember } from "../../../src/domain/ops/staff.ts";
import { NATIONAL } from "../../../src/policy/access.ts";
import { markDatabase } from "../helpers.ts";
import { listStaff } from "./staff-fixtures.ts";

const ONE = "one@maneman.in";
const TWO = "two@maneman.in";
const THREE = "three@maneman.in";
const NOW = new Date("2026-11-29T10:00:00.000Z");
const change = { actor: { kind: "staff", id: ONE } as const, requestId: "req", now: NOW };

/** The Admin role a person holds, as the roles book reads it. */
async function adminHeld(email: string) {
  const row = await env.DB.prepare("SELECT id FROM staff_roles WHERE email = ?1 AND role = 'admin'")
    .bind(email)
    .first<{ id: number }>();
  return { id: row?.id ?? 0, email, role: "admin", place: NATIONAL, givenBy: email, givenAt: NOW.toISOString() };
}

const switchOff = (email: string) =>
  saveStaffMember(env.DB, {
    email,
    active: false,
    before: { active: true },
    firstRole: null,
    guarded: true,
    ...change,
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
    const [one, two] = [await adminHeld(ONE), await adminHeld(TWO)];
    expect(await takeRole(env.DB, { held: one, ...change })).toBe(true);
    expect(await takeRole(env.DB, { held: two, ...change })).toBe(false);
    const left = await env.DB.prepare("SELECT email FROM staff_roles WHERE role = 'admin'").all();
    expect(left.results).toEqual([{ email: TWO }]);
    const audits = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'staff.role_take'").first();
    expect(audits).toEqual({ n: 1 });
  });

  it("keeps one Admin when two are switched off at once", async () => {
    expect(await switchOff(ONE)).toBe(true);
    expect(await switchOff(TWO)).toBe(false);
    expect(await listed(TWO)).toEqual({ active: 1 });
  });

  it("keeps one Admin when two are taken off the list at once, and changes nothing of the one kept", async () => {
    expect(await deleteStaffMember(env.DB, { email: ONE, wasActive: true, wasRoles: "", ...change })).toBe(true);
    expect(await deleteStaffMember(env.DB, { email: TWO, wasActive: true, wasRoles: "", ...change })).toBe(false);
    expect(await listed(ONE)).toBeNull();
    expect(await listed(TWO)).toEqual({ active: 1 });
    const kept = await env.DB.prepare("SELECT COUNT(*) AS n FROM staff_roles WHERE email = ?1").bind(TWO).first();
    expect(kept).toEqual({ n: 1 });
  });

  it("writes a change that takes no Admin as before", async () => {
    await listStaff(THREE, [], false);
    const on = { active: true, before: { active: false }, firstRole: null, guarded: false, ...change };
    expect(await saveStaffMember(env.DB, { email: THREE, ...on })).toBe(true);
    expect(await listed(THREE)).toEqual({ active: 1 });
  });

  it("takes back an inactive holder's Admin role, which keeps no one in, though no active person holds one", async () => {
    await listStaff(THREE, ["admin:manage:national"], false);
    await switchOff(ONE);
    await env.DB.prepare("DELETE FROM staff_roles WHERE email = ?1").bind(TWO).run();
    expect(await takeRole(env.DB, { held: await adminHeld(THREE), ...change })).toBe(true);
  });

  it("takes an inactive Admin off the list though no active person holds Admin", async () => {
    await listStaff(THREE, ["admin:manage:national"], false);
    await switchOff(ONE);
    await env.DB.prepare("DELETE FROM staff_roles WHERE email = ?1").bind(TWO).run();
    expect(await deleteStaffMember(env.DB, { email: THREE, wasActive: false, wasRoles: "", ...change })).toBe(true);
    expect(await listed(THREE)).toBeNull();
  });

  it("keeps an Admin switched on since anyone looked, read in the write itself", async () => {
    await listStaff(THREE, ["admin:manage:national"], false);
    await env.DB.prepare("UPDATE staff SET active = 1 WHERE email = ?1").bind(THREE).run();
    expect(await takeRole(env.DB, { held: await adminHeld(ONE), ...change })).toBe(true);
    expect(await takeRole(env.DB, { held: await adminHeld(TWO), ...change })).toBe(true);
    expect(await takeRole(env.DB, { held: await adminHeld(THREE), ...change })).toBe(false);
  });
});
