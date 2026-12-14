// A photograph staff sent with a reply, as WhatsApp reads it (docs/decisions/0410-photos-in-the-chat.md): behind a signed
// link that expires, beneath /api/result/, the one path Access lets WhatsApp reach on staging (docs/provisioning.md,
// step 10).

import { createRoute, z } from "@hono/zod-openapi";
import { linkedPhoto } from "../../domain/care/chat-photos.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";

const photoRoute = createRoute({
  method: "get",
  path: "/api/result/chat/{token}",
  summary: "A photograph sent in a chat, behind the signed link WhatsApp reads it by, which expires",
  request: { params: z.object({ token: z.string().min(1).max(600) }) },
  responses: {
    200: {
      description: "The image",
      content: { "image/jpeg": { schema: z.string().openapi({ format: "binary" }) } },
    },
    404: errorResponse("not_found: the link is invalid or expired, or the photograph was deleted"),
  },
});

export function registerChatPhoto(app: App): void {
  app.openapi(photoRoute, async (c) => {
    const { linkSigningKey } = c.var.config.settings.tryon;
    const held = await linkedPhoto(c.env.DB, linkSigningKey, c.req.valid("param").token, c.var.deps.now());
    const photo = held === null ? null : await c.env.CLIENT_PHOTOS.get(held.key);
    if (held === null || photo === null) return refuse(c, "not_found");
    return c.body(photo.body, 200, {
      "Content-Type": held.type,
      "Content-Length": String(photo.size),
      "Cache-Control": "private, no-store",
    });
  });
}
