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
import { switchFlow } from "../../domain/flows/switching.ts";
import { changesIn, flowInFull, listFlows, type Flow } from "../../domain/flows/flows.ts";
import { stepMessages } from "../../domain/flows/step-messages.ts";
import { callsToApprove } from "../../domain/flows/call-wordings.ts";
import { wordingStandings } from "../../domain/messages/wordings.ts";
import { MESSAGE_CONSENTS } from "../../policy/consents.ts";
import { FLOW_EVENTS, FlowDefinition, StepLocks } from "../../policy/flows.ts";
import { mostPressing, WORDING_STANDINGS, type WordingStanding } from "../../policy/wording-standings.ts";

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
    new_words: z.union([z.enum(WORDING_STANDINGS), z.null()]).openapi({
      description: "Where its messages' new words stand, the most pressing of them; null where none has any.",
    }),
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
    new_words: z.union([z.enum(WORDING_STANDINGS), z.null()]).openapi({
      description: "Where its new words stand; null where it has none.",
    }),
  })
  .strict()
  .openapi("FlowMessage");

/** A step, path or fall-off a change or a fault is of, by its ID, for the page to name. */
const Named = z.string();
const Path = z.number().int();
/** The way a step was put on: after a step or on a branch's path, first on a path aside, or of a fall-off's own. */
const PutOnSchema = z.union([
  z.object({ step: z.union([Named, z.null()]), path: z.union([Path, z.literal("past"), z.null()]) }).strict(),
  z.object({ aside: Named }).strict(),
  z.object({ fall: Named }).strict(),
  z.null(),
]);
const ChangeSchema = z
  .union([
    z.object({ change: z.enum(["added", "moved"]), step: Named, on: PutOnSchema }).strict(),
    z
      .object({
        change: z.enum(["removed", "until", "past", "goes", "late", "unless", "off", "call", "paths_order"]),
        step: Named,
      })
      .strict(),
    z.object({ change: z.enum(["aside_named", "aside_leads"]), aside: Named }).strict(),
    z
      .object({ change: z.literal("leads"), step: z.union([Named, z.null()]), path: z.union([Path, z.null()]) })
      .strict(),
    z.object({ change: z.enum(["path_added", "path_removed", "path_asks"]), step: Named, path: Path }).strict(),
    z.object({ change: z.enum(["fall_added", "fall_removed", "fall_changed"]), fall: Named }).strict(),
  ])
  .openapi("FlowChange");

const FaultSchema = z
  .union([
    z.object({ check: z.literal("waits"), step: Named, before: Named }).strict(),
    z.object({ check: z.literal("nowhere"), of: z.enum(["step", "fall", "aside"]), id: Named }).strict(),
    z.object({ check: z.enum(["unreached", "launches", "approved"]), step: Named }).strict(),
    z.object({ check: z.literal("new_words"), step: Named, standing: z.enum(WORDING_STANDINGS) }).strict(),
    z.object({ check: z.literal("untrue"), step: Named, word: z.string(), wait: z.union([Named, z.null()]) }).strict(),
    z.object({ check: z.literal("words"), step: Named, problem: z.string() }).strict(),
    z.object({ check: z.literal("whole"), problem: z.string() }).strict(),
  ])
  .openapi("FlowFault");

const DraftStateSchema = z
  .object({
    changes: z.array(ChangeSchema).openapi({ description: "What it changes of the version in force." }),
    faults: z.array(FaultSchema).openapi({ description: "What stops it being published; none where it may be." }),
    edited_by: z.union([z.string(), z.null()]),
    edited_at: z.union([z.iso.datetime(), z.null()]),
  })
  .strict()
  .openapi("FlowDraft");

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
    calls_to_approve: z.array(z.string()).openapi({
      description: "The calls whose new words no one has approved, by their step's ID.",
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

const publishRoute = opsRoute({
  method: "post",
  path: "/api/flows/{id}/publish",
  summary:
    "Put a flow's draft in force for whoever starts it from now; a client part-way finishes on the version they started",
  request: { params, body: MarkedBody },
  responses: {
    ...answered,
    404: errorResponse("not_found"),
    409: errorResponse(`${MOVED}; ${LOCKED}; not_ready: a check stops it, and fields names each`),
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
      ...json(z.object({ on: z.boolean(), stop_them: z.boolean() }).strict().openapi("FlowSwitch")),
    },
  },
  responses: {
    ...answered,
    404: errorResponse("not_found"),
    409: errorResponse("superseded: it is so already; not_changeable: no one may change it"),
  },
});

const shownOf = ({ in_force, draft }: Flow): FlowDefinition | null => (in_force ?? draft)?.definition ?? null;

interface Standings {
  readonly unapproved: ReadonlySet<string>;
  readonly newWords: ReadonlyMap<string, WordingStanding>;
  /** The calls whose new words no one has approved, by flow. */
  readonly calls: ReadonlyMap<string, ReadonlySet<string>>;
}

function summaryOf(flow: Flow, { unapproved, newWords, calls }: Standings) {
  const { id, name, on, locked, in_force, draft, problems, in_it } = flow;
  const definition = shownOf(flow);
  const messages = definition?.steps.flatMap((step) => (step.kind === "message" ? [step.template] : [])) ?? [];
  // One switched off waits on nobody: its card says nothing of its new words, and publishing asks nothing of them.
  const going = definition?.steps.flatMap((step) =>
    step.kind === "message" && step.off !== true ? [step.template] : [],
  );
  const drafted = definition?.steps.filter(
    (step) => step.kind === "call" && step.off !== true && calls.get(id)?.has(step.id),
  );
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
    new_words: mostPressing([
      ...(going ?? []).flatMap((template) => newWords.get(template) ?? []),
      ...(drafted ?? []).map(() => "draft" as const),
    ]),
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
    const published = await publishDraft(c.env.DB, editOf(c, id, c.req.valid("json").based_on), c.var.log);
    if (published.kind === "faults") {
      return refuse(c, "not_ready", [...new Set(published.faults.map(({ check }) => check))]);
    }
    if (published.kind !== "done") return refuse(c, REFUSALS[published.kind]);
    const body = await flowBody(c, id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });
}

export function registerOpsFlows(app: App): void {
  registerDrafts(app);

  app.openapi(switchRoute, async (c) => {
    const { id } = c.req.valid("param");
    const by = { actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() };
    const { kind } = await switchFlow(c.env.DB, { id, ...c.req.valid("json"), ...by }, c.var.log);
    if (kind !== "done") return refuse(c, REFUSALS[kind]);
    const body = await flowBody(c, id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });

  app.openapi(listRoute, async (c) => {
    const flows = await listFlows(c.env.DB, c.var.deps.now(), c.var.log);
    const definitions = flows.flatMap((flow) => shownOf(flow) ?? []);
    const [{ messages: said }, newWords, calls] = await Promise.all([
      stepMessages(c.env.DB, definitions),
      wordingStandings(c.env.DB),
      callsToApprove(c.env.DB),
    ]);
    const unapproved = new Set(said.flatMap(({ template, approved }) => (approved ? [] : [template])));
    return c.json({ flows: flows.map((flow) => summaryOf(flow, { unapproved, newWords, calls })) }, 200);
  });

  app.openapi(flowRoute, async (c) => {
    const body = await flowBody(c, c.req.valid("param").id);
    return body === null ? refuse(c, "not_found") : c.json(body, 200);
  });
}
