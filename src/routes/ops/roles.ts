// Roles, behind Access (Settings · Team; docs/decisions/0335-roles.md): the built-in roles and the business's own, the
// roles each member of staff holds at a place, and the roles proposed from each person's grants for the switch. Who
// may change them is src/policy/role-edits.ts; every change is audited (src/domain/ops/roles.ts).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { routePath } from "hono/route";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { callerAccess, goesAhead } from "../../http/staff-access.ts";
import { teamCaller } from "../../policy/decide.ts";
import {
  addRole,
  changeRole,
  deleteRole,
  giveRole,
  isBuiltIn,
  proposedRoles,
  readRolesBook,
  takeRole,
  type RolesBook,
} from "../../domain/ops/roles.ts";
import { readStaffBook, type StaffBook } from "../../domain/ops/staff.ts";
import { can, GEOGRAPHIES, LEVELS, NATIONAL, samePlace, type CallerAccess, type Place } from "../../policy/access.ts";
import { AREAS } from "../../policy/areas.ts";
import { leavesNoNationalAdminRole, mayGiveRole, mayShapeRoles } from "../../policy/role-edits.ts";
import { BUILT_IN_ROLES, ROLE_PLACES } from "../../policy/roles.ts";

const LevelsSchema = z.partialRecord(z.enum(AREAS), z.enum(LEVELS)).openapi("RoleLevels");
const PlaceFields = {
  geography: z.enum(GEOGRAPHIES),
  place: z.string().nullable().openapi({ description: "The zone's or the city's name; null for national." }),
};

const BookSchema = z
  .object({
    built_in: z.array(z.object({ key: z.string(), name: z.string(), levels: LevelsSchema }).strict()),
    custom: z.array(z.object({ id: z.string(), name: z.string(), levels: LevelsSchema }).strict()),
    held: z
      .array(
        z
          .object({
            id: z.number().int(),
            email: z.string(),
            role: z.string().openapi({ description: "A built-in role's key, or one of the business's own's id." }),
            ...PlaceFields,
            given_by: z.string(),
            given_at: z.string(),
          })
          .strict(),
      )
      .openapi({ description: "The roles held at the caller's own places." }),
    model: z.enum(["grants", "roles"]).openapi({ description: "Whether grants or roles decide, until switched." }),
  })
  .strict()
  .openapi("RolesBook");

const book = { 200: { description: "Roles as they now stand", ...json(BookSchema) } };
const RoleSchema = z.object({ name: z.string().trim().min(2).max(40), levels: LevelsSchema }).strict();
const IdParams = z.object({ id: z.string().min(1) });
const shaping = errorResponse("access_required, or not_permitted: only a national Admin shapes the business's roles");

const readRoute = opsRoute({
  method: "get",
  path: "/api/roles",
  summary: "The roles, built-in and the business's own, and those held at the caller's own places",
  responses: { ...book, 403: errorResponse("access_required, or not_permitted") },
});
const addRoute = opsRoute({
  method: "post",
  path: "/api/roles",
  summary: "Add one of the business's own roles: its name, and a level in each area it reaches",
  request: { body: { required: true, ...json(RoleSchema.openapi("RoleNew")) } },
  responses: {
    201: { description: "Roles as they now stand, the new one with them", ...json(BookSchema) },
    403: shaping,
    409: errorResponse("code_exists: a role has that name"),
  },
});
const changeRoute = opsRoute({
  method: "patch",
  path: "/api/roles/{id}",
  summary: "Rename one of the business's own roles and replace its levels",
  request: { params: IdParams, body: { required: true, ...json(RoleSchema.openapi("RoleChange")) } },
  responses: {
    ...book,
    403: shaping,
    404: errorResponse("not_found: no role of the business's own has that id"),
    409: errorResponse("code_exists: another role has that name"),
  },
});
const deleteRoute = opsRoute({
  method: "delete",
  path: "/api/roles/{id}",
  summary: "Delete one of the business's own roles; one somebody holds only when confirmed, taken back from them",
  request: {
    params: IdParams,
    query: z.object({
      confirm: z.enum(["true", "false"]).optional().openapi({ description: "true, to delete one somebody holds." }),
    }),
  },
  responses: {
    204: { description: "Deleted, and taken back from anybody who held it" },
    403: shaping,
    404: errorResponse("not_found: no role of the business's own has that id"),
    409: errorResponse("in_use: somebody holds it, and the delete was not confirmed"),
  },
});
const giveRoute = opsRoute({
  method: "post",
  path: "/api/staff/roles",
  summary: "Give a member of staff a role at a place",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({ email: z.string(), role: z.string(), ...PlaceFields })
          .strict()
          .openapi("RoleGiven"),
      ),
    },
  },
  responses: {
    ...book,
    400: errorResponse("invalid_request: no such role, or a place a role may not name"),
    403: errorResponse("access_required, or not_permitted: the place is beyond the caller's Admin MANAGE"),
    404: errorResponse("not_found: nobody on the Staff list has that e-mail"),
  },
});
const takeRoute = opsRoute({
  method: "post",
  path: "/api/staff/roles/take",
  summary: "Take a role back from a member of staff",
  request: { body: { required: true, ...json(z.object({ id: z.number().int() }).strict().openapi("RoleTaken")) } },
  responses: {
    ...book,
    403: errorResponse("access_required, or not_permitted: the place is beyond the caller's Admin MANAGE"),
    404: errorResponse("not_found: no role held has that id"),
    409: errorResponse("last_admin: nobody active would hold Admin nationally"),
  },
});
const proposalRoute = opsRoute({
  method: "get",
  path: "/api/access/proposal",
  summary: "For the switch from grants: each member of staff's grants, and the roles proposed for them",
  responses: {
    200: {
      description: "The proposal, a person a row",
      ...json(
        z
          .object({
            people: z.array(
              z
                .object({
                  email: z.string(),
                  roles: z.array(z.object({ role: z.string(), ...PlaceFields }).strict()),
                })
                .strict(),
            ),
          })
          .strict()
          .openapi("AccessProposal"),
      ),
    },
    403: shaping,
  },
});

const placeJson = (place: Place) => ({
  geography: place.geography,
  place: place.geography === "national" ? null : place.name,
});

/** The book as the caller may read it: every role, and the roles held at places their Admin VIEW reaches. */
function bookFor(roles: RolesBook, staff: StaffBook, access: CallerAccess) {
  const sees = (place: Place) =>
    !access.enforced ||
    can({ caller: teamCaller(access), department: "admin", level: "view", where: place, zoneOf: staff.zoneOf });
  return {
    built_in: Object.entries(BUILT_IN_ROLES).map(([key, role]) => ({ key, name: role.name, levels: role.levels })),
    custom: roles.custom.map((role) => ({ id: role.id, name: role.name, levels: role.levels })),
    held: roles.held
      .filter((held) => sees(held.place))
      .map((held) => ({
        id: held.id,
        email: held.email,
        role: held.role,
        ...placeJson(held.place),
        given_by: held.givenBy,
        given_at: held.givenAt,
      })),
    model: roles.model,
  };
}

async function currentBook(c: Context<AppEnv>, access: CallerAccess) {
  const [roles, staff] = await Promise.all([readRolesBook(c.env.DB), readStaffBook(c.env.DB)]);
  return bookFor(roles, staff, access);
}

/** A place as sent, if a role may name it: none for national, a zone, or a city we have. */
function placeSent(sent: { geography: Place["geography"]; place: string | null }, staff: StaffBook): Place | null {
  if (sent.geography === "national") return sent.place === null ? NATIONAL : null;
  if (sent.place === null) return null;
  const known =
    sent.geography === "zone"
      ? staff.zones.some((zone) => zone.name === sent.place)
      : staff.cities.includes(sent.place);
  return known ? { geography: sent.geography, name: sent.place } : null;
}

const change = (c: Context<AppEnv>) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });
const nameTaken = (roles: RolesBook, name: string, except?: string) =>
  roles.custom.some((role) => role.id !== except && role.name.toLowerCase() === name.toLowerCase()) ||
  Object.values(BUILT_IN_ROLES).some((role) => role.name.toLowerCase() === name.toLowerCase());

/**
 * Whether the caller may shape the business's roles, or read the proposal: a national Admin, a person. Asked even
 * while the list is not enforced, as running access is, so no token shapes what people will hold.
 */
function shapesRoles(c: Context<AppEnv>, access: CallerAccess): boolean {
  if (mayShapeRoles(teamCaller(access))) return true;
  c.var.log.warn("staff_access_refused", {
    route: routePath(c, -1),
    method: c.req.method,
    asked: "admin:manage:national",
    caller: access.caller.kind,
  });
  return false;
}

function registerShaping(app: App): void {
  app.openapi(addRoute, async (c) => {
    const access = await callerAccess(c);
    if (!shapesRoles(c, access)) return refuse(c, "not_permitted");
    const sent = c.req.valid("json");
    if (nameTaken(await readRolesBook(c.env.DB), sent.name)) return refuse(c, "code_exists");
    await addRole(c.env.DB, { id: crypto.randomUUID(), name: sent.name, levels: sent.levels, ...change(c) });
    return c.json(await currentBook(c, access), 201);
  });

  app.openapi(changeRoute, async (c) => {
    const access = await callerAccess(c);
    if (!shapesRoles(c, access)) return refuse(c, "not_permitted");
    const { id } = c.req.valid("param");
    const sent = c.req.valid("json");
    const roles = await readRolesBook(c.env.DB);
    const was = roles.custom.find((role) => role.id === id);
    if (was === undefined) return refuse(c, "not_found");
    if (nameTaken(roles, sent.name, id)) return refuse(c, "code_exists");
    await changeRole(c.env.DB, { was, name: sent.name, levels: sent.levels, ...change(c) });
    return c.json(await currentBook(c, access), 200);
  });

  app.openapi(deleteRoute, async (c) => {
    const access = await callerAccess(c);
    if (!shapesRoles(c, access)) return refuse(c, "not_permitted");
    const { id } = c.req.valid("param");
    const roles = await readRolesBook(c.env.DB);
    const role = roles.custom.find((each) => each.id === id);
    if (role === undefined) return refuse(c, "not_found");
    const holders = roles.held.filter((each) => each.role === id);
    if (holders.length > 0 && c.req.valid("query").confirm !== "true") return refuse(c, "in_use");
    await deleteRole(c.env.DB, { role, holders, ...change(c) });
    return c.body(null, 204);
  });
}

function registerHolding(app: App): void {
  app.openapi(giveRoute, async (c) => {
    const sent = c.req.valid("json");
    const email = sent.email.toLowerCase();
    const [roles, staff, access] = await Promise.all([
      readRolesBook(c.env.DB),
      readStaffBook(c.env.DB),
      callerAccess(c),
    ]);
    if (!isBuiltIn(sent.role) && !roles.custom.some((role) => role.id === sent.role)) {
      return refuse(c, "invalid_request", ["role"]);
    }
    const place = placeSent(sent, staff);
    const bound = isBuiltIn(sent.role) ? ROLE_PLACES[sent.role] : undefined;
    if (place === null || (bound !== undefined && place.geography !== bound)) {
      return refuse(c, "invalid_request", ["place"]);
    }
    if (access.caller.kind === "service") return refuse(c, "not_permitted");
    if (!goesAhead(c, access, mayGiveRole(teamCaller(access), place, staff.zoneOf), "admin:manage:place")) {
      return refuse(c, "not_permitted");
    }
    if (!staff.people.some((person) => person.email === email)) return refuse(c, "not_found");
    const holds = roles.held.some(
      (held) => held.email === email && held.role === sent.role && samePlace(held.place, place),
    );
    if (!holds) await giveRole(c.env.DB, { email, role: sent.role, place, ...change(c) });
    return c.json(await currentBook(c, access), 200);
  });

  app.openapi(takeRoute, async (c) => {
    const { id } = c.req.valid("json");
    const [roles, staff, access] = await Promise.all([
      readRolesBook(c.env.DB),
      readStaffBook(c.env.DB),
      callerAccess(c),
    ]);
    const held = roles.held.find((each) => each.id === id);
    if (held === undefined) return refuse(c, "not_found");
    if (access.caller.kind === "service") return refuse(c, "not_permitted");
    if (!goesAhead(c, access, mayGiveRole(teamCaller(access), held.place, staff.zoneOf), "admin:manage:place")) {
      return refuse(c, "not_permitted");
    }
    const active = new Set(staff.people.filter((person) => person.active).map((person) => person.email));
    if (leavesNoNationalAdminRole(roles.held, [held], active)) return refuse(c, "last_admin");
    // Two admins taking each other's at once: the write itself keeps the last.
    if (!(await takeRole(c.env.DB, { held, ...change(c) }))) return refuse(c, "last_admin");
    return c.json(await currentBook(c, access), 200);
  });
}

export function registerOpsRoles(app: App): void {
  app.openapi(readRoute, async (c) => c.json(await currentBook(c, await callerAccess(c)), 200));
  registerShaping(app);
  registerHolding(app);
  app.openapi(proposalRoute, async (c) => {
    const access = await callerAccess(c);
    if (!shapesRoles(c, access)) return refuse(c, "not_permitted");
    const staff = await readStaffBook(c.env.DB);
    const people = staff.people.map((person) => ({
      email: person.email,
      roles: proposedRoles(person.grants).map(({ role, place }) => ({ role, ...placeJson(place) })),
    }));
    return c.json({ people }, 200);
  });
}
