// Today's one home for a person, by their roles (apps/ops/src/today/homes.ts, ADR 0227, ADR 0238): everyone has one
// home, so there is no choice between them.

import { describe, expect, it } from "vitest";
import type { Whoami } from "../../../../../apps/ops/src/api.ts";
import { homeOf } from "../../../../../apps/ops/src/today/homes.ts";
import { BUILT_IN_ROLES, type BuiltInRole } from "../../../../../src/policy/roles.ts";

type Role = Whoami["staff"]["roles"][number];

const staff = (roles: Role[], enforced = true): Whoami["staff"] => ({
  enforced,
  listed: true,
  grants: [],
  model: "roles",
  roles,
  may_call: [],
});

/** A built-in role, given nationally or in a city. */
const role = (key: BuiltInRole, place: string | null = null): Role => ({
  levels: BUILT_IN_ROLES[key].levels,
  geography: place === null ? "national" : "city",
  place,
});

describe("the home Today opens for a person", () => {
  it("is Dispatch while the Staff list is not enforced, or for a person with no role", () => {
    expect(homeOf(staff([role("finance")], false))).toBe("dispatch");
    expect(homeOf(staff([]))).toBe("dispatch");
  });

  it("is Dispatch for a dispatcher, Care for Care and Finance for Finance, by the work they act on", () => {
    expect(homeOf(staff([role("dispatcher")]))).toBe("dispatch");
    expect(homeOf(staff([role("care_agent")]))).toBe("care");
    expect(homeOf(staff([role("care_manager")]))).toBe("care");
    expect(homeOf(staff([role("finance")]))).toBe("finance");
  });

  it("is the City head's for a person whose every role is in one city", () => {
    expect(homeOf(staff([role("city_manager", "Gurgaon"), role("finance", "Gurgaon")]))).toBe("city");
    expect(homeOf(staff([role("dispatcher", "Gurgaon"), role("dispatcher", "Delhi")]))).toBe("dispatch");
    expect(homeOf(staff([role("finance", "Gurgaon"), role("finance")]))).toBe("finance");
  });

  it("is Dispatch for Growth, a Viewer or an Admin", () => {
    expect(homeOf(staff([role("growth")]))).toBe("dispatch");
    expect(homeOf(staff([role("viewer")]))).toBe("dispatch");
    expect(homeOf(staff([role("admin")]))).toBe("dispatch");
  });
});
