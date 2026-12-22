// A call with a client, logged from their page (docs/decisions/0434-task-exits.md): what came of it and a note, kept as
// a contact with them is, and the call tasks it dealt with, closed with it. One that did not reach them closes none. A
// lead's is Log a contact (./leads.ts), which asks when to call again or that they are lost.

import { z } from "@hono/zod-openapi";
import { isLead } from "../../domain/clients/leads.ts";
import { contactStatements } from "../../domain/leads/lead-contacts.ts";
import { closedByCallStatements } from "../../domain/ops/task-closures.ts";
import { written } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach, permits } from "../../http/staff-access.ts";
import { clearingTasks, readTheBoard } from "../../http/task-board.ts";
import { taskNeed } from "../../policy/console-routes.ts";
import { CALL_OUTCOMES, CONTACT_NOTE_MAX } from "../../policy/leads.ts";
import { CALL_TASK_GROUPS } from "../../policy/tasks.ts";

const callRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/calls",
  summary: "Log a call with a client: what came of it, a note, and the call tasks it dealt with",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      ...json(
        z
          .object({
            outcome: z.enum(CALL_OUTCOMES),
            note: z.string().trim().min(1).max(CONTACT_NOTE_MAX).optional(),
            tasks: z
              .array(z.object({ group: z.enum(CALL_TASK_GROUPS), id: z.string().min(1).max(64) }).strict())
              .max(50)
              .default([])
              .openapi({
                description: "The client's open call tasks it closes; one closed meanwhile is left as it is.",
              }),
          })
          .strict()
          .refine(({ outcome, tasks }) => outcome === "spoke" || tasks.length === 0, {
            message: "only a call that reached them closes a task",
            path: ["tasks"],
          })
          .openapi("ClientCall"),
      ),
    },
  },
  responses: {
    204: { description: "Logged, and its tasks closed" },
    400: errorResponse("invalid_request: fields names tasks where the call did not reach them"),
    403: errorResponse("access_required, or not_permitted: a task of a department the caller may not act in"),
    404: errorResponse("not_found: no such client, a lead, or one elsewhere"),
  },
});

export function registerOpsClientCalls(app: App): void {
  app.openapi(callRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { outcome, note = null, tasks } = c.req.valid("json");
    if ((await clientInReach(c, id)) === null || (await isLead(c.env.DB, id))) return refuse(c, "not_found");
    const groups = [...new Set(tasks.map(({ group }) => group))];
    const allowed = await Promise.all(groups.map((group) => permits(c, taskNeed(group, "act"))));
    if (allowed.includes(false)) return refuse(c, "not_permitted");

    const theirs = tasks.length === 0 ? [] : (await readTheBoard(c, "act", id)).tasks;
    const dealtWith = theirs.filter((task) => tasks.some((each) => each.group === task.group && each.id === task.id));
    const by = written(c);
    await clearingTasks(c, { person: id, how: "call_logged" }, () =>
      c.env.DB.batch([
        ...contactStatements(c.env.DB, { ...by, personId: id, way: "call", outcome, note, followUpAt: "as_set" }),
        ...dealtWith.flatMap((task) => closedByCallStatements(c.env.DB, task, by)),
      ]),
    );
    return c.body(null, 204);
  });
}
