// The WhatsApp flows as they stand, behind Access (Growth; docs/decisions/0436-flows-as-data.md). Read only.

import { z } from "@hono/zod-openapi";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { flowInFull, listFlows, type Flow } from "../../domain/flows/flows.ts";
import { deleteFlow } from "../../domain/flows/publishing.ts";
import { stepMessages } from "../../domain/flows/step-messages.ts";
import { MESSAGE_CONSENTS } from "../../policy/consents.ts";
import { FLOW_EVENTS, FlowDefinition, StepLocks } from "../../policy/flows.ts";

const ProblemsSchema = z.array(z.string()).openapi({
  description:
    "What is wrong with it, for whoever mends it; empty for one that can be walked from its start to an end.",
});

const flowFields = {
  id: z.string(),
  name: z.string(),
  on: z.boolean(),
  locked: z.boolean().openapi({ description: "Whether no one may change it (docs/decisions/0437-locked-flows.md)." }),
  problems: ProblemsSchema,
  in_it: z.union([z.number().int(), z.null()]).openapi({
    description:
      "How many clients are in it now, from what starts it on; null for a flow that holds nobody, whose messages go at once.",
  }),
};

const publishedFields = {
  published_at: z.union([z.iso.datetime(), z.null()]).openapi({ description: "Null for the draft." }),
  published_by: z.union([z.string(), z.null()]).openapi({
    description: "Null for the draft, and for a version a release brought.",
  }),
};

const FlowSummarySchema = z
  .object({
    ...flowFields,
    starts: z.array(z.enum(FLOW_EVENTS)).openapi({
      description: "What starts the version in force, or the draft where none is published; so with the next two.",
    }),
    only_for: FlowDefinition.shape.only_for,
    messages: z.array(z.string()).openapi({ description: "The message each step sends, in the order of the steps." }),
    calls: z.number().int().openapi({ description: "How many of its steps call the client." }),
    awaiting: z.number().int().openapi({ description: "How many of its messages WhatsApp has not approved." }),
    version: z.union([z.number().int(), z.null()]).openapi({ description: "The version in force, if any." }),
    ...publishedFields,
    draft: z.union([z.number().int(), z.null()]).openapi({ description: "The draft's number; null without one." }),
  })
  .strict()
  .openapi("FlowSummary");

const FlowVersionSchema = z
  .object({
    version: z.number().int(),
    ...publishedFields,
    definition: z
      .union([z.object(FlowDefinition.shape).strict().openapi("FlowDefinition"), z.null()])
      .openapi({ description: "Null where its row cannot be read." }),
    problems: ProblemsSchema,
    swapped: z.array(z.object({ step: z.string(), before: z.string() }).strict()).openapi({
      description: "The waits out of order as the settings stand: each ends after the one it should come before.",
    }),
  })
  .strict()
  .openapi("FlowVersion");

const StepWordsSchema = z
  .object({
    body: z.string(),
    buttons: z.array(z.string()).openapi({
      description: "What each of its buttons says, in order, but the one that stops messages.",
    }),
    stop: z.union([z.string(), z.null()]).openapi({
      description: "What its button that stops messages says; null for one without it.",
    }),
  })
  .strict()
  .openapi("FlowMessageWords");

const StepMessageSchema = z
  .object({
    template: z.string().openapi({ description: "The message, as a step's `template` names it." }),
    approved: z.boolean().openapi({ description: "Whether WhatsApp has approved it; one it has not is not sent." }),
    consent: z.union([z.enum(MESSAGE_CONSENTS), z.null()]).openapi({
      description: "What the client must have said yes to for it to go; null where nothing is needed.",
    }),
    en: z.union([StepWordsSchema, z.null()]).openapi({
      description: "Null for a sign-in code, whose words are WhatsApp's own.",
    }),
    hi: z.union([StepWordsSchema, z.null()]).openapi({ description: "Null where no Hindi is written." }),
    hi_approved: z.boolean().openapi({
      description: "Whether WhatsApp has approved the Hindi; until it has, everyone gets the English.",
    }),
  })
  .strict()
  .openapi("FlowMessage");

const FlowSchema = z
  .object({
    ...flowFields,
    step_locks: z.union([StepLocks, z.null()]).openapi({
      description:
        "The steps no edit may change: all of one, or its place alone. Null where they cannot be read, so none may be.",
    }),
    version: z.union([z.number().int(), z.null()]).openapi({ description: "The version in force, if any." }),
    versions: z.array(FlowVersionSchema).openapi({ description: "Every version, newest first; the draft among them." }),
    links: z
      .array(
        z
          .object({
            setting: z.string(),
            key: z.string().optional(),
            value: z.union([z.number(), z.null()]).openapi({ description: "Null where the link names no number." }),
          })
          .strict(),
      )
      .openapi({ description: "What each setting a length links to stands at now." }),
    reminder_hour: z.union([z.number().int(), z.null()]).openapi({
      description: "The hour in India `from_reminder_hour` stands for now, but in a city with an hour of its own.",
    }),
    messages: z.array(StepMessageSchema).openapi({
      description:
        "What each message of the version in force and of the draft says now, its variables filled with made-up samples.",
    }),
    waiting: z.record(z.string(), z.number().int()).openapi({
      description:
        "How many clients stand at each step of the version in force, by step, one who has just started it at the first wait still to come; one still on another version is in none.",
    }),
  })
  .strict()
  .openapi("Flow");

const listRoute = opsRoute({
  method: "get",
  path: "/api/flows",
  summary: "Every flow of messages to clients, with what starts it and its version in force",
  responses: {
    200: {
      description: "The flows, in the list's order",
      ...json(
        z
          .object({ flows: z.array(FlowSummarySchema) })
          .strict()
          .openapi("Flows"),
      ),
    },
  },
});

const flowRoute = opsRoute({
  method: "get",
  path: "/api/flows/{id}",
  summary: "One flow, with the steps of every version it has had",
  request: { params: z.object({ id: z.string().min(1).max(64) }) },
  responses: {
    200: { description: "The flow", ...json(z.object({ flow: FlowSchema }).strict().openapi("FlowAnswer")) },
    404: errorResponse("not_found"),
  },
});

const deleteRoute = opsRoute({
  method: "delete",
  path: "/api/flows/{id}",
  summary: "Delete a flow never published, which nobody was ever in",
  request: { params: z.object({ id: z.string().min(1).max(64) }) },
  responses: {
    204: { description: "Deleted" },
    404: errorResponse("not_found"),
    409: errorResponse("not_changeable: it was published once, or a release brought it; switch it off instead"),
  },
});

const shownOf = ({ in_force, draft }: Flow): FlowDefinition | null => (in_force ?? draft)?.definition ?? null;

function summaryOf(flow: Flow, unapproved: ReadonlySet<string>) {
  const { id, name, on, locked, in_force, draft, problems, in_it } = flow;
  const definition = shownOf(flow);
  const messages = definition?.steps.flatMap((step) => (step.kind === "message" ? [step.template] : [])) ?? [];
  return {
    id,
    name,
    on,
    locked,
    problems,
    in_it,
    starts: definition?.starts.map(({ event }) => event) ?? [],
    only_for: definition?.only_for ?? [],
    messages,
    awaiting: messages.filter((template) => unapproved.has(template)).length,
    calls: definition?.steps.filter(({ kind }) => kind === "call").length ?? 0,
    version: in_force?.version ?? null,
    published_at: in_force?.published_at ?? null,
    published_by: in_force?.published_by ?? null,
    draft: draft?.version ?? null,
  };
}

export function registerOpsFlows(app: App): void {
  app.openapi(listRoute, async (c) => {
    const flows = await listFlows(c.env.DB, c.var.deps.now(), c.var.log);
    const said = await stepMessages(
      c.env.DB,
      flows.flatMap((flow) => shownOf(flow) ?? []),
    );
    const unapproved = new Set(said.flatMap(({ template, approved }) => (approved ? [] : [template])));
    return c.json({ flows: flows.map((flow) => summaryOf(flow, unapproved)) }, 200);
  });

  app.openapi(flowRoute, async (c) => {
    const flow = await flowInFull(c.env.DB, c.req.valid("param").id, c.var.deps.now(), c.var.log);
    if (flow === null) return refuse(c, "not_found");
    const { in_force, draft: _, ...shown } = flow;
    const version = in_force?.version ?? null;
    return c.json({ flow: { ...shown, version } }, 200);
  });

  app.openapi(deleteRoute, async (c) => {
    const by = { actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() };
    const deleted = await deleteFlow(c.env.DB, { id: c.req.valid("param").id, ...by });
    if (deleted === "deleted") return c.body(null, 204);
    return refuse(c, deleted === "gone" ? "not_found" : "not_changeable");
  });
}
