// A client tagged to the campaign link ops know brought them, behind Access (docs/decisions/0421-one-campaign-link-a-person.md):
//
// - GET /api/clients/{id}/link-tag/links: the links they may be tagged to.
// - POST /api/clients/{id}/link-tag: tagged to one, over any tag before it.
// - DELETE /api/clients/{id}/link-tag: the tag taken off.
//
// Each asks Customer Care · Act, or Growth's for a lead, as writing down how they heard of us does (./attribution.ts).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { reachBinding } from "../../domain/clients/places.ts";
import { removeLinkTag, tagLinks, tagToLink } from "../../domain/attribution/link-tag.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientInReach, routeReach } from "../../http/staff-access.ts";

const Id = z.object({ id: z.uuid() });
const NotFound = errorResponse("not_found: no such client within the caller's cities");

const tagLinksRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/link-tag/links",
  summary:
    "The campaign links a client may be tagged to, the newest first, those retired too; where the caller has only some cities, those of no one city, of theirs or that brought someone there, and the one the client is tagged to",
  request: { params: Id },
  responses: {
    200: {
      description: "The links",
      ...json(
        z
          .object({
            links: z.array(
              z
                .object({
                  id: z.uuid(),
                  name: z.string(),
                  kind: z.enum(["society", "offer"]),
                  code: z.string(),
                  city: z.union([z.string(), z.null()]),
                  created_at: z.iso.datetime(),
                  retired_at: z.union([z.iso.datetime(), z.null()]),
                })
                .strict(),
            ),
          })
          .strict()
          .openapi("TagLinks"),
      ),
    },
    404: NotFound,
  },
});

const tagRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/link-tag",
  summary:
    "Tag a client to a campaign link, over any tag before it: they count on that link alone, and come by its channel",
  request: {
    params: Id,
    body: { required: true, ...json(z.object({ link_id: z.uuid() }).strict().openapi("LinkTagNew")) },
  },
  responses: {
    204: { description: "Tagged" },
    400: errorResponse(
      "invalid_request: fields names link_id for a link that is not there, was deleted or is not offered to the caller",
    ),
    404: NotFound,
  },
});

const untagRoute = opsRoute({
  method: "delete",
  path: "/api/clients/{id}/link-tag",
  summary: "Take a client's link tag off, which puts back what their touches recorded",
  request: { params: Id },
  responses: {
    204: { description: "Taken off, or there was none" },
    404: NotFound,
  },
});

const changeOf = (c: Context<AppEnv>, personId: string) => ({
  actor: actorOf(c),
  requestId: c.var.requestId,
  now: c.var.deps.now(),
  personId,
});

export function registerOpsLinkTag(app: App): void {
  app.openapi(tagLinksRoute, async (c) => {
    if ((await clientInReach(c, c.req.valid("param").id)) === null) return refuse(c, "not_found");
    const reach = reachBinding(await routeReach(c));
    return c.json({ links: await tagLinks(c.env.DB, c.req.valid("param").id, reach) }, 200);
  });

  app.openapi(tagRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const reach = reachBinding(await routeReach(c));
    const change = { ...changeOf(c, id), linkId: c.req.valid("json").link_id, reach };
    if ((await tagToLink(c.env.DB, change)) === "no_link") return refuse(c, "invalid_request", ["link_id"]);
    return c.body(null, 204);
  });

  app.openapi(untagRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    await removeLinkTag(c.env.DB, changeOf(c, id));
    return c.body(null, 204);
  });
}
