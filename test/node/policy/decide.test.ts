// What decides a call (src/policy/decide.ts): grants until access switches to roles, then the roles held, by area. The
// table test holds every route to an area, so none is shut to everyone once roles decide.

import { describe, expect, it } from "vitest";
import { NATIONAL, type CallerAccess, type Place } from "../../../src/policy/access.ts";
import { ROUTES, routeNeed, SIGNED_IN, type RouteNeed } from "../../../src/policy/console-routes.ts";
import { meetsNeed, reached, routesOpen, runsAccess, seen, teamCaller } from "../../../src/policy/decide.ts";
import { BUILT_IN_ROLES, type BuiltInRole } from "../../../src/policy/roles.ts";

const ZONE_OF = new Map([
  ["Gurgaon", "NCR"],
  ["Delhi", "NCR"],
]);
const GURGAON: Place = { geography: "city", name: "Gurgaon" };

/** A person holding these built-in roles, once roles decide. */
function holding(...roles: readonly (readonly [BuiltInRole, Place])[]): CallerAccess {
  return {
    enforced: true,
    zoneOf: ZONE_OF,
    caller: { kind: "person", active: true, grants: [] },
    roles: roles.map(([role, place]) => ({ levels: BUILT_IN_ROLES[role].levels, place })),
  };
}

const DISPATCH_IN_PLACES: RouteNeed = { department: "operations", level: "act", area: "dispatch", ownPlaces: true };

describe("deciding by roles", () => {
  it("gives every route ROUTE_NEEDS lists an area, so a role can open each", () => {
    const without = ROUTES.filter((route) => {
      const need = routeNeed(route);
      return need !== SIGNED_IN && (need?.area === undefined || need.area.length === 0);
    });
    expect(without).toEqual([]);
  });

  it("opens every route to Admin given nationally, and none to a person with no role", () => {
    expect(routesOpen(holding(["admin", NATIONAL]))).toEqual(ROUTES);
    const nobody = { ...holding(), roles: [] };
    expect(routesOpen(nobody).every((route) => routeNeed(route) === SIGNED_IN)).toBe(true);
  });

  it("reaches a place's work from a role given there, and a national read only from a role given nationally", () => {
    const manager = holding(["city_manager", GURGAON]);
    expect(meetsNeed(manager, DISPATCH_IN_PLACES)).toBe(true);
    expect(meetsNeed(manager, { ...DISPATCH_IN_PLACES, ownPlaces: undefined })).toBe(false);
    expect(reached(manager, DISPATCH_IN_PLACES)).toEqual({ kind: "cities", cities: new Set(["Gurgaon"]) });
    expect(reached(holding(["dispatcher", NATIONAL]), DISPATCH_IN_PLACES)).toEqual({ kind: "everywhere" });
  });

  it("reaches a zone's cities through a role given at the zone", () => {
    const zone = holding(["zone_manager", { geography: "zone", name: "NCR" }]);
    expect(reached(zone, DISPATCH_IN_PLACES)).toEqual({ kind: "cities", cities: new Set(["Gurgaon", "Delhi"]) });
  });

  it("lets a service token read what anyone may, nationally, and change nothing", () => {
    const token: CallerAccess = { ...holding(), caller: { kind: "service", allowed: true } };
    expect(meetsNeed(token, { department: "operations", level: "view", area: "dispatch" })).toBe(true);
    expect(meetsNeed(token, DISPATCH_IN_PLACES)).toBe(false);
  });

  it("narrows nothing while the Staff list is not enforced", () => {
    const manager = { ...holding(["city_manager", GURGAON]), enforced: false };
    expect(reached(manager, DISPATCH_IN_PLACES)).toEqual({ kind: "everywhere" });
    expect(seen(manager)).toEqual({ kind: "everywhere" });
  });

  it("runs access from Settings · Team MANAGE given nationally, and reads the Staff list's rules from it", () => {
    expect(runsAccess(holding(["admin", NATIONAL]))).toBe(true);
    expect(runsAccess(holding(["city_manager", GURGAON], ["finance", NATIONAL]))).toBe(false);
    const team = teamCaller(holding(["admin", NATIONAL], ["viewer", GURGAON]));
    expect(team.kind === "person" ? team.grants : []).toEqual([
      { department: "admin", level: "manage", place: NATIONAL },
    ]);
  });

  it("decides by grants until roles are held", () => {
    const granted: CallerAccess = {
      enforced: true,
      zoneOf: ZONE_OF,
      caller: { kind: "person", active: true, grants: [{ department: "operations", level: "act", place: GURGAON }] },
    };
    expect(meetsNeed(granted, DISPATCH_IN_PLACES)).toBe(true);
    expect(reached(granted, DISPATCH_IN_PLACES)).toEqual({ kind: "cities", cities: new Set(["Gurgaon"]) });
  });
});
