// Every ops route asks for a level in an area, beside its department (src/policy/console-routes.ts). A route the table
// does not list is refused once the Staff list is enforced, so a route added without a line here would be shut to
// everyone: this names it first. Who a route opens to is asked of the roles decision (src/policy/decide.ts), each person
// here given a department at a level and a place as the role over that department's areas (DEPARTMENT_AREAS).

import { describe, expect, it } from "vitest";
import opsDocument from "../../../docs/openapi-ops.json";
import {
  NATIONAL,
  type CallerAccess,
  type Department,
  type Level,
  type Place,
  type ZoneOfCity,
} from "../../../src/policy/access.ts";
import {
  needOf,
  routeNeed as needOfRoute,
  ROUTE_NEEDS,
  SIGNED_IN,
  TASK_DEPARTMENTS,
  taskNeed,
  type RouteNeed,
} from "../../../src/policy/console-routes.ts";
import { DEPARTMENT_AREAS, meetsNeed, routesOpen } from "../../../src/policy/decide.ts";

/** Someone given departments at a level and a place, or a service token. */
type Caller =
  | {
      readonly kind: "person";
      readonly active: boolean;
      readonly grants: readonly { department: Department; level: Level; place: Place }[];
    }
  | { readonly kind: "service"; readonly allowed: boolean };

/** The caller as the roles decision reads them: each department given as the role over its areas. */
function accessOf(caller: Caller, enforced: boolean, zoneOf: ZoneOfCity): CallerAccess {
  if (caller.kind === "service") return { enforced, zoneOf, caller, roles: [] };
  const roles = caller.grants.map(({ department, level, place }) => ({
    levels: Object.fromEntries(DEPARTMENT_AREAS[department].map((area) => [area, level])),
    place,
  }));
  return { enforced, zoneOf, caller: { kind: "person", active: caller.active }, roles };
}

const routesOpenTo = (caller: Caller, enforced: boolean, zoneOf: ZoneOfCity) =>
  routesOpen(accessOf(caller, enforced, zoneOf));
const callerMeetsNeed = (caller: Caller, need: RouteNeed, zoneOf: ZoneOfCity) =>
  meetsNeed(accessOf(caller, true, zoneOf), need);

const METHODS = ["get", "post", "put", "patch", "delete"];

const documented = Object.entries(opsDocument.paths as Record<string, Record<string, unknown>>).flatMap(
  ([path, operations]) =>
    Object.keys(operations)
      .filter((method) => METHODS.includes(method))
      .map((method) => `${method.toUpperCase()} ${path}`),
);

describe("what each ops route asks of its caller", () => {
  it("is set for every route the ops console's API has", () => {
    expect(documented.filter((route) => !(route in ROUTE_NEEDS))).toEqual([]);
  });

  it("names no route the API does not have", () => {
    expect(Object.keys(ROUTE_NEEDS).filter((route) => !documented.includes(route))).toEqual([]);
  });

  it("is found from Hono's path, whose placeholders begin with a colon", () => {
    // Each with the area roles ask it in (src/policy/route-areas.ts).
    expect(needOf("get", "/api/clients/:id/photos/:photo_id")).toEqual({
      department: "customer_care",
      level: "view",
      ownPlaces: true,
      area: "clients_care",
    });
    expect(needOf("POST", "/api/deletion-requests/:id/decision")).toEqual({
      department: "customer_care",
      level: "manage",
      ownPlaces: true,
      area: "clients_care",
    });
    expect(needOf("GET", "/api/*")).toBeUndefined();
    expect(needOf("GET", "/constructor")).toBeUndefined();
  });

  it("asks of HEAD what it asks of GET, since Hono answers HEAD with the GET route", () => {
    expect(needOf("HEAD", "/api/health")).toBe(SIGNED_IN);
    expect(needOf("HEAD", "/api/grievances")).toEqual({
      department: "customer_care",
      level: "view",
      ownPlaces: true,
      area: "clients_care",
    });
  });

  it("asks MANAGE of what gives money back, waives it, or sets prices, codes, settings, erasures and access", () => {
    const manage = Object.entries(ROUTE_NEEDS)
      .filter(([, need]) => typeof need === "object" && need.level === "manage")
      .map(([route]) => route);
    expect(manage).toEqual(
      expect.arrayContaining([
        "POST /api/clients/{id}/credits",
        "POST /api/prices",
        "POST /api/discount-codes",
        "POST /api/settings/{name}",
        "POST /api/deletion-requests/{id}/decision",
        "POST /api/staff",
        "POST /api/technicians",
        "POST /api/technicians/{id}/reactivate",
      ]),
    );
  });

  it("gives the price book to Finance, while changing a service stays Admin's", () => {
    expect(ROUTE_NEEDS["GET /api/services"]).toEqual({ department: "finance", level: "view", ownPlaces: true });
    expect(ROUTE_NEEDS["POST /api/services"]).toEqual({ department: "admin", level: "manage" });
  });
});

describe("the routes a caller's calls go ahead on", () => {
  const NO_ZONES = new Map<string, string>();
  /** The health check, who is signed in, and the console's own errors: open to anyone Access lets in. */
  const SIGNED_IN_ROUTES = ["GET /api/health", "GET /api/whoami", "POST /api/client-errors"];
  const financeInDelhi: Caller = {
    kind: "person",
    active: true,
    grants: [{ department: "finance", level: "manage", place: { geography: "city", name: "Delhi" } }],
  };
  const adminInDelhi: Caller = {
    kind: "person",
    active: true,
    grants: [{ department: "admin", level: "view", place: { geography: "city", name: "Delhi" } }],
  };

  it("are every route while the list is not enforced", () => {
    expect(routesOpenTo(financeInDelhi, false, NO_ZONES)).toEqual(Object.keys(ROUTE_NEEDS));
  });

  it("are, once enforced, only those a city's grant reaches: the ones that keep to the caller's places", () => {
    // Settings' reads that are the same everywhere, or kept to the caller's cities (docs/decisions/0337-the-switch.md).
    expect(routesOpenTo(adminInDelhi, true, NO_ZONES)).toEqual([
      ...SIGNED_IN_ROUTES,
      "GET /api/tasks",
      // Anyone who opens Tasks may write a task (docs/decisions/0302-tasks-written-by-hand.md).
      "POST /api/tasks",
      "GET /api/alerts",
      "GET /api/settings",
      "GET /api/cities",
      "GET /api/slot-times",
      "GET /api/blackouts",
      "GET /api/job-sheet",
      "GET /api/staff",
      "GET /api/roles",
    ]);
  });

  it("are, for Finance in one city, its cities' money and the codes and prices every place reads", () => {
    const routes = routesOpenTo(financeInDelhi, true, NO_ZONES);

    expect(routes).toEqual(
      expect.arrayContaining([
        "GET /api/tasks",
        "PUT /api/tasks/{group}/{id}/owner",
        "GET /api/alerts",
        "POST /api/alerts/{id}/resolve",
        "POST /api/alerts/{id}/send-again",
        "GET /api/payments",
        "GET /api/no-shows",
        "POST /api/no-shows/{id}/decision",
        "GET /api/no-shows/{id}/charge",
        "GET /api/no-shows/decided",
        "GET /api/no-shows/disputes",
        "POST /api/no-shows/disputes/{id}/ruling",
        "POST /api/clients/{id}/credits",
        "POST /api/visits/{id}/discount-code",
        "POST /api/visits/{id}/discount-code/remove",
        "GET /api/discount-codes",
        "GET /api/prices",
        "GET /api/services",
      ]),
    );
    expect(routes).not.toContain("POST /api/discount-codes");
    expect(routes).not.toContain("POST /api/prices");
  });

  it("are, for Customer Care in one city, every Customer Care route up to the level granted", () => {
    const careInDelhi: Caller = {
      kind: "person",
      active: true,
      grants: [{ department: "customer_care", level: "act", place: { geography: "city", name: "Delhi" } }],
    };
    const routes = routesOpenTo(careInDelhi, true, NO_ZONES);

    expect(routes).toEqual(
      expect.arrayContaining(["GET /api/grievances", "POST /api/clients/find", "POST /api/clients/{id}/address"]),
    );
    expect(routes).not.toContain("POST /api/deletion-requests/{id}/decision");
    expect(routes).toContain("GET /api/tasks");
  });

  it("are, for Operations in one city, every Operations route up to the level granted but the central store's", () => {
    const operationsInDelhi: Caller = {
      kind: "person",
      active: true,
      grants: [{ department: "operations", level: "act", place: { geography: "city", name: "Delhi" } }],
    };
    const routes = routesOpenTo(operationsInDelhi, true, NO_ZONES);

    expect(routes).toEqual(
      expect.arrayContaining([
        "GET /api/dispatch",
        "POST /api/dispatch/move",
        "GET /api/tasks",
        "POST /api/tasks/{group}/{id}/close",
        "POST /api/visits",
        "POST /api/technicians/{id}/leave",
        "GET /api/stock",
        "POST /api/stock/counts",
      ]),
    );
    expect(routes).not.toContain("POST /api/technicians");
    expect(routes).not.toContain("POST /api/stock/deliveries");
  });

  it("are, for Growth in one city, every Growth route up to the level granted, the service area read in its city", () => {
    const growthInDelhi: Caller = {
      kind: "person",
      active: true,
      grants: [{ department: "growth", level: "act", place: { geography: "city", name: "Delhi" } }],
    };
    const routes = routesOpenTo(growthInDelhi, true, NO_ZONES);

    expect(routes).toEqual(
      expect.arrayContaining([
        "GET /api/referrals/held",
        "POST /api/referrals/{id}/decision",
        "GET /api/referrers",
        "POST /api/clients/{id}/referral",
        "GET /api/waitlist",
      ]),
    );
    expect(routes).not.toContain("POST /api/pincodes/{pin}/launch");
    expect(routes).not.toContain("POST /api/pincodes");
    expect(routes).toContain("GET /api/service-area");
    expect(routes).not.toContain("POST /api/service-area");

    const managingInDelhi: Caller = {
      kind: "person",
      active: true,
      grants: [{ department: "growth", level: "manage", place: { geography: "city", name: "Delhi" } }],
    };
    const managing = routesOpenTo(managingInDelhi, true, NO_ZONES);
    expect(managing).toContain("POST /api/pincodes/{pin}/launch");
    expect(managing).toContain("POST /api/pincodes");
    expect(managing).not.toContain("POST /api/service-area");
  });

  it("are the reading routes for a service token on the list, and none but the signed-in ones for one not on it", () => {
    const listed = routesOpenTo({ kind: "service", allowed: true }, true, NO_ZONES);
    expect(listed).toEqual(expect.arrayContaining(["GET /api/prices", "GET /api/staff", ...SIGNED_IN_ROUTES]));
    expect(listed).not.toContain("POST /api/payments/{id}/refund");
    expect(listed).not.toContain("POST /api/prices");
    expect(listed).not.toContain("POST /api/staff");
    expect(routesOpenTo({ kind: "service", allowed: false }, true, NO_ZONES)).toEqual(SIGNED_IN_ROUTES);
  });
});

describe("Tasks, where each department sees the groups it decides", () => {
  const NO_ZONES = new Map<string, string>();
  const holding = (...grants: (readonly [Department, Level])[]): Caller => ({
    kind: "person",
    active: true,
    grants: grants.map(([department, level]) => ({ department, level, place: NATIONAL })),
  });
  const routeNeed = (route: string): RouteNeed => {
    const need = needOfRoute(route);
    if (need === undefined || need === SIGNED_IN) throw new Error(`${route} asks no department`);
    return need;
  };

  it("opens the board to View in any department, in any place", () => {
    const board = routeNeed("GET /api/tasks");
    expect(callerMeetsNeed(holding(["growth", "view"]), board, NO_ZONES)).toBe(true);
    expect(callerMeetsNeed(holding(), board, NO_ZONES)).toBe(false);
    const delhi: Caller = {
      kind: "person",
      active: true,
      grants: [{ department: "growth", level: "manage", place: { geography: "city", name: "Delhi" } }],
    };
    expect(callerMeetsNeed(delhi, board, NO_ZONES)).toBe(true);
  });

  it("gives each group to the department that decides it", () => {
    expect(TASK_DEPARTMENTS.untold_move).toBe("operations");
    expect(TASK_DEPARTMENTS.grievance).toBe("customer_care");
    expect(TASK_DEPARTMENTS.no_show_decision).toBe("finance");
    expect(TASK_DEPARTMENTS.no_show_dispute).toBe("finance");
    expect(TASK_DEPARTMENTS.referral_review).toBe("growth");
  });

  it("takes a task only with Act in the department that decides its group", () => {
    const care = holding(["customer_care", "act"], ["finance", "view"]);
    expect(callerMeetsNeed(care, routeNeed("PUT /api/tasks/{group}/{id}/owner"), NO_ZONES)).toBe(true);
    expect(callerMeetsNeed(care, taskNeed("grievance", "act"), NO_ZONES)).toBe(true);
    expect(callerMeetsNeed(care, taskNeed("no_show_decision", "act"), NO_ZONES)).toBe(false);
    expect(callerMeetsNeed(holding(["customer_care", "view"]), taskNeed("grievance", "act"), NO_ZONES)).toBe(false);
  });

  it("names the board among a Finance viewer's routes, but not taking a task of it", () => {
    const routes = routesOpenTo(holding(["finance", "view"]), true, NO_ZONES);
    expect(routes).toContain("GET /api/tasks");
    expect(routes).not.toContain("PUT /api/tasks/{group}/{id}/owner");
  });
});
