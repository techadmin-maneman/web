// The messages waiting on us, behind Access (docs/decisions/0388-every-message-in-the-chat.md): what every console page
// says of them, and the phone that rings for them.

import { z } from "@hono/zod-openapi";
import { opsRoute } from "../../http/session-routes.ts";
import type { App } from "../../http/context.ts";
import { staffMemberOf } from "../../http/audit.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { routeReach } from "../../http/staff-access.ts";
import { CityAsked } from "../schemas/city.ts";
import { dropStaffPhone, keepStaffPhone, messagesWaiting } from "../../domain/care/message-alerts.ts";
import { narrowedTo } from "../../policy/access.ts";
import { PRIORITY_REASONS } from "../../policy/message-alerts.ts";
import { arePushKeys } from "../../providers/push-payload.ts";
import { isPushEndpoint } from "../../providers/web-push.ts";

const PrioritySchema = z
  .object({
    conversation_id: z.string(),
    name: z
      .union([z.string(), z.null()])
      .openapi({ description: "Null for a number we don't know; empty for someone who has given no name." }),
    mobile: z.string().openapi({ description: "The number the chat came from." }),
    reason: z.enum(PRIORITY_REASONS).openapi({ description: "Why it comes first." }),
    since: z.iso.datetime().openapi({ description: "The client's last message, unanswered since." }),
  })
  .strict()
  .openapi("PriorityMessage");

const waitingRoute = opsRoute({
  method: "get",
  path: "/api/message-alerts",
  summary: "The messages waiting on us: the priority ones the caller is told of, and how many wait",
  request: { query: z.object({ city: CityAsked }) },
  responses: {
    200: {
      description: "The messages",
      ...json(
        z
          .object({
            rings: z.boolean().openapi({
              description: "Whether messages ring the caller's phones: they are on the Care team, or an admin.",
            }),
            priority: z.array(PrioritySchema).openapi({
              description:
                "The priority chats the caller is told of now, the longest waiting first: while on shift, or with " +
                "no phone of anyone on shift to ring, at once; else after 15 minutes with no reply.",
            }),
            waiting: z
              .number()
              .int()
              .openapi({ description: "How many chats wait on us in the cities the caller's roles reach." }),
            urgent: z.boolean().openapi({ description: "Whether one of those is a priority, or past its reply time." }),
            push_key: z.union([z.string(), z.null()]).openapi({
              description: "The key a phone subscribes to pushes with; null where pushes are not set up.",
            }),
          })
          .strict()
          .openapi("MessageAlerts"),
      ),
    },
  },
});

const PhoneBody = z
  .object({
    endpoint: z.string().max(2048),
    p256dh: z.string().max(100).openapi({ description: "The phone's own key, in base64url, as its browser gives it." }),
    auth: z.string().max(50).openapi({ description: "Its secret beside that key, the same way." }),
  })
  .strict();

const phoneRoute = opsRoute({
  method: "post",
  path: "/api/message-alerts/phone",
  summary: "This phone rings for the messages waiting on us, by its push service's address and its own keys",
  request: { body: { required: true, ...json(PhoneBody.openapi("AlertsPhone")) } },
  responses: {
    204: { description: "Kept" },
    400: errorResponse("invalid_request: endpoint is not a push service's address, or the keys are not a phone's"),
    403: errorResponse("not_permitted: the caller is not on the Staff list"),
  },
});

const phoneOffRoute = opsRoute({
  method: "post",
  path: "/api/message-alerts/phone/off",
  summary: "This phone rings no more for the caller, by its push service's address; nothing where it did not",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({ endpoint: z.string().max(2048) })
          .strict()
          .openapi("AlertsPhoneOff"),
      ),
    },
  },
  responses: { 204: { description: "It rings no more" } },
});

export function registerOpsMessageAlerts(app: App): void {
  app.openapi(waitingRoute, async (c) => {
    const { careHours: hours } = await opsInputs(c);
    const reached = narrowedTo(await routeReach(c), c.req.valid("query").city);
    const alerts = await messagesWaiting(c.env.DB, {
      me: staffMemberOf(c)?.id ?? "",
      cities: reached.kind === "everywhere" ? undefined : [...reached.cities],
      now: c.var.deps.now(),
      hours,
    });
    return c.json({ ...alerts, push_key: c.var.config.settings.push?.publicKey ?? null }, 200);
  });

  app.openapi(phoneRoute, async (c) => {
    const { endpoint, ...keys } = c.req.valid("json");
    if (!isPushEndpoint(endpoint)) return refuse(c, "invalid_request", ["endpoint"]);
    if (!arePushKeys(keys)) return refuse(c, "invalid_request", ["p256dh", "auth"]);
    const email = staffMemberOf(c)?.id ?? "";
    const kept = await keepStaffPhone(c.env.DB, { email, endpoint, keys, now: c.var.deps.now() });
    return kept ? c.body(null, 204) : refuse(c, "not_permitted");
  });

  app.openapi(phoneOffRoute, async (c) => {
    const email = staffMemberOf(c)?.id ?? "";
    await dropStaffPhone(c.env.DB, { email, endpoint: c.req.valid("json").endpoint });
    return c.body(null, 204);
  });
}
