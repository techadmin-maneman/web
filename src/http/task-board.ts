// The Tasks board as the caller reads it (docs/decisions/0303-snoozing-a-task.md): each group where their roles
// reach, the groups of their own departments, and the tasks past the lapse days apart. Tasks (src/routes/ops/tasks.ts)
// answers it; Clients' view "Needs something" (src/routes/ops/clients.ts) reads the clients it names.

import type { Context } from "hono";
import type { AppEnv } from "./context.ts";
import { actorOf } from "./audit.ts";
import { opsInputs } from "./ops-inputs.ts";
import { callerAccess } from "./staff-access.ts";
import { cityOf } from "../domain/clients/places.ts";
import { exitActorOf, recordTaskExits, tasksGone } from "../domain/ops/task-exits.ts";
import { outstandingTasks, type Task } from "../domain/ops/tasks.ts";
import type { OpsInputs } from "../domain/platform/ops-settings.ts";
import { narrowedTo, reachesCity, type Level } from "../policy/access.ts";
import { taskNeed } from "../policy/console-routes.ts";
import { boardDays } from "../policy/next-visit.ts";
import { selfServeKinds } from "../policy/self-serve.ts";
import { hasLapsed, lapsesFrom, TASK_GROUPS, type TaskExitHow, type TaskGroup } from "../policy/tasks.ts";
import { meetsNeed, reached } from "../policy/decide.ts";

/**
 * Every task on the board in the caller's cities, or one client's, as a look at it reads them now: each group's where
 * their roles in its department reach at the level asked.
 */
export async function readTheBoard(c: Context<AppEnv>, level: Level, person?: string, city?: string) {
  const [inputs, access] = await Promise.all([opsInputs(c), callerAccess(c)]);
  return outstandingTasks(c.env.DB, c.var.deps.now(), inputs.taskSlaHours, {
    ...figuresOf(c, inputs),
    reach: (group: TaskGroup) => narrowedTo(reached(access, taskNeed(group, level)), city),
    person,
    awake: true,
  });
}

/** The figures ops set that the board is counted by. */
function figuresOf(c: Context<AppEnv>, inputs: OpsInputs) {
  const fitsSelfBooked = selfServeKinds(c.var.config.settings).includes("first_fit");
  return {
    days: boardDays(inputs.nextVisitDays, fitsSelfBooked),
    hours: inputs.careHours,
    lostAfter: inputs.lostAfterDays,
    patchCallDays: inputs.patchWear.call_days,
    leadRules: inputs.leadRules,
    arrival: inputs.bookingRules.arrival,
    lapseDays: inputs.taskLapseDays,
  };
}

/** Who cleared one client's tasks, and how: what each exit a clearing action writes says. */
interface Clearing {
  readonly person: string | null;
  readonly how: TaskExitHow;
  readonly by?: string | null;
  readonly reason?: string | null;
}

/**
 * Does an action that may clear some of one client's tasks, and writes an exit for each it cleared, how it says and by
 * whoever did it (docs/decisions/0432-task-exits.md): their whole board, every group and place, read before and after.
 * One about nobody known clears nothing of anyone's.
 */
export async function clearingTasks<T>(c: Context<AppEnv>, cleared: Clearing, work: () => Promise<T>): Promise<T> {
  const recordExits = await tasksBefore(c, cleared);
  const done = await work();
  await recordExits();
  return done;
}

/**
 * Reads one client's board before an action that runs in steps, and gives what writes an exit for each task gone once
 * it is done, as clearingTasks does. An action that stops short records nothing.
 */
export async function tasksBefore(c: Context<AppEnv>, cleared: Clearing): Promise<() => Promise<void>> {
  const { person } = cleared;
  if (person === null) return () => Promise.resolve();
  const inputs = await opsInputs(c);
  const read = () =>
    outstandingTasks(c.env.DB, c.var.deps.now(), inputs.taskSlaHours, { ...figuresOf(c, inputs), person });
  const before = await read();
  const by = cleared.by === undefined ? exitActorOf(actorOf(c)) : cleared.by;
  // The action is done by then: exits not written fail nothing of it, and the night's look writes them, by System.
  return async () => {
    try {
      const after = await read();
      const now = c.var.deps.now();
      const gone = tasksGone(before.tasks, after.tasks, { now, lapseDays: inputs.taskLapseDays });
      await recordTaskExits(c.env.DB, gone, { how: cleared.how, by, at: now, reason: cleared.reason ?? null });
    } catch (error) {
      c.var.log.warn("task_exits_not_written", {
        how: cleared.how,
        error: error instanceof Error ? error.name : "unknown",
      });
    }
  };
}

/** The groups of the caller's own departments; every group while the Staff list is not enforced. */
export async function groupsSeenBy(c: Context<AppEnv>): Promise<TaskGroup[]> {
  const access = await callerAccess(c);
  if (!access.enforced) return [...TASK_GROUPS];
  return TASK_GROUPS.filter((group) => meetsNeed(access, taskNeed(group, "view")));
}

/** The groups the caller sees one person's tasks of, as the board would: their own departments', in the person's city. */
export async function groupsSeenOf(c: Context<AppEnv>, personId: string): Promise<TaskGroup[]> {
  const [access, city] = await Promise.all([callerAccess(c), cityOf(c.env.DB, "client", personId)]);
  return TASK_GROUPS.filter((group) => reachesCity(reached(access, taskNeed(group, "view")), city));
}

/** The tasks of the groups seen, less those past the lapse days unless they are asked for, and those apart. */
export function splitLapsed(
  all: readonly Task[],
  look: { seen: readonly TaskGroup[]; asked: "include" | undefined; now: Date; lapseDays: number },
) {
  const lapsedOf = (task: Task) => look.asked !== "include" && hasLapsed(lapsesFrom(task), look.now, look.lapseDays);
  const seen = all.filter((task) => look.seen.includes(task.group));
  return { tasks: seen.filter((task) => !lapsedOf(task)), lapsed: seen.filter(lapsedOf) };
}

/**
 * The clients a task waits on, as the caller's board reads it now in the city given, and whether a queue was read
 * only in part, so some may be missing.
 */
export async function clientsWaitedOn(c: Context<AppEnv>, city: string | undefined) {
  const [board, seen, inputs] = await Promise.all([
    readTheBoard(c, "view", undefined, city),
    groupsSeenBy(c),
    opsInputs(c),
  ]);
  const look = { seen, asked: undefined, now: c.var.deps.now(), lapseDays: inputs.taskLapseDays };
  const people = splitLapsed(board.tasks, look).tasks.flatMap((task) => (task.person === null ? [] : [task.person.id]));
  return { ids: [...new Set(people)], truncated: board.truncated };
}
