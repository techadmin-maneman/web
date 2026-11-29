// Roles (src/policy/roles.ts): the built-in roles as the design's table has them, money kept to the roles that need it,
// and what a person's roles give together, at the places they are given.

import { describe, expect, it } from "vitest";
import { NATIONAL, type Place } from "../../../src/policy/access.ts";
import { AREAS } from "../../../src/policy/areas.ts";
import { BUILT_IN_ROLES, rolesAllow, type HeldRole } from "../../../src/policy/roles.ts";

const zoneOf = new Map([
  ["Gurgaon", "NCR"],
  ["Delhi", "NCR"],
]);
const gurgaon: Place = { geography: "city", name: "Gurgaon" };
const delhi: Place = { geography: "city", name: "Delhi" };
const ncr: Place = { geography: "zone", name: "NCR" };
const role = (key: keyof typeof BUILT_IN_ROLES, place: Place): HeldRole => ({
  levels: BUILT_IN_ROLES[key].levels,
  place,
});

describe("the built-in roles", () => {
  it("keep money to Finance, the City and Zone managers, and Admin", () => {
    const withMoney = Object.entries(BUILT_IN_ROLES)
      .filter(([, each]) => "money" in each.levels)
      .map(([key]) => key);
    expect(withMoney.sort()).toEqual(["admin", "city_manager", "finance", "zone_manager"]);
  });

  it("give Admin every area at manage, and a Viewer nothing above view", () => {
    expect(AREAS.every((area) => BUILT_IN_ROLES.admin.levels[area] === "manage")).toBe(true);
    expect(new Set(Object.values(BUILT_IN_ROLES.viewer.levels as Record<string, string>))).toEqual(new Set(["view"]));
  });

  it("let a Care agent act on clients and Care, and see dispatch, and nothing else", () => {
    expect(BUILT_IN_ROLES.care_agent.levels).toEqual({ dispatch: "view", clients_care: "act" });
  });
});

describe("what a person's roles allow", () => {
  it("is what any one of them gives, at the highest level any gives", () => {
    const roles = [role("care_agent", NATIONAL), role("dispatcher", gurgaon)];
    expect(rolesAllow(roles, { area: "clients_care", level: "act", where: NATIONAL, zoneOf })).toBe(true);
    expect(rolesAllow(roles, { area: "dispatch", level: "act", where: gurgaon, zoneOf })).toBe(true);
    expect(rolesAllow(roles, { area: "dispatch", level: "act", where: delhi, zoneOf })).toBe(false);
    expect(rolesAllow(roles, { area: "money", level: "view", where: gurgaon, zoneOf })).toBe(false);
  });

  it("reaches a city's place from the city, the zone it is in, or nationally", () => {
    expect(
      rolesAllow([role("city_manager", gurgaon)], { area: "money", level: "manage", where: gurgaon, zoneOf }),
    ).toBe(true);
    expect(rolesAllow([role("city_manager", gurgaon)], { area: "money", level: "view", where: delhi, zoneOf })).toBe(
      false,
    );
    expect(rolesAllow([role("zone_manager", ncr)], { area: "money", level: "manage", where: delhi, zoneOf })).toBe(
      true,
    );
    expect(rolesAllow([role("city_manager", gurgaon)], { area: "money", level: "view", where: NATIONAL, zoneOf })).toBe(
      false,
    );
  });

  it("asks only for the area and level anywhere, for a route that keeps to the person's own places", () => {
    const roles = [role("city_manager", gurgaon)];
    expect(rolesAllow(roles, { area: "dispatch", level: "manage", where: "anywhere", zoneOf })).toBe(true);
    expect(rolesAllow(roles, { area: "settings_team", level: "view", where: "anywhere", zoneOf })).toBe(false);
  });

  it("reaches an area with no place of its own only from a role given nationally", () => {
    expect(rolesAllow([role("finance", gurgaon)], { area: "reports", level: "view", where: "anywhere", zoneOf })).toBe(
      false,
    );
    expect(rolesAllow([role("finance", NATIONAL)], { area: "reports", level: "view", where: "anywhere", zoneOf })).toBe(
      true,
    );
  });
});
