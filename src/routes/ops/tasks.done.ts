// Tasks' Done view (docs/decisions/0434-task-exits.md): the tasks that left the board over some days, how and who
// cleared each, in the groups and places the caller's board is read in.

import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { errorResponse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { reachOf } from "../../http/staff-access.ts";
import { doneReachOf } from "../../http/task-board.ts";
import { DONE_SHOWN, tasksDone } from "../../domain/ops/tasks-done.ts";
import { instantsOf } from "../../lib/india-time.ts";
import { CLIENT_SEEN } from "../../policy/console-routes.ts";
import { TASK_EXIT_HOWS, TASK_GROUPS } from "../../policy/tasks.ts";
import { CityAsked } from "../schemas/city.ts";
import { DaysQuery } from "../schemas/days.ts";
import { TaskFactsSchema } from "./tasks.schemas.ts";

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
      .object({
        id: z.string(),
        name: z.string(),
        mobile: z.string().optional().openapi({
          description: "Their number now, for one who has given no name, to name them by. Left out elsewhere.",
        }),
      })
      .strict()
      .nullable()
      .openapi({
        description:
          "The client it was about; null for a task about nobody, one erased since, or a custom order's to a login that may not see its client.",
      }),
    erased: z.boolean(),
    detail: z.string().nullable().openapi({ description: "What a task written by hand asks for." }),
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
    // What it turned on as it left, for its second line; left out where nothing recorded it, or erased since.
    facts: TaskFactsSchema.optional(),
    due: z.string().nullable().openapi({ description: "When it fell due, as it left." }),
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
            groups: z
              .array(z.enum(TASK_GROUPS))
              .openapi({ description: "The groups tasks left from in those days, whatever else was asked." }),
            staff: z.array(z.string()).openapi({ description: "Who of staff cleared a task in those days." }),
          })
          .strict()
          .openapi("TasksDone"),
      ),
    },
    403: errorResponse("access_required, or not_permitted: no View in any department"),
  },
});

/**
 * The facts as the board wrote them, with the client's number now where they name one, while they still read as a task's
 * facts; none for a shape since changed. What the warehouse held is left out: it was no city's, and the line never says
 * it.
 */
function factsOf(text: string | null, mobile: string | null): z.infer<typeof TaskFactsSchema> | undefined {
  if (text === null) return undefined;
  const kept = z.record(z.string(), z.unknown()).parse(JSON.parse(text));
  const read = TaskFactsSchema.safeParse(kept.mobile === null ? { ...kept, mobile } : kept);
  if (!read.success) return undefined;
  const facts = read.data;
  if (facts.group !== "kit_request") return facts;
  return { ...facts, items: facts.items.map((item) => ({ ...item, in_warehouse: null })) };
}

export function registerOpsTasksDone(app: App): void {
  app.openapi(doneRoute, async (c) => {
    const { from, to, city, group, how, by } = c.req.valid("query");
    const { since, until } = instantsOf({ from, to });
    const [reach, clients] = await Promise.all([doneReachOf(c, city), reachOf(c, CLIENT_SEEN)]);
    const done = await tasksDone(c.env.DB, reach, clients, { since, until, group, how, by });
    return c.json(
      { ...done, tasks: done.tasks.map(({ mobile, ...task }) => ({ ...task, facts: factsOf(task.facts, mobile) })) },
      200,
    );
  });
}
