// A person's Timeline, the first tab of their page in the console (src/domain/timeline/timeline.ts), behind Access: a
// lead's and a client's alike, to whoever may open the page.

import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { LEAD_SOURCES, ORDER_EVENTS, STAGE_EVENTS, TIMELINE_SIDES, VISIT_EVENTS } from "../../domain/timeline/lines.ts";
import { REFUND_REASONS } from "../../domain/money/custom-order-refunds.ts";
import { timelineOf } from "../../domain/timeline/timeline.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach } from "../../http/staff-access.ts";
import { groupsSeenOf } from "../../http/task-board.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";
import { CONSENT_PURPOSES, CONSENT_SOURCES } from "../../policy/consents.ts";
import { CONTACT_OUTCOMES, CONTACT_WAYS } from "../../policy/leads.ts";
import { TASK_EXIT_HOWS, TASK_GROUPS } from "../../policy/tasks.ts";

const words = z.union([z.string(), z.null()]);
const instant = z.iso.datetime();
const visitType = z.enum(VISIT_TYPES);

const line = {
  id: z.string().openapi({ description: "One line's alone, within its kind." }),
  at: instant,
  by: z
    .object({ side: z.enum(TIMELINE_SIDES), name: words })
    .strict()
    .openapi({
      description:
        "Whose it was: the client; a member of staff, by e-mail; a technician, by name; or nobody we can name.",
    }),
};

const TimelineLineSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        ...line,
        kind: z.literal("contact"),
        way: z.enum(CONTACT_WAYS),
        outcome: z.enum(CONTACT_OUTCOMES),
        text: words,
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("follow_up"),
        due: z.union([instant, z.null()]).openapi({
          description: "When they are contacted next; null where the log kept only that one was set.",
        }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("stage"),
        event: z.enum(STAGE_EVENTS),
        source: z.union([z.enum(LEAD_SOURCES), z.null()]),
        channel: z.union([z.enum(CHANNEL_CODES), z.null()]),
        campaign: words.openapi({
          description: "The campaign link they came through, or were tagged to or off; null for one deleted since.",
        }),
        reason: words.openapi({ description: "Why they were lost, in the list's words." }),
        text: words.openapi({ description: "Of the loss that stands, the objection in their words." }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("chat"),
        on: z.enum(["whatsapp", "instagram"]),
        messages: z.number().int(),
        text: words.openapi({ description: "The day's last message; null for one with no words, as a photo." }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("task"),
        event: z.enum(["opened", "closed"]),
        group: z.enum(TASK_GROUPS),
        text: words.openapi({ description: "The words of a task written by hand." }),
        opened_at: instant,
        how: z
          .enum(TASK_EXIT_HOWS)
          .nullable()
          .openapi({ description: "Of one closed, how it left; null for one opened, or one that left before exits." }),
        reason: words.openapi({ description: "Of one closed by hand, why." }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("visit"),
        event: z.enum(VISIT_EVENTS),
        visit_id: z.string(),
        type: visitType,
        start: instant,
        was_start: z.union([instant, z.null()]).openapi({ description: "Of one moved, when it was to start before." }),
        text: words.openapi({ description: "Why staff cancelled it, or closed it by hand." }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("payment"),
        event: z.enum(["paid", "refunded"]),
        amount: z.number().int().openapi({ description: "In paise, GST included." }),
        method: words,
        reference: words,
        late_fee: z.boolean(),
        visit_type: z.union([visitType, z.null()]),
        text: words.openapi({ description: "Why staff gave it back." }),
        order: z
          .union([z.number().int(), z.null()])
          .openapi({ description: "The number of the custom order it was for; null for anything else." }),
        order_refunded: z
          .union([z.enum(REFUND_REASONS), z.null()])
          .openapi({ description: "Why a custom order was given back." }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("order"),
        event: z.enum(ORDER_EVENTS),
        number: z.number().int(),
        product: z.string(),
        width_in: z.number(),
        length_in: z.number(),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("try_on"),
        stage: words,
        colour: words.openapi({ description: "Null on one made since the site stopped asking." }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("consent"),
        purpose: z.enum(CONSENT_PURPOSES),
        granted: z.boolean(),
        source: z.union([z.enum(CONSENT_SOURCES), z.null()]),
      })
      .strict(),
    z.object({ ...line, kind: z.literal("note"), in_chat: z.boolean(), text: z.string() }).strict(),
  ])
  .openapi("TimelineLine");

const timelineRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/timeline",
  summary: "Everything that has happened with the person, newest first; of the tasks, those the caller's roles see",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: {
      description: "Their lines",
      ...json(
        z
          .object({ lines: z.array(TimelineLineSchema) })
          .strict()
          .openapi("ClientTimeline"),
      ),
    },
    404: errorResponse("not_found: no such client, or the client has been erased or is outside the caller's cities"),
  },
});

export function registerOpsClientTimeline(app: App): void {
  app.openapi(timelineRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    return c.json({ lines: await timelineOf(c.env.DB, id, await groupsSeenOf(c, id)) }, 200);
  });
}
