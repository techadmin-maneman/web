// A WhatsApp flow added, copied and renamed, behind Access (Growth; docs/decisions/0436-flows-as-data.md).

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { addFlow, copyFlow, emptyFlow, renameFlow } from "../../domain/flows/making.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { unansweredInMade } from "../../policy/flow-answers.ts";
import { LONGEST_NAME, madeEditProblems } from "../../policy/flow-edits.ts";
import { FlowDefinition } from "../../policy/flows.ts";
import { LONGEST_MESSAGE_NAME } from "../../policy/own-messages.ts";
import { nameUpTo } from "../schemas/names.ts";
import { answered, flowBody, FlowSchema, params, REFUSALS } from "./flows.ts";

const Name = nameUpTo(LONGEST_NAME);
const NAME_TAKEN = "name_taken: another flow has that name";
const madeAnswer = (description: string) => ({
  description,
  ...json(z.object({ flow: FlowSchema }).strict()),
});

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
    201: madeAnswer("The flow"),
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
            names: z.record(z.string(), nameUpTo(LONGEST_MESSAGE_NAME)).openapi({
              description: "What to call the copy of each message of the app's own, by the step that sends it.",
            }),
          })
          .strict()
          .openapi("FlowCopy"),
      ),
    },
  },
  responses: {
    201: madeAnswer("The copy"),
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

const byOf = (c: Context<AppEnv>) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

/** A flow just written, as the page reads it. */
async function writtenBody(c: Context<AppEnv>, id: string) {
  const body = await flowBody(c, id);
  if (body === null) throw new Error("the flow just written is not there");
  return body;
}

export function registerOpsFlowMaking(app: App): void {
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
