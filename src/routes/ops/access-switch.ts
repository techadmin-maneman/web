// The switch from grants to roles (docs/decisions/0337-the-switch.md): a national Admin, a person, uses roles, giving
// the roles they confirmed from the proposal and turning access control on; or, within a week, uses grants again,
// access control left on. Someone left with no role may use nothing once it is on, as the owner chose; nobody may be
// left holding Admin nationally.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { fitsPlace, placeSent, roleKnown } from "../../http/role-place.ts";
import { mayRunAccessHere } from "../../http/runs-access.ts";
import { callerAccess } from "../../http/staff-access.ts";
import {
  accessModel,
  mayUndo,
  useGrants,
  useRoles,
  type AccessModel,
  type Given,
} from "../../domain/ops/access-switch.ts";
import { readRolesBook, type RolesBook } from "../../domain/ops/roles.ts";
import { readStaffBook, type StaffBook } from "../../domain/ops/staff.ts";
import { GEOGRAPHIES } from "../../policy/access.ts";

const GivenSchema = z
  .object({ email: z.string(), role: z.string(), geography: z.enum(GEOGRAPHIES), place: z.string().nullable() })
  .strict();

const SwitchSchema = z
  .object({
    use: z.enum(["roles", "grants"]),
    give: z
      .array(GivenSchema)
      .max(1000)
      .optional()
      .openapi({ description: "Using roles: the proposal's roles the admin confirmed, given as roles take over." }),
  })
  .strict()
  .openapi("AccessSwitch");

const ModelSchema = z
  .object({
    model: z.enum(["grants", "roles"]),
    roles_since: z.string().nullable().openapi({ description: "When roles took over; null while grants decide." }),
    enforced: z.boolean(),
  })
  .strict()
  .openapi("AccessModel");

const switchRoute = opsRoute({
  method: "post",
  path: "/api/access/roles",
  summary: "Use roles in place of grants, with the roles confirmed, or, within a week of that, use grants again",
  request: { body: { required: true, ...json(SwitchSchema) } },
  responses: {
    200: { description: "What decides now", ...json(ModelSchema) },
    400: errorResponse(
      "invalid_request: a role given is not ours, at a place a role may not name, or to nobody listed",
    ),
    403: errorResponse("access_required, or not_permitted: only a national Admin, a person, makes the switch"),
    409: errorResponse(
      "access_model: that one decides already; last_admin: nobody active would hold Admin nationally; " +
        "window_passed: grants may decide again only within a week of the switch",
    ),
  },
});

const answer = (mode: AccessModel) => ({ model: mode.model, roles_since: mode.rolesSince, enforced: mode.enforced });

/** The roles given at the switch, each ours, at a place a role may name, to someone listed; null where one is not. */
function givenOf(sent: readonly z.infer<typeof GivenSchema>[], roles: RolesBook, staff: StaffBook): Given[] | null {
  const given: Given[] = [];
  for (const each of sent) {
    const email = each.email.toLowerCase();
    const place = placeSent(each, staff);
    const listed = staff.people.some((person) => person.email === email);
    if (!roleKnown(each.role, roles) || place === null || !fitsPlace(each.role, place) || !listed) return null;
    given.push({ email, role: each.role, place });
  }
  return given;
}

/** Whether someone active holds Admin nationally once these are given. */
function adminKept(roles: RolesBook, staff: StaffBook, given: readonly Given[]): boolean {
  const active = new Set(staff.people.filter((person) => person.active).map((person) => person.email));
  return [...roles.held, ...given].some(
    (held) => held.role === "admin" && held.place.geography === "national" && active.has(held.email),
  );
}

export function registerOpsAccessSwitch(app: App): void {
  app.openapi(switchRoute, async (c) => {
    const access = await callerAccess(c);
    if (access.caller.kind === "service" || !mayRunAccessHere(c, access)) return refuse(c, "not_permitted");
    const sent = c.req.valid("json");
    const now = c.var.deps.now();
    const change = { actor: actorOf(c), requestId: c.var.requestId, now };
    const mode = await accessModel(c.env.DB);
    if (mode.model === sent.use) return refuse(c, "access_model");
    if (sent.use === "grants") {
      if (mode.rolesSince === null || !mayUndo(mode.rolesSince, now)) return refuse(c, "window_passed");
      await useGrants(c.env.DB, { ...change, rolesSince: mode.rolesSince });
      return c.json(answer(await accessModel(c.env.DB)), 200);
    }
    const [roles, staff] = await Promise.all([readRolesBook(c.env.DB), readStaffBook(c.env.DB)]);
    const given = givenOf(sent.give ?? [], roles, staff);
    if (given === null) return refuse(c, "invalid_request", ["give"]);
    if (!adminKept(roles, staff, given)) return refuse(c, "last_admin");
    await useRoles(c.env.DB, { ...change, give: given });
    return c.json(answer(await accessModel(c.env.DB)), 200);
  });
}
