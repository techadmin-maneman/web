// The Staff page, behind Access (Settings · Staff).
//
// Every change is audited under the person who made it, in the same batch (src/domain/ops/staff.ts).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { callerAccess, goesAhead } from "../../http/staff-access.ts";
import { fitsPlace, placeSent, roleKnown } from "../../http/role-place.ts";
import { rolesMayGo } from "../../http/roles-may-go.ts";
import { mayRunAccessHere } from "../../http/runs-access.ts";
import { readRolesBook, rolesCode, type RolesBook } from "../../domain/ops/roles.ts";
import {
  addServiceToken,
  readStaffBook,
  removeServiceToken,
  deleteStaffMember,
  saveStaffMember,
  setEnforced,
  type FirstRole,
  type StaffBook,
} from "../../domain/ops/staff.ts";
import { saveStaffMobile } from "../../domain/ops/staff-mobiles.ts";
import { INDIAN_MOBILE_PATTERN, toE164 } from "../../lib/mobile.ts";
import { GEOGRAPHIES, NATIONAL, type CallerAccess } from "../../policy/access.ts";
import { runsAccess } from "../../policy/decide.ts";
import { mayGiveRole, maySeeMember, teamReaches } from "../../policy/role-edits.ts";

const FirstRoleSchema = z
  .object({
    role: z
      .string()
      .min(1)
      .max(60)
      .openapi({ description: "A built-in role's key, or one of the business's own's id." }),
    geography: z.enum(GEOGRAPHIES),
    place: z
      .union([z.string().trim().min(1).max(60), z.null()])
      .openapi({ description: "The zone's or the city's name; null for national." }),
  })
  .strict()
  .openapi("StaffFirstRole");

const StaffBookSchema = z
  .object({
    enforced: z
      .object({
        on: z.boolean().openapi({ description: "Off: nothing is refused, and what would have been is logged." }),
        set_by: z.union([z.string(), z.null()]),
        set_at: z.union([z.iso.datetime(), z.null()]),
      })
      .strict(),
    may_run_access: z.boolean().openapi({
      description:
        "Whether the caller may switch enforcement and change the service tokens: a person with Settings · Team MANAGE given nationally.",
    }),
    people: z.array(
      z
        .object({
          email: z.string(),
          mobile: z.union([z.string(), z.null()]).openapi({
            description: "What a test of a message or a call goes to, in E.164; null where none is kept.",
          }),
          active: z.boolean(),
          added_by: z.string(),
          added_at: z.iso.datetime(),
          changed_by: z.union([z.string(), z.null()]),
          changed_at: z.union([z.iso.datetime(), z.null()]),
        })
        .strict(),
    ),
    service_tokens: z.array(
      z.object({ client_id: z.string(), label: z.string(), added_by: z.string(), added_at: z.iso.datetime() }).strict(),
    ),
    zones: z.array(z.object({ name: z.string(), cities: z.array(z.string()) }).strict()),
    cities: z.array(z.string()).openapi({ description: "Every city a role may be given in." }),
  })
  .strict()
  .openapi("StaffBook");

const SaveSchema = z
  .object({
    email: z.email().max(254).openapi({ description: "Their Cloudflare Access e-mail." }),
    active: z
      .boolean()
      .openapi({ description: "False keeps them listed, with their roles, but lets them in nowhere." }),
    first_role: FirstRoleSchema.optional().openapi({
      description: "The role someone not yet listed is added with, which they need; never sent for someone listed.",
    }),
  })
  .strict()
  .openapi("StaffSave");

const TokenSchema = z
  .object({
    client_id: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._-]{1,100}$/)
      .openapi({ description: "The service token's client ID, as Access names it." }),
    label: z.string().trim().min(1).max(60),
  })
  .strict()
  .openapi("StaffServiceToken");

const book = { 200: { description: "The Staff page as it now stands", ...json(StaffBookSchema) } };

const readRoute = opsRoute({
  method: "get",
  path: "/api/staff",
  summary: "The Staff list, narrowed to the caller's own places",
  responses: { ...book, 403: errorResponse("access_required, or not_permitted") },
});

const saveRoute = opsRoute({
  method: "post",
  path: "/api/staff",
  summary: "Add a member of staff with their first role, or switch one on or off",
  request: { body: { required: true, ...json(SaveSchema) } },
  responses: {
    ...book,
    400: errorResponse(
      "invalid_request: no first role for someone new, one for someone listed, no such role, or a place it may not be given",
    ),
    403: errorResponse(
      "access_required, or not_permitted: the change reaches beyond the caller's Settings · Team MANAGE, or comes from a service token",
    ),
    409: errorResponse("last_admin: nobody active would hold the Admin role nationally"),
  },
});

const mobileRoute = opsRoute({
  method: "post",
  path: "/api/staff/mobile",
  summary: "Keep the mobile a member of staff's tests go to, or take it off",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            email: SaveSchema.shape.email,
            mobile: z.union([z.string().regex(INDIAN_MOBILE_PATTERN), z.null()]),
          })
          .strict()
          .openapi("StaffMobile"),
      ),
    },
  },
  responses: {
    ...book,
    400: errorResponse("invalid_request: not an Indian mobile"),
    403: errorResponse(
      "access_required, or not_permitted: their roles reach beyond the caller's Settings · Team MANAGE, or a service token asks",
    ),
    404: errorResponse("not_found: nobody on the list has that e-mail"),
    409: errorResponse("number_in_use: it is a client's"),
  },
});

const deleteRoute = opsRoute({
  method: "post",
  path: "/api/staff/delete",
  summary: "Take a member of staff off the list, with their roles. What they did stays in the audit log",
  request: { body: { required: true, ...json(SaveSchema.pick({ email: true }).openapi("StaffDeletion")) } },
  responses: {
    ...book,
    403: errorResponse(
      "access_required, or not_permitted: their roles reach beyond the caller's Settings · Team MANAGE, it is the caller, or a service token asks",
    ),
    404: errorResponse("not_found: nobody on the list has that e-mail"),
    409: errorResponse("last_admin: nobody active would hold the Admin role nationally"),
  },
});

const enforcementRoute = opsRoute({
  method: "post",
  path: "/api/staff/enforcement",
  summary: "Enforce the Staff list, or stop",
  request: { body: { required: true, ...json(z.object({ on: z.boolean() }).strict()) } },
  responses: {
    ...book,
    403: errorResponse("access_required, or not_permitted: only a person with Settings · Team MANAGE given nationally"),
  },
});

const addTokenRoute = opsRoute({
  method: "post",
  path: "/api/staff/service-tokens",
  summary: "Let a service token in, as every caller was before the Staff list",
  request: { body: { required: true, ...json(TokenSchema) } },
  responses: {
    ...book,
    403: errorResponse("access_required, or not_permitted: only a person with Settings · Team MANAGE given nationally"),
  },
});

const removeTokenRoute = opsRoute({
  method: "post",
  path: "/api/staff/service-tokens/remove",
  summary: "Take a service token off",
  request: { body: { required: true, ...json(TokenSchema.pick({ client_id: true })) } },
  responses: {
    ...book,
    403: errorResponse("access_required, or not_permitted: only a person with Settings · Team MANAGE given nationally"),
    404: errorResponse("not_found: no such token is listed"),
  },
});

/**
 * The book as the caller may see it: all of it where their Team VIEW reaches nationally, or while the list is not
 * enforced; else those holding a role where it reaches, and those holding none.
 */
function bookFor(staff: StaffBook, roles: RolesBook, access: CallerAccess) {
  const seesAll = !access.enforced || teamReaches(access, "view", NATIONAL);
  const placesOf = (email: string) => roles.held.filter((held) => held.email === email).map((held) => held.place);
  const people = seesAll ? staff.people : staff.people.filter((person) => maySeeMember(access, placesOf(person.email)));
  return {
    enforced: { on: staff.mode.enforced, set_by: staff.mode.setBy, set_at: staff.mode.setAt },
    may_run_access: runsAccess(access),
    people: people.map((person) => ({
      email: person.email,
      mobile: person.mobileE164,
      active: person.active,
      added_by: person.addedBy,
      added_at: person.addedAt,
      changed_by: person.changedBy,
      changed_at: person.changedAt,
    })),
    service_tokens: (seesAll ? staff.serviceTokens : []).map((token) => ({
      client_id: token.clientId,
      label: token.label,
      added_by: token.addedBy,
      added_at: token.addedAt,
    })),
    zones: staff.zones.map((zone) => ({ name: zone.name, cities: [...zone.cities] })),
    cities: [...staff.cities],
  };
}

async function currentBook(c: Context<AppEnv>, access: CallerAccess) {
  const [staff, roles] = await Promise.all([readStaffBook(c.env.DB), readRolesBook(c.env.DB)]);
  return bookFor(staff, roles, access);
}

type FirstRoleJson = z.infer<typeof FirstRoleSchema>;

/** The first role sent, or the field to name where it is refused: no such role, or a place it may not be given. */
function firstRoleOf(sent: FirstRoleJson, staff: StaffBook, roles: RolesBook): FirstRole | { field: string } {
  if (!roleKnown(sent.role, roles)) return { field: "first_role.role" };
  const place = placeSent(sent, staff);
  if (place === null || !fitsPlace(sent.role, place)) return { field: "first_role.place" };
  return { role: sent.role, place };
}

/** Someone added with their first role: within the caller's Team MANAGE at its place. */
async function addMember(
  c: Context<AppEnv>,
  access: CallerAccess,
  added: { readonly email: string; readonly active: boolean; readonly firstRole: FirstRoleJson | undefined },
) {
  const { email, active } = added;
  if (added.firstRole === undefined) return refuse(c, "invalid_request", ["first_role"]);
  const [staff, roles] = await Promise.all([readStaffBook(c.env.DB), readRolesBook(c.env.DB)]);
  const firstRole = firstRoleOf(added.firstRole, staff, roles);
  if ("field" in firstRole) return refuse(c, "invalid_request", [firstRole.field]);
  if (!goesAhead(c, access, mayGiveRole(access, firstRole.place), "settings_team:manage:place")) {
    return refuse(c, "not_permitted");
  }
  await saveStaffMember(c.env.DB, { email, active, before: null, firstRole, guarded: false, ...change(c) });
  return c.json(await currentBook(c, access), 200);
}

const change = (c: Context<AppEnv>) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

export function registerOpsStaff(app: App): void {
  registerStaffDelete(app);
  registerStaffMobile(app);
  registerRunningAccess(app);
  app.openapi(readRoute, async (c) => c.json(await currentBook(c, await callerAccess(c)), 200));

  app.openapi(saveRoute, async (c) => {
    const sent = c.req.valid("json");
    const email = sent.email.toLowerCase();
    const access = await callerAccess(c);
    // A person is added or switched by a person: a service token is refused even while the list is not enforced.
    if (access.caller.kind === "service") return refuse(c, "not_permitted");
    const staff = await readStaffBook(c.env.DB);
    const before = staff.people.find((person) => person.email === email) ?? null;
    if (before === null) return addMember(c, access, { email, active: sent.active, firstRole: sent.first_role });
    if (sent.first_role !== undefined) return refuse(c, "invalid_request", ["first_role"]);
    if (before.active === sent.active) return c.json(await currentBook(c, access), 200);

    // Switched on or off, their roles start or stop with them: each within the caller's reach, and never the last
    // national Admin.
    const roles = await rolesMayGo(c, access, staff, email);
    if (roles.verdict !== "go") return refuse(c, roles.verdict);
    const saved = await saveStaffMember(c.env.DB, {
      email,
      active: sent.active,
      before,
      firstRole: null,
      guarded: !sent.active,
      ...change(c),
    });
    if (!saved) return refuse(c, "last_admin");
    return c.json(await currentBook(c, access), 200);
  });
}

/** The mobile on a member of staff's record: whoever manages every role they hold. */
function registerStaffMobile(app: App): void {
  app.openapi(mobileRoute, async (c) => {
    const { email: typed, mobile } = c.req.valid("json");
    const email = typed.toLowerCase();
    const access = await callerAccess(c);
    if (access.caller.kind === "service") return refuse(c, "not_permitted");
    const [staff, { held }] = await Promise.all([readStaffBook(c.env.DB), readRolesBook(c.env.DB)]);
    const reached = held.filter((each) => each.email === email).every((each) => mayGiveRole(access, each.place));
    if (!goesAhead(c, access, reached, "settings_team:manage:places")) return refuse(c, "not_permitted");
    if (!staff.people.some((person) => person.email === email)) return refuse(c, "not_found");
    const mobileE164 = mobile === null ? null : toE164(mobile);
    if (mobile !== null && mobileE164 === null) return refuse(c, "invalid_request", ["mobile"]);
    if (!(await saveStaffMobile(c.env.DB, { email, mobileE164, ...change(c) }))) return refuse(c, "number_in_use");
    return c.json(await currentBook(c, access), 200);
  });
}

/** Enforcing the list and letting service tokens in: whoever runs access. */
function registerRunningAccess(app: App): void {
  app.openapi(enforcementRoute, async (c) => {
    const access = await callerAccess(c);
    if (!mayRunAccessHere(c, access)) return refuse(c, "not_permitted");
    await setEnforced(c.env.DB, { enforced: c.req.valid("json").on, ...change(c) });
    return c.json(await currentBook(c, access), 200);
  });

  app.openapi(addTokenRoute, async (c) => {
    const access = await callerAccess(c);
    if (!mayRunAccessHere(c, access)) return refuse(c, "not_permitted");
    const { client_id: clientId, label } = c.req.valid("json");
    await addServiceToken(c.env.DB, { clientId, label, ...change(c) });
    return c.json(await currentBook(c, access), 200);
  });

  app.openapi(removeTokenRoute, async (c) => {
    const access = await callerAccess(c);
    if (!mayRunAccessHere(c, access)) return refuse(c, "not_permitted");
    const removed = await removeServiceToken(c.env.DB, { clientId: c.req.valid("json").client_id, ...change(c) });
    if (!removed) return refuse(c, "not_found");
    return c.json(await currentBook(c, access), 200);
  });
}

/** Taking a member of staff off the list, apart from the changes above. */
function registerStaffDelete(app: App): void {
  app.openapi(deleteRoute, async (c) => {
    const email = c.req.valid("json").email.toLowerCase();
    const staff = await readStaffBook(c.env.DB);
    const before = staff.people.find((person) => person.email === email);
    if (before === undefined) return refuse(c, "not_found");

    const access = await callerAccess(c);
    // Nobody takes themselves off: they would be locked out by their own hand.
    if (access.caller.kind === "service" || actorOf(c).id.toLowerCase() === email) return refuse(c, "not_permitted");
    // Their roles go with them: each within the caller's reach, and never the last Admin held nationally.
    const roles = await rolesMayGo(c, access, staff, email);
    if (roles.verdict !== "go") return refuse(c, roles.verdict);

    const deleted = await deleteStaffMember(c.env.DB, {
      email,
      wasActive: before.active,
      wasRoles: rolesCode(roles.roles),
      ...change(c),
    });
    if (!deleted) return refuse(c, "last_admin");
    return c.json(await currentBook(c, access), 200);
  });
}
