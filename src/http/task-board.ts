// The Tasks board as the caller reads it (docs/decisions/0303-snoozing-a-task.md): each group where their roles
// reach, the groups of their own departments, and the tasks past the lapse days apart. Tasks (src/routes/ops/tasks.ts)
// answers it; Clients' view "Needs something" (src/routes/ops/clients.ts) reads the clients it names.

import type { Context } from "hono";
import type { AppEnv } from "./context.ts";
import { actorOf } from "./audit.ts";
import { opsInputs } from "./ops-inputs.ts";
import { callerAccess } from "./staff-access.ts";
import { cityOf } from "../domain/clients/places.ts";
import {
  boardFigures,
  type DecidedRecord,
  personDecidedOn,
  tasksBeforeClearing,
  type Clearing as ClearingOf,
} from "../domain/ops/task-clearing.ts";
import { exitActorOf, recordTaskExits, type TaskExitAct } from "../domain/ops/task-exits.ts";
import { boardTimes, outstandingTasks, type BoardTimes, type Task } from "../domain/ops/tasks.ts";
import type { OpsInputs } from "../domain/platform/ops-settings.ts";
import { narrowedTo, reachesCity, type Level, type PlacesReached } from "../policy/access.ts";
import { CLIENT_SEEN, taskNeed } from "../policy/console-routes.ts";
import { selfServeKinds } from "../policy/self-serve.ts";
import { hasLapsed, lapsesFrom, TASK_GROUPS, type TaskExitHow, type TaskGroup } from "../policy/tasks.ts";
import { meetsNeed, reached } from "../policy/decide.ts";

/**
 * Every task on the board in the caller's cities, or one client's, as a look at it reads them now: each group's where
 * their roles in its department reach at the level asked.
 */
export async function readTheBoard(c: Context<AppEnv>, level: Level, person?: string, city?: string) {
  const access = await callerAccess(c);
  return boardWithin(c, level, { person, city, clients: reached(access, CLIENT_SEEN) });
}

/**
 * The tasks the caller may act on, each with its client even where the caller may not see them, so what is recorded of
 * the task is recorded as theirs. For the server alone: never part of an answer.
 */
export const readToActOn = async (c: Context<AppEnv>): Promise<Task[]> => (await boardWithin(c, "act", {})).tasks;

async function boardWithin(
  c: Context<AppEnv>,
  level: Level,
  { person, city, clients }: { person?: string; city?: string; clients?: PlacesReached },
) {
  const [inputs, access] = await Promise.all([opsInputs(c), callerAccess(c)]);
  return outstandingTasks(c.env.DB, c.var.deps.now(), inputs.taskSlaHours, {
    ...figuresOf(c, inputs),
    reach: (group: TaskGroup) => narrowedTo(reached(access, taskNeed(group, level)), city),
    clients,
    person,
    awake: true,
  });
}

const fitsSelfBooked = (c: Context<AppEnv>) => selfServeKinds(c.var.config.settings).includes("first_fit");

/** The figures ops set that the board is counted by. */
const figuresOf = (c: Context<AppEnv>, inputs: OpsInputs) => boardFigures(inputs, fitsSelfBooked(c));

/** Who cleared one client's tasks, and how; by the caller where it does not say. */
type Clearing = Omit<ClearingOf, "by"> & { readonly by?: string | null };

/**
 * Does an action that may clear some of one client's tasks, and writes an exit for each it cleared, how it says and by
 * whoever did it (docs/decisions/0434-task-exits.md): their whole board, every group and place, read before and after.
 * One about nobody known clears nothing of anyone's.
 */
export async function clearingTasks<T>(c: Context<AppEnv>, cleared: Clearing, work: () => Promise<T>): Promise<T> {
  const recordExits = await tasksBefore(c, cleared);
  const done = await work();
  await recordExits();
  return done;
}

/**
 * Does a decision on one record, as clearingTasks does, for the client whose task the record makes; how is "other"
 * unless it says, by the decider. Where `isDecided` says nothing was, a task gone meanwhile was not cleared by them.
 */
export async function decidingTasks<T>(
  c: Context<AppEnv>,
  decided: {
    readonly record: DecidedRecord;
    readonly id: string;
    readonly how?: TaskExitHow;
    readonly isDecided?: (done: T) => boolean;
  },
  work: () => Promise<T>,
): Promise<T> {
  const person = await personDecidedOn(c.env.DB, c.var.log, decided.record, decided.id);
  const recordExits = await tasksBefore(c, { person, how: decided.how ?? "other" });
  const done = await work();
  if (decided.isDecided?.(done) !== false) await recordExits();
  return done;
}

/**
 * The board's times, for an action to read beside its own first read and hand to tasksBefore. Null where they cannot
 * be read, which fails nothing of the action: tasksBefore then reads them itself.
 */
export async function boardTimesAhead(c: Context<AppEnv>): Promise<BoardTimes | null> {
  try {
    return await boardTimes(c.env.DB);
  } catch {
    return null;
  }
}

/**
 * Reads one client's board before an action that runs in steps, and gives what writes an exit for each task gone once
 * it is done, as clearingTasks does. An action that stops short records nothing.
 */
export async function tasksBefore(
  c: Context<AppEnv>,
  cleared: Clearing,
  times: BoardTimes | null = null,
): Promise<() => Promise<void>> {
  const by = cleared.by === undefined ? exitActorOf(actorOf(c)) : cleared.by;
  const basis = { db: c.env.DB, now: () => c.var.deps.now(), fitsSelfBooked: fitsSelfBooked(c), log: c.var.log };
  return tasksBeforeClearing({ ...basis, times, inputs: await opsInputs(c) }, { ...cleared, by });
}

/**
 * Writes the exit of one task closed by hand, once its close is kept. One not written fails nothing of the close: the
 * night's look writes it, by System.
 */
export async function recordHandExit(c: Context<AppEnv>, task: Task, act: TaskExitAct): Promise<void> {
  try {
    await recordTaskExits(c.env.DB, [task], act);
  } catch (error) {
    c.var.log.warn("task_exits_not_written", { how: act.how, error: error instanceof Error ? error.name : "unknown" });
  }
}

/** The groups of the caller's own departments; every group while the Staff list is not enforced. */
export async function groupsSeenBy(c: Context<AppEnv>): Promise<TaskGroup[]> {
  const access = await callerAccess(c);
  if (!access.enforced) return [...TASK_GROUPS];
  return TASK_GROUPS.filter((group) => meetsNeed(access, taskNeed(group, "view")));
}

/**
 * The groups the caller sees, each with the cities their roles in its department reach at View, or the one city asked,
 * as the board reads them; null for everywhere.
 */
export async function doneReachOf(
  c: Context<AppEnv>,
  city?: string,
): Promise<Partial<Record<TaskGroup, string[] | null>>> {
  const [access, seen] = await Promise.all([callerAccess(c), groupsSeenBy(c)]);
  return Object.fromEntries(
    seen.map((group) => {
      const reach = narrowedTo(reached(access, taskNeed(group, "view")), city);
      return [group, reach.kind === "everywhere" ? null : [...reach.cities]];
    }),
  );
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
