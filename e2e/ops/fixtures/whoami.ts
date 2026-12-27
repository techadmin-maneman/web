// Who is signed in, as a laptop's console has it: no Access in front, the Staff list not enforced, so every call goes
// ahead; and the cities served, which the header's picker offers (ADR 0225). A spec names the cities it needs.

import type { Page } from "@playwright/test";
import { NATIONAL, type Department, type Level } from "../../../src/policy/access.ts";
import { ROUTE_NEEDS } from "../../../src/policy/console-routes.ts";
import { DEPARTMENT_AREAS, routesOpen, routesOpenForLeads } from "../../../src/policy/decide.ts";
import { BUILT_IN_ROLES, type BuiltInRole } from "../../../src/policy/roles.ts";
import { shell } from "../../../apps/ops/src/content.ts";
import { json, type Answer, type OpsReply } from "../answer.ts";

export const signedInLocally = (cities: readonly string[]): Answer =>
  json({
    signed_in_as: "ops@localhost",
    sign_out: null,
    staff: {
      enforced: false,
      listed: false,
      roles: [],
      may_call: Object.keys(ROUTE_NEEDS),
    },
    cities: [...cities],
    every_city: true,
  } satisfies OpsReply<"/api/whoami">);

/** Someone who may make every call but those named. */
export const allBut = (refused: (call: string) => boolean): Answer =>
  json({
    signed_in_as: "ops@localhost",
    sign_out: null,
    staff: {
      enforced: true,
      listed: true,
      roles: rolesOf([{ department: "operations", level: "manage", geography: "national", place: null }]),
      may_call: Object.keys(ROUTE_NEEDS).filter((call) => !refused(call)),
    },
    cities: ["Gurgaon", "Delhi"],
    every_city: true,
  } satisfies OpsReply<"/api/whoami">);

/** Someone holding one of the built-in roles, everywhere or in one city, and what the API says they may do. */
export function holding(role: BuiltInRole, city: string | null = null): Answer {
  const { levels } = BUILT_IN_ROLES[role];
  const access = {
    enforced: true,
    caller: { kind: "person", active: true },
    zoneOf: new Map<string, string>(),
    roles: [{ levels, place: city === null ? NATIONAL : ({ geography: "city", name: city } as const) }],
  } as const;
  const forLeads = routesOpenForLeads(access);
  return json({
    signed_in_as: "neha@maneman.test",
    sign_out: null,
    staff: {
      enforced: true,
      listed: true,
      roles: [{ levels, geography: city === null ? "national" : "city", place: city }],
      may_call: routesOpen(access),
      ...(forLeads.length === 0 ? {} : { may_call_for_leads: forLeads }),
    },
    cities: city === null ? ["Gurgaon", "Delhi", "Noida"] : [city],
    every_city: city === null,
  } satisfies OpsReply<"/api/whoami">);
}

/** Narrows the console to a city with the header's picker, as a person does. */
export async function chooseCity(page: Page, city: string): Promise<void> {
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: new RegExp(`^${shell.city.name}: `) }).click();
  await header.getByRole("option", { name: city, exact: true }).click();
}

type Roles = OpsReply<"/api/whoami">["staff"]["roles"];

/**
 * The roles whoami names for what a spec gives someone: a department at a level and a place, as a role over that
 * department's areas (DEPARTMENT_AREAS); Admin MANAGE given nationally is the built-in Admin.
 */
export function rolesOf(
  given: readonly {
    readonly department: Department;
    readonly level: Level;
    readonly geography: "national" | "zone" | "city";
    readonly place: string | null;
  }[],
): Roles {
  return given.map(({ department, level, geography, place }) => ({
    levels:
      department === "admin" && level === "manage" && geography === "national"
        ? BUILT_IN_ROLES.admin.levels
        : Object.fromEntries(DEPARTMENT_AREAS[department].map((area) => [area, level])),
    geography,
    place,
  }));
}
