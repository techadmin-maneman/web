// Tasks' Done view (docs/decisions/0432-task-exits.md): the tasks that left the board over some days, how and who
// cleared each, in the groups and places the caller's board is read in.

import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { errorResponse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { doneReachOf } from "../../http/task-board.ts";
import { DONE_SHOWN, tasksDone } from "../../domain/ops/tasks-done.ts";
import { instantsOf } from "../../lib/india-time.ts";
import { TASK_EXIT_HOWS, TASK_GROUPS } from "../../policy/tasks.ts";
import { CityAsked } from "../schemas/city.ts";
import { DaysQuery } from "../schemas/days.ts";

const ByOne = z.union([
  z.object({ kind: z.literal("staff"), email: z.string() }).strict(),
  z.object({ kind: z.literal("client") }).strict(),
  z.object({ kind: z.literal("technician"), name: z.string() }).strict(),
  z.object({ kind: z.literal("system") }).strict(),
]);

const DoneTaskSchema = z
  .object({
    id: z.string(),
    group: z.enum(TASK_GROUPS),
    person: z
      .object({ id: z.string(), name: z.string() })
      .strict()
      .nullable()
      .openapi({ description: "The client it was about; null for a task about nobody, or one erased since." }),
    erased: z.boolean(),
    detail: z.string().nullable().openapi({ description: "What a task about nobody named." }),
    how: z
      .enum(TASK_EXIT_HOWS)
      .nullable()
      .openapi({ description: "How it left; null for one that left before this was recorded." }),
    reason: z.string().nullable().openapi({ description: "Closed by hand: why." }),
    by: ByOne.nullable().openapi({
      description: "Who cleared it; the system where nobody did; null for one that left before this was recorded.",
    }),
    opened_at: z.string().nullable(),
    closed_at: z.string(),
  })
  .strict()
  .openapi("DoneTask");

const doneRoute = opsRoute({
  method: "get",
  path: "/api/tasks/done",
  summary: "The tasks that left the board over some days, how and who cleared each, the newest first",
  request: {
    query: z.object({
      ...DaysQuery,
      city: CityAsked,
      group: z.enum(TASK_GROUPS).optional(),
      how: z.enum(TASK_EXIT_HOWS).optional(),
      by: z
        .string()
        .min(1)
        .max(320)
        .optional()
        .openapi({ description: "A member of staff's e-mail, or system for those nobody cleared." }),
    }),
  },
  responses: {
    200: {
      description: `The first ${String(DONE_SHOWN)}, of the groups and places the caller's board is read in`,
      ...json(
        z
          .object({
            tasks: z.array(DoneTaskSchema),
            truncated: z.boolean().openapi({ description: "More left in those days than are listed." }),
            staff: z.array(z.string()).openapi({ description: "Who of staff cleared a task in those days." }),
          })
          .strict()
          .openapi("TasksDone"),
      ),
    },
    403: errorResponse("access_required, or not_permitted: no View in any department"),
  },
});

export function registerOpsTasksDone(app: App): void {
  app.openapi(doneRoute, async (c) => {
    const { from, to, city, group, how, by } = c.req.valid("query");
    const { since, until } = instantsOf({ from, to });
    const done = await tasksDone(c.env.DB, await doneReachOf(c, city), { since, until, group, how, by });
    return c.json(done, 200);
  });
}
