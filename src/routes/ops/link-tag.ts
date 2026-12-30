// A client tagged to the campaign link ops know brought them, behind Access (docs/decisions/0421-one-campaign-link-a-person.md):
//
// - GET /api/clients/{id}/link-tag/links: the links they may be tagged to.
// - POST /api/clients/{id}/link-tag: tagged to one, over any tag before it; or a tag taken off put back by its Undo.
// - POST /api/clients/{id}/link-tag/take-off: the tag taken off, answering what its Undo sends.
// - DELETE /api/clients/{id}/link-tag: the same, with no Undo.
//
// Each asks Customer Care · Act, or Growth's for a lead, as writing down how they heard of us does (./attribution.ts).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { reachBinding } from "../../domain/clients/places.ts";
import { putBackLinkTag, removeLinkTag, tagLinks, tagToLink } from "../../domain/attribution/link-tag.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientInReach, routeReach } from "../../http/staff-access.ts";
import { UNDO_LATE } from "../schemas/taken-off.ts";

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

const LinkTagSchema = z
  .object({
    link_id: z.uuid(),
    taken_off: z.literal(true).optional().openapi({
      description: "Given by an Undo alone: the tag goes back only where none stands since it was taken off.",
    }),
  })
  .strict()
  .openapi("LinkTagNew");

const tagRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/link-tag",
  summary:
    "Tag a client to a campaign link, over any tag before it: they count on that link alone, and come by its channel",
  request: {
    params: Id,
    body: { required: true, ...json(LinkTagSchema) },
  },
  responses: {
    204: { description: "Tagged" },
    400: errorResponse(
      "invalid_request: fields names link_id for a link that is not there, was deleted or is not offered to the caller",
    ),
    404: errorResponse("not_found: no such client within the caller's cities; with taken_off, the link is gone"),
    409: errorResponse(UNDO_LATE),
  },
});

const takeOffRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/link-tag/take-off",
  summary: "Take a client's link tag off, which puts back what their touches recorded, answering what its Undo sends",
  request: { params: Id },
  responses: {
    200: { description: "Taken off", ...json(z.object({ undo: LinkTagSchema }).strict()) },
    404: errorResponse("not_found: no such client within the caller's cities, or one with no tag"),
  },
});

const untagRoute = opsRoute({
  method: "delete",
  path: "/api/clients/{id}/link-tag",
  summary: "The same, with no Undo",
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
    const { link_id: linkId, taken_off: isUndo } = c.req.valid("json");
    const change = { ...changeOf(c, id), linkId, reach: reachBinding(await routeReach(c)) };
    if (isUndo === true) {
      const back = await putBackLinkTag(c.env.DB, change);
      return back === "restored" ? c.body(null, 204) : refuse(c, back);
    }
    if ((await tagToLink(c.env.DB, change)) === "no_link") return refuse(c, "invalid_request", ["link_id"]);
    return c.body(null, 204);
  });

  app.openapi(takeOffRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const linkId = await removeLinkTag(c.env.DB, changeOf(c, id));
    if (linkId === null) return refuse(c, "not_found");
    return c.json({ undo: { link_id: linkId, taken_off: true as const } }, 200);
  });

  app.openapi(untagRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    await removeLinkTag(c.env.DB, changeOf(c, id));
    return c.body(null, 204);
  });
}
