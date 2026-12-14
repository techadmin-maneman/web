// An Instagram chat made a client's, behind Access (Customer Care; docs/decisions/0414-instagram-in-the-inbox.md):
// linked to one we have, or saved as someone new under the number they give, and taken off one it was linked to by
// mistake. One on WhatsApp is its number's already.

import { z } from "@hono/zod-openapi";
import { linkAccount, saveAccount, unlinkAccount } from "../../domain/care/instagram-client.ts";
import { enqueue } from "../../domain/platform/enqueue.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach } from "../../http/staff-access.ts";
import { INDIAN_MOBILE_PATTERN, toE164 } from "../../lib/mobile.ts";
import { HEARD_FROM_CODES } from "../../policy/heard-from.ts";
import { changeOf, threadNow } from "../../http/chat-thread.ts";
import { ThreadSchema } from "./conversations.schemas.ts";

const LinkedSchema = z
  .object({
    ...ThreadSchema.shape,
    number_known: z.boolean().openapi({
      description: "The number saved was a client's already, whose the chat is now; false for a client named by ID.",
    }),
  })
  .strict()
  .openapi("LinkedThread");

const route = opsRoute({
  method: "post",
  path: "/api/conversations/{id}/client",
  summary: "Link an Instagram chat to a client, or save whoever writes there as someone new",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      ...json(
        z
          .union([
            z.object({ person_id: z.uuid().openapi({ description: "The client whose account it is." }) }).strict(),
            z
              .object({
                name: z.string().trim().min(1).max(120),
                mobile: z.string().regex(INDIAN_MOBILE_PATTERN).openapi({
                  description: "The number they gave. Where we know it, the chat is linked to whoever has it.",
                }),
                heard_from: z.enum(HEARD_FROM_CODES).optional().openapi({
                  description: "How they heard of us; left out where they did not say.",
                }),
              })
              .strict(),
          ])
          .openapi("ChatClient"),
      ),
    },
  },
  responses: {
    200: { description: "The thread as it now stands", ...json(LinkedSchema) },
    400: errorResponse("invalid_request"),
    404: errorResponse("not_found: no such Instagram chat, or no such client in the caller's cities"),
    409: errorResponse("taken: the chat became somebody's since it was read"),
  },
});

const unlinkRoute = opsRoute({
  method: "post",
  path: "/api/conversations/{id}/client/unlink",
  summary: "Take an Instagram chat off the client it was linked to",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      ...json(
        z
          .object({
            person_id: z.uuid().openapi({ description: "The client it is taken off, as the caller read it." }),
          })
          .strict()
          .openapi("ChatUnlink"),
      ),
    },
  },
  responses: {
    200: { description: "The thread as it now stands, nobody's", ...json(ThreadSchema) },
    400: errorResponse("invalid_request"),
    404: errorResponse("not_found: no such Instagram chat"),
    409: errorResponse("taken: the chat is not theirs by now"),
  },
});

function registerUnlink(app: App): void {
  app.openapi(unlinkRoute, async (c) => {
    const { id } = c.req.valid("param");
    const done = await unlinkAccount(c.env.DB, changeOf(c, id), c.req.valid("json").person_id);
    if (done !== "done") return refuse(c, done === "moved" ? "taken" : "not_found");
    const thread = await threadNow(c, id);
    return thread === null ? refuse(c, "not_found") : c.json(thread, 200);
  });
}

export function registerOpsChatClient(app: App): void {
  registerUnlink(app);
  app.openapi(route, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const change = changeOf(c, id);
    let known = false;
    if ("person_id" in body) {
      if ((await clientInReach(c, body.person_id)) === null) return refuse(c, "not_found");
      const done = await linkAccount(c.env.DB, change, body.person_id);
      if (done !== "done") return refuse(c, done === "linked" ? "taken" : "not_found");
    } else {
      const mobileE164 = toE164(body.mobile);
      if (mobileE164 === null) return refuse(c, "invalid_request", ["mobile"]);
      const { environment } = c.var.config;
      const client = { name: body.name, mobileE164, heardFrom: body.heard_from ?? null };
      const { done, leadId, numberKnown } = await saveAccount(c.env.DB, { ...change, environment }, client);
      if (done !== "done") return refuse(c, done === "linked" ? "taken" : "not_found");
      known = numberKnown;
      if (leadId !== null) {
        const toCrm = { lead_id: leadId, request_id: c.var.requestId };
        await enqueue(c.env.CRM_QUEUE, toCrm, { log: c.var.log, ifLost: "sweeper" });
      }
    }
    const thread = await threadNow(c, id);
    return thread === null ? refuse(c, "not_found") : c.json({ ...thread, number_known: known }, 200);
  });
}
