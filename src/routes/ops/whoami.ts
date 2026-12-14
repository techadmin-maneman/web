// Who is signed in to the ops console, behind Access.
//
// The console holds no session of its own (docs/decisions/0031-access-and-audit.md),
// so it cannot know who is working unless it asks. The design draws them at the
// header's right; the way out is Access's own logout, which ends the only
// session there is. With them come the cities the header's picker narrows every
// page to (ADR 0225): names alone, which each page's own call keeps to the
// caller's places.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { boardCities } from "../../domain/cities/cities.ts";
import type { App } from "../../http/context.ts";
import { callerAccess } from "../../http/staff-access.ts";
import type { PlacesReached } from "../../policy/access.ts";
import { routesOpen, routesOpenForLeads, seen } from "../../policy/decide.ts";
import { GEOGRAPHIES, LEVELS } from "../../policy/access.ts";
import { AREAS } from "../../policy/areas.ts";

/** Access's own path on every host it guards: it ends the session and shows the team's page. */
const ACCESS_LOGOUT_PATH = "/cdn-cgi/access/logout";

const whoamiRoute = opsRoute({
  method: "get",
  path: "/api/whoami",
  summary: "Who Access let through, and where signing out goes",
  responses: {
    200: {
      description: "The signed-in identity",
      content: {
        "application/json": {
          schema: z
            .object({
              signed_in_as: z.string().openapi({ description: "A member of staff's e-mail, or a service token's ID." }),
              sign_out: z
                .union([z.string(), z.null()])
                .openapi({ description: "Access's logout path; null where no Access stands in front, as locally." }),
              staff: z
                .object({
                  enforced: z.boolean().openapi({ description: "Whether the Staff list decides what they may open." }),
                  listed: z.boolean().openapi({
                    description: "An active person on the Staff list, or a service token on its list of tokens.",
                  }),
                  roles: z
                    .array(
                      z
                        .object({
                          levels: z.partialRecord(z.enum(AREAS), z.enum(LEVELS)),
                          geography: z.enum(GEOGRAPHIES),
                          place: z.string().nullable(),
                        })
                        .strict(),
                    )
                    .openapi({
                      description: "Each role a person holds, with its levels; none for a service token.",
                    }),
                  may_call: z.array(z.string()).openapi({
                    description:
                      'The ops routes their calls go ahead on, as "GET /api/tasks": every one while the list is not ' +
                      "enforced. The console shows only the sections whose pages they can read.",
                    example: ["GET /api/health", "GET /api/whoami", "GET /api/tasks"],
                  }),
                  may_call_for_leads: z
                    .array(z.string())
                    .optional()
                    .openapi({
                      description:
                        "Those that go ahead besides, about a client who is still a lead: Growth's, left out for anyone else.",
                      example: ["POST /api/visits"],
                    }),
                })
                .strict(),
              cities: z.array(z.string()).openapi({
                description:
                  "The cities the header's picker offers, in the console's order: each city ops serve or with a technician " +
                  "at work that the caller's roles reach, every one for a role that reaches everywhere.",
                example: ["Gurgaon", "Delhi"],
              }),
              every_city: z.boolean().openapi({
                description:
                  "Whether the caller's roles reach every city, so the picker offers them all at once; a person whose " +
                  "roles keep to one city has that city alone.",
              }),
            })
            .strict()
            .openapi("Whoami"),
        },
      },
    },
  },
});

/**
 * The cities the picker offers: every city served or with a technician at work, for a person whose roles reach
 * everywhere; else those of them their roles reach, then any other city a role is given in, by name.
 */
function citiesSeen(all: readonly string[], seen: PlacesReached): string[] {
  if (seen.kind === "everywhere") return [...all];
  const listed = all.filter((city) => seen.cities.has(city));
  const others = [...seen.cities].filter((city) => !all.includes(city)).sort((one, other) => one.localeCompare(other));
  return [...listed, ...others];
}

export function registerOpsWhoami(app: App): void {
  app.openapi(whoamiRoute, async (c) => {
    const identity = c.var.accessIdentity;
    if (identity === undefined) throw new Error("ops routes run after requireAccess");
    const signedInAs = identity.kind === "staff" ? identity.email : identity.clientId;
    const signOut = c.var.config.settings.access === null ? null : ACCESS_LOGOUT_PATH;
    const access = await callerAccess(c);
    const { enforced, caller } = access;
    const forLeads = routesOpenForLeads(access);
    const may = { may_call: routesOpen(access), ...(forLeads.length === 0 ? {} : { may_call_for_leads: forLeads }) };
    const roles = access.roles.map((role) => ({
      levels: role.levels,
      geography: role.place.geography,
      place: role.place.geography === "national" ? null : role.place.name,
    }));
    const staff =
      caller.kind === "person"
        ? { enforced, listed: caller.active, roles, ...may }
        : { enforced, listed: caller.allowed, roles: [], ...may };
    const seenFrom = seen(await callerAccess(c));
    const cities = citiesSeen(await boardCities(c.env.DB), seenFrom);
    const answer = {
      signed_in_as: signedInAs,
      sign_out: signOut,
      staff,
      cities,
      every_city: seenFrom.kind === "everywhere",
    };
    return c.json(answer, 200);
  });
}
