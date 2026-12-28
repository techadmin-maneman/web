// A person's Timeline, the first tab of their page in the console (src/domain/timeline/timeline.ts), behind Access: a
// lead's and a client's alike, to whoever may open the page.

import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { LED_TO } from "../../domain/calls/call-tasks.ts";
import { TOLD_LATE } from "../../domain/calls/came-of-calls.ts";
import { callTranscript } from "../../domain/timeline/call-lines.ts";
import { LEAD_SOURCES, ORDER_EVENTS, STAGE_EVENTS, TIMELINE_SIDES, VISIT_EVENTS } from "../../domain/timeline/lines.ts";
import { REFUND_REASONS } from "../../domain/money/custom-order-refunds.ts";
import { timelineOf } from "../../domain/timeline/timeline.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach } from "../../http/staff-access.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { groupsSeenOf } from "../../http/task-board.ts";
import { VOICES } from "../../policy/call-kinds.ts";
import { ASK_OUTCOMES, TOLD_RESULTS } from "../../policy/calls.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";
import { CONSENT_PURPOSES, CONSENT_SOURCES, CONSENT_STATES } from "../../policy/consents.ts";
import { ASK_TYPES } from "../../policy/flow-asks.ts";
import { CONTACT_OUTCOMES, CONTACT_WAYS } from "../../policy/leads.ts";
import { TASK_EXIT_HOWS, TASK_GROUPS } from "../../policy/tasks.ts";
import { toldToUsFields } from "../schemas/calls-to-us.ts";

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
        "Whose it was: the client; a member of staff, by e-mail; a technician, by name; our assistant, on a call; or nobody we can name.",
    }),
};

const found = z
  .array(
    z
      .object({
        name: z.string(),
        type: z.enum(ASK_TYPES),
        answer: z.union([z.boolean(), z.number(), z.string(), z.null()]),
      })
      .strict(),
  )
  .openapi({ description: "What the call was to find out, with each answer; null for one not known." });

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
        kind: z.literal("call"),
        flow: z.string().openapi({ description: "The name of the flow the assistant called for." }),
        nth: z.number().int().openapi({ description: "Which of the flow's calls it was, from 1." }),
        result: z.enum(TOLD_RESULTS),
        text: words.openapi({ description: "The call in a line or two." }),
        seconds: z.number().int().openapi({ description: "How long they spoke; 0 where nobody did." }),
        tries: z.number().int(),
        tries_most: z.number().int(),
        found,
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("call_to_us"),
        ...toldToUsFields,
        found,
        led_to: z.array(z.object({ group: z.enum([...LED_TO, ...TOLD_LATE]), open: z.boolean() }).strict()).openapi({
          description: "The tasks it left Care, each open while what the call asked for is still to be done.",
        }),
        visit: z
          .union([
            z
              .object({ did: z.enum(["booked", "moved"]), type: visitType, starts_at: instant, cancelled: z.boolean() })
              .strict(),
            z.null(),
          ])
          .openapi({ description: "The visit it booked, else the one it moved, as it stands now; null for neither." }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("call_ask"),
        flow: z.string().openapi({ description: "The name of the flow whose call it was." }),
        nth: z.number().int().openapi({ description: "Which of the flow's calls it was, from 1." }),
        outcome: z.enum(ASK_OUTCOMES).openapi({
          description: "What came of a call to a number nobody had proved; passed is that nobody decided in time.",
        }),
      })
      .strict(),
    z
      .object({
        ...line,
        kind: z.literal("message"),
        message: z.string().openapi({ description: "What the message is, as visit_reminder." }),
        called: words.openapi({ description: "The name ops gave a message they wrote; null for one of ours." }),
        flow: z.string().openapi({ description: "The name of the flow that sent it." }),
        text: words.openapi({ description: "Its words as they went; null for one sent before they were kept." }),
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
        granted: z.boolean().openapi({ description: "For a page loaded before state was answered, which reads it." }),
        state: z.enum(CONSENT_STATES).openapi({ description: "withdrawn takes back a yes; a first no is not_given." }),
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

const transcriptRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/calls/{call_id}/transcript",
  summary: "What was said on a call of the assistant's with the person, for those who may read their chats",
  request: { params: z.object({ id: z.uuid(), call_id: z.string().min(1).max(64) }) },
  responses: {
    200: {
      description: "Its turns, in order; none where nobody spoke",
      ...json(
        z
          .object({
            turns: z.array(z.object({ who: z.enum(["assistant", "person"]), said: z.string() }).strict()),
            voice: z
              .union([z.enum(VOICES), z.null()])
              .openapi({ description: "Whose voice the assistant spoke in; null for a call of no kind" }),
          })
          .strict()
          .openapi("CallTranscript"),
      ),
    },
    404: errorResponse("not_found: no such call of theirs, or no such client within the caller's cities"),
  },
});

export function registerOpsClientTimeline(app: App): void {
  app.openapi(transcriptRoute, async (c) => {
    const { id, call_id } = c.req.valid("param");
    const said = (await clientInReach(c, id)) === null ? null : await callTranscript(c.env.DB, id, call_id);
    return said === null ? refuse(c, "not_found") : c.json(said, 200);
  });

  app.openapi(timelineRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const [taskGroups, inputs] = await Promise.all([groupsSeenOf(c, id), opsInputs(c)]);
    const look = { taskGroups, now: c.var.deps.now(), lapseDays: inputs.taskLapseDays };
    return c.json({ lines: await timelineOf(c.env.DB, id, look) }, 200);
  });
}
