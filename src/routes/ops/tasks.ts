// What ops still have to do, behind Access (src/policy/tasks.ts).
//
// A task is not a record. It is a row in a queue the database already keeps,
// read at the moment ops look: a held grant, an undecided no-show, a number
// change waiting for ops, an erasure asked for, a grievance to answer, a piece
// past its replacement date, an invoice still a draft, a client past their next
// service with nothing booked, a client
// consulted and not fitted. Each task leaves when the thing itself is done,
// wherever it is done, but for the groups ops may close with why: a visit left
// partly done, an at-risk client, a City matter. What is kept about a task is whose it is, and why ops
// closed it, keyed by its group and its row's id
// (docs/decisions/0092-task-owners.md).
//
// Every count is the whole queue's within the caller's cities. Each group lists
// its longest waits and no more, since past that the section that decides them
// is the tool.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { App, AppEnv } from "../../http/context.ts";
import { staffMemberOf } from "../../http/audit.ts";
import { closeRefundLeft, closeTask, reasonKept } from "../../domain/ops/task-closures.ts";
import { failClaimedPiece } from "../../domain/inventory/piece-failures.ts";
import { assignTask, givenTo, handBackTask, staffSeenSince, type TaskKey } from "../../domain/ops/task-owners.ts";
import { overdueCount, type Task } from "../../domain/ops/tasks.ts";
import { lowStockPlaces } from "../../domain/inventory/low-stock.ts";
import { toSendAndOrder, waitingCount } from "../../domain/purchasing/stock-to-send.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { REASON_MAX_CHARS } from "../../policy/decision-reasons.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { indiaDate } from "../../lib/india-time.ts";
import {
  CLOSABLE_TASK_GROUPS,
  isClosable,
  isClosedByHand,
  isSnoozable,
  mayOwnTasks,
  STAFF_SEEN_WITHIN_DAYS,
  TASK_GROUPS,
} from "../../policy/tasks.ts";
import { permits, permitsOn, reachOf } from "../../http/staff-access.ts";
import { placesWithin } from "../../domain/inventory/stock-places.ts";
import { narrowedTo, type PlacesReached } from "../../policy/access.ts";
import { CityAsked } from "../schemas/city.ts";
import { groupsSeenBy, readTheBoard, readToActOn, recordHandExit, splitLapsed } from "../../http/task-board.ts";
import { CLOSING_A_REFUND_FOR_LESS, taskNeed } from "../../policy/console-routes.ts";
import { OwnerSchema, TASKS_SHOWN, TasksSchema } from "./tasks.schemas.ts";

const tasksRoute = opsRoute({
  method: "get",
  path: "/api/tasks",
  summary: "What ops still have to do, by group, the longest wait first",
  request: {
    query: z.object({
      person: z.uuid().optional().openapi({
        description: "One client's tasks alone, for their page; every count is then theirs.",
      }),
      city: CityAsked,
      lapsed: z.enum(["include"]).optional().openapi({
        description:
          "The tasks past the days ops set for a task to lapse as well, which the board otherwise leaves out.",
      }),
    }),
  },
  responses: {
    200: {
      description:
        "The groups with something in them, of the caller's own departments and cities once the Staff list is enforced",
      ...json(TasksSchema),
    },
    400: errorResponse("invalid_request: person is not a client's id"),
    403: errorResponse("access_required, or not_permitted: no View in any department"),
  },
});

/** A task by its group and the id of the row it is read from, as the board names it. */
const TaskParams = z.object({ group: z.enum(TASK_GROUPS), id: z.uuid() });

const ownerRoute = opsRoute({
  method: "put",
  path: "/api/tasks/{group}/{id}/owner",
  summary: "Make a task a member of staff's, or hand it back to nobody",
  request: {
    params: TaskParams,
    body: {
      required: true,
      ...json(
        z
          .object({
            owner: OwnerSchema.openapi({
              description:
                `A member of staff who has used the console in the last ${String(STAFF_SEEN_WITHIN_DAYS)} days, by their ` +
                "Access e-mail: one's own to take " +
                "the task, another's to give it to them; null to hand it back.",
            }),
            was: OwnerSchema.optional().openapi({
              description: "Whose it was on the page, null for nobody's: the change is made only while it still is.",
            }),
          })
          .strict()
          .openapi("TaskOwnerChange"),
      ),
    },
  },
  responses: {
    200: {
      description: "Whose it is now",
      ...json(z.object({ owner: OwnerSchema }).strict().openapi("TaskOwner")),
    },
    400: errorResponse("invalid_request: nobody has used the console lately with that e-mail"),
    403: errorResponse(
      "access_required: no Access token, or a service token, which names no member of staff; or not_permitted: " +
        "it asks Act in the department that decides the task's group",
    ),
    404: errorResponse(
      "not_found: no such task on the board now in the caller's cities; its thing may be done already",
    ),
    409: errorResponse("superseded: it is no longer whose `was` says; nothing is changed"),
  },
});

const closeRoute = opsRoute({
  method: "post",
  path: "/api/tasks/{group}/{id}/close",
  summary:
    "Close a visit left partly done, an at-risk client, a City matter or what a failed refund still has to send without doing its thing, with why; it leaves the board and stays closed",
  request: {
    params: z.object({ group: z.enum(CLOSABLE_TASK_GROUPS), id: z.uuid() }),
    body: {
      required: true,
      ...json(
        z
          .object({
            reason: z.string().trim().min(1).max(REASON_MAX_CHARS).openapi({
              description:
                "Why no follow-up is booked, in ops' words: kept with the closing, blanked if the client is erased, and not kept at all for an erasure finished in the CRM.",
            }),
            failure_reason: z
              .string()
              .min(1)
              .max(64)
              .optional()
              .openapi({
                description:
                  "A guarantee claim's alone, where the hair system was at fault: why it failed, by a code of the job " +
                  "sheet's failure_reasons; the piece its fit put on is marked failed today (ADR 0273).",
              }),
            left: z
              .int()
              .positive()
              .optional()
              .openapi({
                description:
                  "A payment to refund's alone, and always given with one: what was still to send as the closer saw it, in " +
                  "paise.",
              }),
          })
          .strict()
          .openapi("TaskClosing"),
      ),
    },
  },
  responses: {
    204: { description: "Closed, under the member of staff who closed it" },
    400: errorResponse(
      "invalid_request: no reason, a group whose tasks close only when their thing is done, or a failure_reason " +
        "on a task not a guarantee claim, not on the failure list, or for a fit with no hair system on record; or " +
        "left missing on a payment to refund, or given on any other task",
    ),
    403: errorResponse(
      "access_required: no Access token, or a service token, which names no member of staff; not_permitted: a payment " +
        "to refund closed without Manage on Money, which sending a refund asks too",
    ),
    404: errorResponse(
      "not_found: no such task on the board now in the caller's cities; a follow-up may be booked, or it is closed already",
    ),
    409: errorResponse(
      "terms_changed: a payment to refund with another sum left than the one given, or nothing sent since it failed",
    ),
  },
});

/** The task's facts; what the warehouse holds, for those who reach it: it is in no city. */
function factsFor({ facts }: Task, everywhere: boolean): Task["facts"] {
  if (facts.group !== "kit_request" || everywhere) return facts;
  return { ...facts, items: facts.items.map((item) => ({ ...item, in_warehouse: null })) };
}

/** A task as the board answers it: the visit and the client's mobile only where its group carries them. */
function taskBody(task: Task, everywhere: boolean) {
  const { id, detail, since, due, owner, visit } = task;
  const body = { id, person: personBody(task.person), facts: factsFor(task, everywhere), detail, since, due, owner };
  return visit === null ? body : { ...body, visit };
}

function personBody(person: Task["person"]) {
  if (person === null) return null;
  const { id, name, mobile } = person;
  return mobile === null ? { id, name } : { id, name, mobile };
}

/** The members of staff a task may be given to: those who have used the console lately (src/policy/tasks.ts). */
export const staffNow = (c: Context<AppEnv>): Promise<string[]> =>
  staffSeenSince(c.env.DB, new Date(c.var.deps.now().getTime() - STAFF_SEEN_WITHIN_DAYS * DAY_MS));

/** A write kept under whoever made it, asked for by a service token, which names nobody. */
export const noMemberOfStaff = (c: Context<AppEnv>) => refuse(c, "access_required");

/**
 * The task as it is on the board now, with its client even where the caller may not see them, so never answered; null
 * once its thing is done, if there never was one, or if it is elsewhere.
 */
export async function taskOnTheBoard(c: Context<AppEnv>, key: TaskKey): Promise<Task | null> {
  const tasks = await readToActOn(c);
  return tasks.find((task) => task.group === key.group && task.id === key.id) ?? null;
}

/**
 * Stock's badge: what "To send" still asks to be sent or ordered in all the cities reached, as the tab lists, whatever
 * city the board is narrowed to. Null where it could not be counted: the board does not wait on it.
 */
async function stockToSend(c: Context<AppEnv>, reached: PlacesReached): Promise<number | null> {
  if (reached.kind !== "everywhere" && reached.cities.size === 0) return 0;
  const within = (city: string | null) => reached.kind === "everywhere" || (city !== null && reached.cities.has(city));
  try {
    const { stockWatch } = await opsInputs(c);
    const { moves } = await toSendAndOrder(c.env.DB, indiaDate(c.var.deps.now()), stockWatch.demand_days);
    return waitingCount(moves, within);
  } catch (error) {
    c.var.log.error("stock_to_send_not_counted", { error });
    return null;
  }
}

/** Stock's figures: the places low in the city asked for, and its badge. One client's tasks draw no badge. */
async function stockFigures(c: Context<AppEnv>, reached: PlacesReached, asked: { city?: string; person?: string }) {
  const places = await placesWithin(c.env.DB, narrowedTo(reached, asked.city));
  const [low, toSend] = await Promise.all([
    lowStockPlaces(c.env.DB, indiaDate(c.var.deps.now()), places),
    asked.person === undefined ? stockToSend(c, reached) : 0,
  ]);
  return { low_stock_places: low, stock_to_send: toSend };
}

export function registerOpsTasks(app: App): void {
  registerBoard(app);
  registerOwner(app);
  registerClose(app);
}

function registerBoard(app: App): void {
  app.openapi(tasksRoute, async (c) => {
    const now = c.var.deps.now();
    const { person, city, lapsed: asked } = c.req.valid("query");
    const stockReach = await reachOf(c, { level: "view", area: "supply_chain" });
    const [board, staff, seen, stock, inputs] = await Promise.all([
      readTheBoard(c, "view", person, city),
      staffNow(c),
      groupsSeenBy(c),
      stockFigures(c, stockReach, { city, person }),
      opsInputs(c),
    ]);
    const { tasks, lapsed } = splitLapsed(board.tasks, { seen, asked, now, lapseDays: inputs.taskLapseDays });
    const identity = c.var.accessIdentity;
    const me = identity?.kind === "staff" ? identity.email : null;
    // In the policy's order, and a group with nothing in it is left out, as the board draws none. Its views' counts
    // are of every task read, not only those shown, so Tasks' chips say what its head says.
    const everywhere = stockReach.kind === "everywhere";
    const kept = splitLapsed(
      board.snoozed.map(({ task }) => task),
      { seen, asked, now, lapseDays: inputs.taskLapseDays },
    ).tasks;
    const snoozed = board.snoozed
      .filter(({ task }) => kept.includes(task))
      .map(({ task, until, by }) => ({
        group: task.group,
        task: taskBody(task, everywhere),
        until,
        snoozed_by: by,
      }));
    const groups = seen
      .map((group) => {
        const theirs = tasks.filter((task) => task.group === group);
        const shown = theirs.slice(0, TASKS_SHOWN);
        return {
          group,
          count: (board.counts.get(group) ?? 0) - lapsed.filter((task) => task.group === group).length,
          overdue: overdueCount(theirs, now),
          unowned: theirs.filter((task) => task.owner === null).length,
          mine: me === null ? 0 : theirs.filter((task) => task.owner === me).length,
          closable: isClosable(group),
          snoozable: isSnoozable(group),
          tasks: shown.map((task) => taskBody(task, everywhere)),
        };
      })
      .filter((each) => each.count > 0);

    const overdue = overdueCount(tasks, now);
    const answer = { overdue, truncated: board.truncated, staff, ...stock, lapsed: lapsed.length };
    return c.json({ ...answer, snoozed, groups }, 200);
  });
}

function registerOwner(app: App): void {
  app.openapi(ownerRoute, async (c) => {
    const key = c.req.valid("param");
    const { owner: asked, was } = c.req.valid("json");
    // Access gives every e-mail in lower case, and the log keeps it so.
    const owner = asked === null ? null : asked.toLowerCase();
    const { requestId } = c.var;
    const db = c.env.DB;
    if (!(await permits(c, taskNeed(key.group, "act")))) return refuse(c, "not_permitted");
    const staff = staffMemberOf(c);
    if (staff === null) return noMemberOfStaff(c);

    const task = await taskOnTheBoard(c, key);
    if (task === null) return refuse(c, "not_found");
    if (task.owner === owner) return c.json({ owner }, 200);

    if (was !== undefined && task.owner !== (was?.toLowerCase() ?? null)) return refuse(c, "superseded");
    const found = was === undefined ? undefined : await givenTo(db, task);
    // Given to someone else since the board was read, just above.
    if (typeof found === "string" && found !== task.owner) return refuse(c, "superseded");
    /** What came of a change: the board's owner now, or that someone else changed it first. */
    const answer = async (isMade: boolean) => {
      if (isMade && owner !== null) return c.json({ owner }, 200);
      const now = await taskOnTheBoard(c, key);
      if (now === null) return refuse(c, "not_found");
      return isMade || now.owner === owner ? c.json({ owner: now.owner }, 200) : refuse(c, "superseded");
    };
    const now = c.var.deps.now();
    const entry = { surface: "ops" as const, actor: staff, subject: { kind: "task", id: key.id }, requestId };
    if (owner === null) {
      // A lead's task nobody was given is its Growth owner's: there is nothing to take away.
      if (found === null) return c.json({ owner: task.owner }, 200);
      const audit = { ...entry, action: "task.hand_back", detail: { group: key.group } } as const;
      return answer((await handBackTask(db, task, { now, audit, ...held(found) })) || was === undefined);
    }
    if (!mayOwnTasks(owner, await staffNow(c))) {
      return refuse(c, "invalid_request", ["owner"]);
    }
    const isMade = await assignTask(db, task, {
      ...held(found),
      owner,
      by: staff.id,
      now,
      audit: { ...entry, action: "task.assign", detail: { group: key.group, owner } },
    });
    return answer(isMade);
  });
}

/** The row a change of owner holds to; none for a page that did not say whose the task was. */
const held = (found: string | null | undefined) => (found === undefined ? {} : { found });

/** Why a hair system failed, said on a task other than a guarantee claim, which has none to fail. */
const faultMisplaced = (key: TaskKey, failure: string | undefined): boolean =>
  failure !== undefined && key.group !== "fit_guarantee_claim";

/**
 * Where a guarantee claim's closing says why its hair system failed, the piece its fit put on is marked failed today.
 * The fields refused; null once it may close.
 */
async function faultRefused(
  key: TaskKey,
  failure: string | undefined,
  db: D1Database,
  written: Parameters<typeof failClaimedPiece>[2],
): Promise<readonly string[] | null> {
  if (failure === undefined) return null;
  const failed = await failClaimedPiece(db, { reportId: key.id, reason: failure }, written);
  return failed.ok ? null : (failed.fields ?? []);
}

/** What is left to send, missing on a payment to refund or said on any other task. */
const leftMisplaced = (key: TaskKey, left: number | undefined): boolean =>
  (left === undefined) === (key.group === "payment_to_refund");

/** A task closed without doing its thing, with why. */
function registerClose(app: App): void {
  app.openapi(closeRoute, async (c) => {
    const key = c.req.valid("param");
    const { reason, failure_reason: failure, left } = c.req.valid("json");
    const { requestId } = c.var;
    const staff = staffMemberOf(c);
    if (staff === null) return noMemberOfStaff(c);
    if (faultMisplaced(key, failure)) return refuse(c, "invalid_request", ["failure_reason"]);
    if (leftMisplaced(key, left)) return refuse(c, "invalid_request", ["left"]);
    const task = await taskOnTheBoard(c, key);
    if (task === null || !isClosedByHand(task)) return refuse(c, "not_found");
    if (left !== undefined && !(await permitsOn(c, CLOSING_A_REFUND_FOR_LESS, "payment", key.id))) {
      return refuse(c, "not_permitted");
    }

    const now = c.var.deps.now();
    const refused = await faultRefused(key, failure, c.env.DB, { actor: staff, requestId, now });
    if (refused !== null) return refuse(c, "invalid_request", refused);
    const closing = {
      reason,
      by: staff.id,
      now,
      // The reason is ops' words about the client, kept with the closing and never in the log (ADR 0072).
      audit: {
        surface: "ops",
        actor: staff,
        action: "task.close",
        subject: { kind: "task", id: key.id },
        requestId,
        detail: { group: key.group, ...(left === undefined ? {} : { left }) },
      },
    } as const;
    if (left === undefined) await closeTask(c.env.DB, key, closing);
    else if (!(await closeRefundLeft(c.env.DB, key.id, { ...closing, left }))) return refuse(c, "terms_changed");
    await recordHandExit(c, task, { how: "closed", by: staff.id, at: now, reason: reasonKept(key.group, reason) });
    return c.body(null, 204);
  });
}
