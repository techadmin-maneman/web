// The photographs in a Care chat (src/domain/care/chat-photos.ts; docs/decisions/0410-photos-in-the-chat.md), as staff
// use them: one uploaded to go with a reply, and each one in the chat read back, never cached, its viewing logged as a
// client photograph's is.

import { z } from "@hono/zod-openapi";
import { keepForReply, photoInChat } from "../../domain/care/chat-photos.ts";
import { logPhotoView, viewInForce } from "../../domain/field/photo-views.ts";
import { MAX_PHOTO_BYTES } from "../../domain/field/tech-photos.ts";
import { mayUpload } from "../../domain/platform/storage-meter.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { cappedBody } from "../../lib/capped-body.ts";

const uploadRoute = opsRoute({
  method: "post",
  path: "/api/conversations/{id}/photos",
  summary:
    "Upload a photograph to go with a reply: the body is the JPEG, of at most 2 MB; one no reply takes is deleted " +
    "within a day or so",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    201: {
      description: "Kept until a reply takes it, by this ID",
      ...json(z.object({ id: z.uuid() }).strict().openapi("ChatPhotoAdded")),
    },
    404: errorResponse("not_found: no chat has that id within the caller's cities, or its client is erased"),
    422: errorResponse("photo_invalid_file: not a JPEG, or over 2 MB"),
    503: errorResponse("busy: more photographs were sent in chats today than a day's work makes"),
  },
});

const fileRoute = opsRoute({
  method: "get",
  path: "/api/conversations/{id}/photos/{photo_id}",
  summary: "One photograph in the chat, never cached, its viewing logged as a client photograph's is",
  request: { params: z.object({ id: z.uuid(), photo_id: z.uuid() }) },
  responses: {
    200: {
      description: "The image",
      content: { "image/jpeg": { schema: z.string() }, "image/png": { schema: z.string() } },
    },
    404: errorResponse("not_found: no such photograph in this chat, or it has not come yet"),
    503: errorResponse("unavailable: the view could not be audited, so no photograph is served"),
  },
});

export function registerOpsChatPhotos(app: App): void {
  app.openapi(uploadRoute, async (c) => {
    const bytes = await cappedBody(c.req.raw, MAX_PHOTO_BYTES);
    if (bytes === null) return refuse(c, "photo_invalid_file");
    const now = c.var.deps.now();
    const uploader = { scope: "photo_upload:chat", key: "messages", now, settings: c.var.config.settings } as const;
    if (!(await mayUpload(c.env.DB, c.var.deps.alertOnce, uploader))) return refuse(c, "busy");
    const kept = await keepForReply(
      { db: c.env.DB, bucket: c.env.CLIENT_PHOTOS },
      { conversationId: c.req.valid("param").id, bytes, now },
    );
    if (kept === "not_a_jpeg") return refuse(c, "photo_invalid_file");
    return kept === "not_found" ? refuse(c, "not_found") : c.json(kept, 201);
  });

  app.openapi(fileRoute, async (c) => {
    const { id: conversationId, photo_id: photoId } = c.req.valid("param");
    const held = await photoInChat(c.env.DB, { conversationId, photoId });
    if (held === null) return refuse(c, "not_found");
    const actor = actorOf(c);
    const now = c.var.deps.now();
    // A number with no record has nobody to log the view under.
    if (held.personId !== null && !(await viewInForce(c.env.DB, held.personId, actor, now))) {
      try {
        await logPhotoView(c.env.DB, { personId: held.personId, actor, requestId: c.var.requestId, now });
      } catch (error) {
        c.var.log.error("audit_write_failed", { action: "photo.view", error });
        return refuse(c, "unavailable");
      }
    }
    const photo = await c.env.CLIENT_PHOTOS.get(held.key);
    if (photo === null) return refuse(c, "not_found");
    return new Response(photo.body, {
      headers: { "Content-Type": held.type, "Cache-Control": "private, no-store" },
    });
  });
}
