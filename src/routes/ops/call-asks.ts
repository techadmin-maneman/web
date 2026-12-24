// Whether a number nobody has proved may be rung, decided from its task (Growth; docs/decisions/0446-who-may-be-called.md).

import { z } from "@hono/zod-openapi";
import { askShown } from "../../domain/calls/ask-task.ts";
import { decideAsk } from "../../domain/calls/decide-ask.ts";
import { LEAD_SOURCES } from "../../domain/clients/lead-since.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { withinRouteReach } from "../../http/staff-access.ts";
import { decidingTasks } from "../../http/task-board.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";

const params = z.object({ id: z.string().min(1).max(64) });

const askRoute = opsRoute({
  method: "get",
  path: "/api/call-asks/{id}",
  summary: "What Growth decide by, of a call to a number nobody has proved",
  request: { params },
  responses: {
    200: {
      description: "Who left the number, how, and what the call would say to them",
      ...json(
        z
          .object({
            mobile: z.string(),
            channel: z.enum(CHANNEL_CODES),
            campaign: z.string().nullable(),
            left: z
              .union([z.object({ at: z.iso.datetime(), source: z.enum(LEAD_SOURCES) }).strict(), z.null()])
              .openapi({ description: "When they last left their details with us, and where; null for never." }),
            pincode: z.string().nullable(),
            city: z.string().nullable(),
            loss_extent: z.string().nullable(),
            says: z
              .object({ en: z.string().nullable(), hi: z.string().nullable() })
              .strict()
              .openapi({ description: "The call's script in each language as they would hear it; null for none." }),
          })
          .strict()
          .openapi("CallAsk"),
      ),
    },
    404: errorResponse(
      "not_found: nothing asked by that ID in the caller's cities, it ended an hour ago or more, or their number has gone",
    ),
  },
});

const decisionRoute = opsRoute({
  method: "post",
  path: "/api/call-asks/{id}/decision",
  summary: "Say whether our assistant may call a number nobody has proved: the first answer stands",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({ decision: z.enum(["call", "dont_call"]) })
          .strict()
          .openapi("CallDecision"),
      ),
    },
  },
  responses: {
    200: {
      description: "How it stands: this answer or an earlier one, or why there is nothing left to answer",
      ...json(
        z
          .object({
            outcome: z.enum(["call", "dont_call", "proved", "stopped", "passed", "let_go"]).openapi({
              description:
                "proved: they proved the number. stopped: they asked us not to call. passed: the time for the call has. let_go: the call is wanted no longer, or their number changed.",
            }),
            decided_by: z
              .string()
              .nullable()
              .openapi({ description: "The e-mail of whoever answered; null for nobody." }),
          })
          .strict(),
      ),
    },
    400: errorResponse("invalid_request: no such answer"),
    404: errorResponse("not_found: nothing asked by that ID in the caller's cities, or their record is erased"),
  },
});

export function registerOpsCallAsks(app: App): void {
  app.openapi(askRoute, async (c) => {
    const { id } = c.req.valid("param");
    const shown = (await withinRouteReach(c, "call_ask", id)) ? await askShown(c.env.DB, id, c.var.deps.now()) : null;
    return shown === null ? refuse(c, "not_found") : c.json(shown, 200);
  });

  app.openapi(decisionRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "call_ask", id))) return refuse(c, "not_found");
    const stands = await decidingTasks(c, { record: "call_ask", id }, () =>
      decideAsk(c.env.DB, {
        id,
        answer: c.req.valid("json").decision,
        actor: actorOf(c),
        requestId: c.var.requestId,
        now: c.var.deps.now(),
      }),
    );
    if (stands === null) return refuse(c, "not_found");
    return c.json({ outcome: stands.outcome, decided_by: stands.decidedBy }, 200);
  });
}
