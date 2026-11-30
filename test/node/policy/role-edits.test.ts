// Who may change the Staff list and roles (src/policy/role-edits.ts): Settings · Team MANAGE over a role's place gives
// or takes it, whoever runs access shapes the business's own, a viewer sees those holding a role where their Team VIEW
// reaches, and the last Admin role held nationally by an active person stays.

import { describe, expect, it } from "vitest";
import { NATIONAL, type CallerAccess, type Place } from "../../../src/policy/access.ts";
import { leavesNoNationalAdminRole, mayGiveRole, maySeeMember, mayShapeRoles } from "../../../src/policy/role-edits.ts";
import type { HeldRole } from "../../../src/policy/roles.ts";

const zoneOf = new Map([["Gurgaon", "NCR"]]);
const gurgaon: Place = { geography: "city", name: "Gurgaon" };
const mumbai: Place = { geography: "city", name: "Mumbai" };

const holding = (...roles: HeldRole[]): CallerAccess => ({
  enforced: true,
  caller: { kind: "person", active: true },
  zoneOf,
  roles,
});
const team = (level: "view" | "manage", place: Place): HeldRole => ({ levels: { settings_team: level }, place });

describe("who may change roles", () => {
  it("gives a role where their Team MANAGE reaches, and not beyond", () => {
    expect(mayGiveRole(holding(team("manage", gurgaon)), gurgaon)).toBe(true);
    expect(mayGiveRole(holding(team("manage", gurgaon)), NATIONAL)).toBe(false);
    expect(mayGiveRole(holding(team("view", NATIONAL)), gurgaon)).toBe(false);
    const service: CallerAccess = { ...holding(team("manage", NATIONAL)), caller: { kind: "service", allowed: true } };
    expect(mayGiveRole(service, gurgaon)).toBe(false);
  });

  it("shapes the business's own roles only with Team MANAGE given nationally", () => {
    expect(mayShapeRoles(holding(team("manage", NATIONAL)))).toBe(true);
    expect(mayShapeRoles(holding(team("manage", gurgaon)))).toBe(false);
  });

  it("sees those holding a role where Team VIEW reaches, and those holding none", () => {
    const viewer = holding(team("view", gurgaon));
    expect(maySeeMember(viewer, [gurgaon])).toBe(true);
    expect(maySeeMember(viewer, [mumbai])).toBe(false);
    expect(maySeeMember(viewer, [])).toBe(true);
    expect(maySeeMember(holding(), [])).toBe(false);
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
