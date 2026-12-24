// The WhatsApp flows, behind Access (Growth; docs/decisions/0436-flows-as-data.md): as they stand, and a draft of one kept,
// discarded and published.

import { z } from "@hono/zod-openapi";
import { actorOf } from "../../http/audit.ts";
import type { Context } from "hono";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { discardDraft, publishDraft, saveDraft } from "../../domain/flows/drafts.ts";
import { addFlow, copyFlow, emptyFlow, renameFlow } from "../../domain/flows/making.ts";
import { deleteFlow } from "../../domain/flows/publishing.ts";
import { switchFlow } from "../../domain/flows/switching.ts";
import { changesIn, flowInFull, listFlows, type Flow } from "../../domain/flows/flows.ts";
import { stepMessages } from "../../domain/flows/step-messages.ts";
import { MESSAGE_CONSENTS } from "../../policy/consents.ts";
import { unansweredInMade } from "../../policy/flow-answers.ts";
import { LONGEST_NAME, madeEditProblems } from "../../policy/flow-edits.ts";
import { FLOW_EVENTS, FlowDefinition, StepLocks } from "../../policy/flows.ts";
import { DraftStateSchema, nameUpTo } from "./flows.schemas.ts";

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
    draft_changes: z.union([z.number().int(), z.null()]).openapi({
      description: "How many changes the draft holds; null without one, or where it cannot be read.",
    }),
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
    name: z.union([z.string(), z.null()]).openapi({
      description: "What ops call one they wrote; null for one of the code's.",
    }),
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
    on_older: z.number().int().openapi({
      description: "How many clients are still on a version before the one in force, which they finish on.",
    }),
    mark: z.union([z.string(), z.null()]).openapi({
      description:
        "What an edit made now is made from, to send back with it as based_on; null for a flow of no version.",
    }),
    draft_state: z.union([DraftStateSchema, z.null()]).openapi({ description: "Null without a draft." }),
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

const Edited = { based_on: z.string().regex(/^[0-9a-f]{64}$/) };
const params = z.object({ id: z.string().min(1).max(64) });
const MOVED = "superseded: someone changed or published it since; read the flow again";
const LOCKED = "not_changeable: no one may change it, or its version in force cannot be read";
const answered = { 200: { description: "The flow as it is now", ...json(z.object({ flow: FlowSchema }).strict()) } };

const draftRoute = opsRoute({
  method: "post",
  path: "/api/flows/{id}/draft",
  summary: "Keep an edit as the flow's draft, which nothing is sent from; one that changes nothing leaves no draft",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({ ...Edited, definition: z.object(FlowDefinition.shape).strict() })
          .strict()
          .openapi("FlowEdit"),
      ),
    },
  },
  responses: {
    ...answered,
    400: errorResponse("invalid_request: it changes what is locked, or holds what no flow may; fields says what"),
    404: errorResponse("not_found"),
    409: errorResponse(`${MOVED}; ${LOCKED}`),
  },
});

const MarkedBody = { required: true, ...json(z.object(Edited).strict().openapi("FlowDraftNamed")) };

const discardRoute = opsRoute({
  method: "post",
  path: "/api/flows/{id}/discard",
  summary: "Take a flow's draft back, and leave the version in force as it is",
  request: { params, body: MarkedBody },
  responses: { ...answered, 404: errorResponse("not_found"), 409: errorResponse(`${MOVED}; ${LOCKED}`) },
});

const OtherFlows = z
  .record(z.string(), z.enum(["on", "off"]))
  .optional()
  .openapi({ description: "Whether each other flow that starts from the same thing stays on, by its ID." });

const PublishBody = {
  required: true,
  ...json(
    z
      .object({ ...Edited, others: OtherFlows })
      .strict()
      .openapi("FlowPublish"),
  ),
};

const publishRoute = opsRoute({
  method: "post",
  path: "/api/flows/{id}/publish",
  summary:
    "Put a flow's draft in force for whoever starts it from now; a client part-way finishes on the version they started",
  request: { params, body: PublishBody },
  responses: {
    ...answered,
    404: errorResponse("not_found"),
    409: errorResponse(
      `${MOVED}; ${LOCKED}; not_ready: a check stops it, and fields names each; shares_start: fields names the flows on that start from the same thing`,
    ),
  },
});

const switchRoute = opsRoute({
  method: "post",
  path: "/api/flows/{id}/switch",
  summary: "Switch a flow on or off; off, whoever is in it finishes, or is stopped too",
  request: {
    params,
    body: {
      required: true,
      ...json(z.object({ on: z.boolean(), stop_them: z.boolean(), others: OtherFlows }).strict().openapi("FlowSwitch")),
    },
  },
  responses: {
    ...answered,
    404: errorResponse("not_found"),
    409: errorResponse(
      "superseded: it is so already; not_changeable: no one may change it, or it was never published; shares_start: fields names the flows on that start from the same thing",
    ),
  },
});

const Name = nameUpTo(LONGEST_NAME);
const NAME_TAKEN = "name_taken: another flow has that name";

const addRoute = opsRoute({
  method: "post",
  path: "/api/flows",
  summary: "Add a flow, empty but for what starts it and whom it is for; nothing is sent from it until it is published",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({ name: Name, starts: FlowDefinition.shape.starts, only_for: FlowDefinition.shape.only_for })
          .strict()
          .openapi("NewFlow"),
      ),
    },
  },
  responses: {
    201: { description: "The flow", ...json(z.object({ flow: FlowSchema }).strict()) },
    400: errorResponse("invalid_request: something no flow may start from or be only for; fields says what"),
    409: errorResponse(NAME_TAKEN),
  },
});

const copyRoute = opsRoute({
  method: "post",
  path: "/api/flows/{id}/copy",
  summary: "Copy a flow under a name of its own, never published, with messages of its own from the start",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({
            name: Name,
            names: z.record(z.string(), nameUpTo(100)).openapi({
              description: "What to call the copy of each message of the app's own, by the step that sends it.",
            }),
          })
          .strict()
          .openapi("FlowCopy"),
      ),
    },
  },
  responses: {
    201: { description: "The copy", ...json(z.object({ flow: FlowSchema }).strict()) },
    400: errorResponse("invalid_request: fields names the steps whose message has no name"),
    404: errorResponse("not_found"),
    409: errorResponse(`${NAME_TAKEN}; not_changeable: some of it is locked, so it is not copied`),
  },
});

const renameRoute = opsRoute({
  method: "post",
  path: "/api/flows/{id}/rename",
  summary: "Give a flow another name",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({ was: z.string().openapi({ description: "The name it was read with." }), name: Name })
          .strict()
          .openapi("FlowRename"),
      ),
    },
  },
  responses: {
    ...answered,
    404: errorResponse("not_found"),
    409: errorResponse(
      `${NAME_TAKEN}; superseded: someone renamed it since; read the flow again; not_changeable: no one may change it`,
    ),
  },
});

const deleteRoute = opsRoute({
  method: "delete",
  path: "/api/flows/{id}",
  summary: "Delete a flow never published, which nobody was ever in",
  request: { params },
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
    draft_changes: changesIn(flow),
  };
}

/** The flow as the page reads it; null for none of that ID. */
async function flowBody(c: Context<AppEnv>, id: string) {
  const flow = await flowInFull(c.env.DB, id, c.var.deps.now(), c.var.log);
  if (flow === null) return null;
  const { in_force, draft: _, ...shown } = flow;
  return { flow: { ...shown, version: in_force?.version ?? null } };
}

const REFUSALS = { gone: "not_found", locked: "not_changeable", moved: "superseded" } as const;

function registerDrafts(app: App): void {
  const editOf = (c: Context<AppEnv>, id: string, based_on: string) => ({
    id,
    based_on,
    actor: actorOf(c),
    requestId: c.var.requestId,
    now: c.var.deps.now(),
  });

  app.openapi(draftRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { based_on, definition } = c.req.valid("json");
    const saved = await saveDraft(c.env.DB, { ...editOf(c, id, based_on), definition });
    if (saved.kind === "refused") return refuse(c, "invalid_request", saved.problems);
    if (saved.kind !== "done") return refuse(c, REFUSALS[saved.kind]);
    const body = await flowBody(c, id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });

  app.openapi(discardRoute, async (c) => {
    const { id } = c.req.valid("param");
    const discarded = await discardDraft(c.env.DB, editOf(c, id, c.req.valid("json").based_on));
    if (discarded.kind !== "done") return refuse(c, REFUSALS[discarded.kind]);
    const body = await flowBody(c, id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });

  app.openapi(publishRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { based_on, others = {} } = c.req.valid("json");
    const published = await publishDraft(c.env.DB, { ...editOf(c, id, based_on), others }, c.var.log);
    if (published.kind === "unchosen") return refuse(c, "shares_start", [...published.flows]);
    if (published.kind === "faults") {
      return refuse(c, "not_ready", [...new Set(published.faults.map(({ check }) => check))]);
    }
    if (published.kind !== "done") return refuse(c, REFUSALS[published.kind]);
    const body = await flowBody(c, id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });
}

const byOf = (c: Context<AppEnv>) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

/** A flow just written, as the page reads it. */
async function writtenBody(c: Context<AppEnv>, id: string) {
  const body = await flowBody(c, id);
  if (body === null) throw new Error("the flow just written is not there");
  return body;
}

function registerMaking(app: App): void {
  app.openapi(addRoute, async (c) => {
    const given = c.req.valid("json");
    const definition = emptyFlow(given);
    const problems = [...madeEditProblems(definition), ...unansweredInMade(definition)];
    if (problems.length > 0) return refuse(c, "invalid_request", problems);
    const added = await addFlow(c.env.DB, given, byOf(c));
    if (added.kind === "taken") return refuse(c, "name_taken");
    return c.json(await writtenBody(c, added.id), 201);
  });

  app.openapi(copyRoute, async (c) => {
    const copied = await copyFlow(c.env.DB, { from: c.req.valid("param").id, ...c.req.valid("json") }, byOf(c));
    if (copied.kind === "gone") return refuse(c, "not_found");
    if (copied.kind === "locked") return refuse(c, "not_changeable");
    if (copied.kind === "taken") return refuse(c, "name_taken");
    if (copied.kind === "unnamed") return refuse(c, "invalid_request", [...copied.steps]);
    return c.json(await writtenBody(c, copied.id), 201);
  });

  app.openapi(renameRoute, async (c) => {
    const { id } = c.req.valid("param");
    const renamed = await renameFlow(c.env.DB, { id, ...c.req.valid("json") }, byOf(c));
    if (renamed === "taken") return refuse(c, "name_taken");
    if (renamed !== "renamed") return refuse(c, REFUSALS[renamed]);
    const body = await flowBody(c, id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });
}

export function registerOpsFlows(app: App): void {
  registerDrafts(app);
  registerMaking(app);

  app.openapi(switchRoute, async (c) => {
    const { id } = c.req.valid("param");
    const by = { actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() };
    const { others = {}, ...turned } = c.req.valid("json");
    const switched = await switchFlow(c.env.DB, { id, ...turned, others, ...by }, c.var.log);
    if (switched.kind === "unchosen") return refuse(c, "shares_start", [...switched.flows]);
    if (switched.kind !== "done") return refuse(c, REFUSALS[switched.kind]);
    const body = await flowBody(c, id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });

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
    const body = await flowBody(c, c.req.valid("param").id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });

  app.openapi(deleteRoute, async (c) => {
    const by = { actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() };
    const deleted = await deleteFlow(c.env.DB, { id: c.req.valid("param").id, ...by });
    if (deleted === "deleted") return c.body(null, 204);
    return refuse(c, deleted === "gone" ? "not_found" : "not_changeable");
  });
}
