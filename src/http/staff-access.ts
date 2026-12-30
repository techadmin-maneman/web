// The Staff list on every ops call. Each route asks for a level in an area (src/policy/console-routes.ts); the
// caller's roles answer it (src/policy/decide.ts). While the list is not enforced nothing is refused or narrowed, and
// what would have been refused is logged under the call's request ID, which its audit entry shares. A client is
// found by ID only within the caller's cities (clientInReach).

import type { Rows } from "../lib/rows.ts";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";
import { isLead } from "../domain/clients/leads.ts";
import { cityOf, type PlacedRecord } from "../domain/clients/places.ts";
import { callerAccessOf } from "../domain/ops/staff.ts";
import { reachesCity, type CallerAccess, type PlacesReached } from "../policy/access.ts";
import { needOf, SIGNED_IN, type RouteNeed } from "../policy/console-routes.ts";
import { meetsNeed, reached } from "../policy/decide.ts";
import { forALead } from "../policy/route-need.ts";
import type { AppEnv } from "./context.ts";
import { refuse } from "./errors.ts";
import { asksOfALead } from "./lead-asked.ts";

/** The caller as the Staff list sees them, read once per call. */
export async function callerAccess(c: Context<AppEnv>): Promise<CallerAccess> {
  const held = c.var.staffAccess;
  if (held !== undefined) return held;
  const identity = c.var.accessIdentity;
  if (identity === undefined) throw new Error("ops routes run after requireAccess");
  const { staffBootstrapAdmins, serviceTokenActsAs } = c.var.config.settings;
  const access = await callerAccessOf(c.env.DB, identity, staffBootstrapAdmins, serviceTokenActsAs);
  c.set("staffAccess", access);
  return access;
}

const meets = (access: CallerAccess, need: RouteNeed): boolean => meetsNeed(access, need);

/**
 * Whether a call goes ahead: when it is allowed, and, while the list is not enforced, when it is not, with a line in
 * the log saying what would have been refused.
 */
export function goesAhead(c: Context<AppEnv>, access: CallerAccess, allowed: boolean, asked: string): boolean {
  if (allowed) return true;
  const fields = { route: routePath(c, -1), method: c.req.method, asked, caller: access.caller.kind };
  if (!access.enforced) {
    c.var.log.warn("staff_access_would_refuse", fields);
    return true;
  }
  c.var.log.warn("staff_access_refused", fields);
  return false;
}

const askedOf = (need: RouteNeed | undefined): string =>
  need === undefined ? "unlisted" : `${need.ownAreas === true ? "own" : [need.area].flat().join("|")}:${need.level}`;

/**
 * What this call asks: its route's line, which Growth meet too where the client it is about is still a lead. Whether they
 * are is looked up only for a caller the line alone keeps out of somewhere, and whom Growth lets in.
 */
async function askedHere(c: Context<AppEnv>, need: RouteNeed, access: CallerAccess): Promise<RouteNeed> {
  if (need.leadsToo !== true || !access.enforced || reached(access, need).kind === "everywhere") return need;
  const growth = meets(access, { ...need, area: "growth" });
  return growth && (await asksOfALead(c)) ? forALead(need) : need;
}

/** Refuses a call the caller's roles do not reach, once the list is enforced. Follows auditCall. */
export const requireStaffAccess = createMiddleware<AppEnv>(async (c, next) => {
  const line = needOf(c.req.method, routePath(c, -1));
  if (line === SIGNED_IN) return next();
  const access = await callerAccess(c);
  const need = line === undefined ? undefined : await askedHere(c, line, access);
  if (need !== undefined) c.set("routeNeed", need);
  const allowed = need !== undefined && meets(access, need);
  if (goesAhead(c, access, allowed, askedOf(need))) return next();
  return refuse(c, "not_permitted");
});

/**
 * Whether the caller's own roles reach `need`, whether or not the list is enforced: for what a route does differently
 * by who the caller is, as a remedy past the limit is given at once by one who may approve it.
 */
export async function reaches(c: Context<AppEnv>, need: RouteNeed): Promise<boolean> {
  return meets(await callerAccess(c), need);
}

/** Whether `permits` would say yes, for what an answer offers: nothing is refused by asking, so nothing is logged. */
export async function wouldPermit(c: Context<AppEnv>, need: RouteNeed): Promise<boolean> {
  const access = await callerAccess(c);
  return !access.enforced || meets(access, need);
}

/** For a choice inside a route that asks more than the route does, as waiving a no-show's charge does. */
export async function permits(c: Context<AppEnv>, need: RouteNeed): Promise<boolean> {
  const access = await callerAccess(c);
  return goesAhead(c, access, meets(access, need), askedOf(need));
}

/**
 * The places this route's work reaches for the caller: everywhere, or the cities their roles are given in that reach
 * the route's area at the route's level. For a route that keeps to the caller's own places (`ownPlaces`).
 */
export async function routeReach(c: Context<AppEnv>): Promise<PlacesReached> {
  const need = c.var.routeNeed;
  if (need === undefined || need.ownAreas === true) {
    throw new Error("only a route of one area keeps to the caller's places");
  }
  return reachOf(c, need);
}

/** The places the caller's work reaches for a need, where the route's own line does not say. */
export async function reachOf(c: Context<AppEnv>, need: RouteNeed): Promise<PlacesReached> {
  return reached(await callerAccess(c), need);
}

/**
 * Whether the caller reads what stock costs and whom it was bought from, as the list of items does: with Inventory in
 * every place, never in their own cities alone.
 */
export async function readsCosts(c: Context<AppEnv>): Promise<boolean> {
  return (await reachOf(c, { level: "view", area: "supply_chain" })).kind === "everywhere";
}

/** Whether a record is within the places reached. One with no city is reached only everywhere. */
async function recordWithin(
  c: Context<AppEnv>,
  reached: PlacesReached,
  kind: PlacedRecord,
  id: string,
): Promise<boolean> {
  if (reached.kind === "everywhere") return true;
  return reachesCity(reached, await cityOf(c.env.DB, kind, id));
}

/** Whether a record is within this route's reach for the caller. */
export async function withinRouteReach(c: Context<AppEnv>, kind: PlacedRecord, id: string): Promise<boolean> {
  return recordWithin(c, await routeReach(c), kind, id);
}

/**
 * As `permits`, for a choice on one record, as waiving a no-show's charge is: the caller's roles must reach what it
 * asks in the record's city.
 */
export async function permitsOn(c: Context<AppEnv>, need: RouteNeed, kind: PlacedRecord, id: string): Promise<boolean> {
  if (need.ownAreas === true) throw new Error("a choice on one record asks its own area");
  const access = await callerAccess(c);
  const allowed = meets(access, need) && (await recordWithin(c, reached(access, need), kind, id));
  return goesAhead(c, access, allowed, askedOf(need));
}

/**
 * Whether the caller could make a call that asks `need` for this client, Growth for a lead included where it lets them:
 * for what an answer shows of the client. Nothing is refused by asking, so nothing is logged.
 */
export async function wouldPermitOnClient(c: Context<AppEnv>, need: RouteNeed, id: string): Promise<boolean> {
  const access = await callerAccess(c);
  if (!access.enforced) return true;
  const within = async (asked: RouteNeed) =>
    meets(access, asked) && (await recordWithin(c, reached(access, asked), "client", id));
  if (await within(need)) return true;
  return need.leadsToo === true && (await within(forALead(need))) && (await isLead(c.env.DB, id));
}

export interface PersonRow {
  id: string;
  name: string;
  mobile_e164: string;
  created_at: string;
}

/** A client as they stand: when they first booked, and whether they were erased. */
type AnyPerson = PersonRow & Pick<Rows["people"], "client_since" | "birth_year" | "erased_at">;

/** The client by ID, erased or not; null when there is no such person or they are outside the caller's cities. */
export async function anyClientInReach(c: Context<AppEnv>, id: string): Promise<AnyPerson | null> {
  const person = await c.env.DB.prepare(
    "SELECT id, name, mobile_e164, created_at, client_since, birth_year, erased_at FROM people WHERE id = ?1",
  )
    .bind(id)
    .first<AnyPerson>();
  if (person === null || !(await withinRouteReach(c, "client", id))) return null;
  return person;
}

/** The client by ID; null when there is no such person, they were erased, or they are outside the caller's cities. */
export async function clientInReach(c: Context<AppEnv>, id: string): Promise<PersonRow | null> {
  const person = await anyClientInReach(c, id);
  return person?.erased_at === null ? person : null;
}
