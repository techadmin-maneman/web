// Who may change roles (src/policy/role-edits.ts): Admin MANAGE over a role's place gives or takes it, a national Admin
// shapes the business's own, and the last Admin role held nationally by an active person stays.

import { describe, expect, it } from "vitest";
import { NATIONAL, type Caller, type Place } from "../../../src/policy/access.ts";
import { leavesNoNationalAdminRole, mayGiveRole, mayShapeRoles } from "../../../src/policy/role-edits.ts";

const zoneOf = new Map([["Gurgaon", "NCR"]]);
const gurgaon: Place = { geography: "city", name: "Gurgaon" };
const admin = (place: Place): Caller => ({
  kind: "person",
  active: true,
  grants: [{ department: "admin", level: "manage", place }],
});

describe("who may change roles", () => {
  it("gives a role where their Admin MANAGE reaches, and not beyond", () => {
    expect(mayGiveRole(admin(gurgaon), gurgaon, zoneOf)).toBe(true);
    expect(mayGiveRole(admin(gurgaon), NATIONAL, zoneOf)).toBe(false);
    expect(mayGiveRole({ kind: "service", allowed: true }, gurgaon, zoneOf)).toBe(false);
  });

  it("shapes the business's own roles only nationally", () => {
    expect(mayShapeRoles(admin(NATIONAL))).toBe(true);
    expect(mayShapeRoles(admin(gurgaon))).toBe(false);
  });
});

describe("the last Admin role held nationally", () => {
  const owner = { id: 1, email: "owner@maneman.in", role: "admin", place: NATIONAL };
  const second = { id: 2, email: "second@maneman.in", role: "admin", place: NATIONAL };
  const active = new Set(["owner@maneman.in", "second@maneman.in"]);

  it("stays, but one of two may go", () => {
    expect(leavesNoNationalAdminRole([owner], [owner], active)).toBe(true);
    expect(leavesNoNationalAdminRole([owner, second], [owner], active)).toBe(false);
  });

  it("counts only people still let in, and leaves a list with none yet to be built", () => {
    expect(leavesNoNationalAdminRole([owner, second], [owner], new Set(["owner@maneman.in"]))).toBe(true);
    const viewer = { id: 3, email: "owner@maneman.in", role: "viewer", place: NATIONAL };
    expect(leavesNoNationalAdminRole([viewer], [viewer], active)).toBe(false);
  });
});
