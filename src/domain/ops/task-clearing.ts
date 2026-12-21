// One client's board read before an action that may clear some of their tasks, and an exit written for each it cleared
// once the action is done (docs/decisions/0432-task-exits.md). Routes reach it through src/http/task-board.ts; the
// Razorpay queue, which answers no request, directly.

import type { Logger } from "../../log.ts";
import { boardDays } from "../../policy/next-visit.ts";
import type { TaskExitHow } from "../../policy/tasks.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { recordTaskExits, tasksGone } from "./task-exits.ts";
import { outstandingTasks } from "./tasks.ts";

/** What the board is read with outside a look at it: the inputs in force, and whether clients book their own first fit. */
export interface ClearingBasis {
  readonly db: D1Database;
  readonly now: () => Date;
  readonly inputs: OpsInputs;
  readonly fitsSelfBooked: boolean;
  readonly log: Logger;
}

/** Who cleared one client's tasks, and how: what each exit a clearing action writes says. */
export interface Clearing {
  readonly person: string | null;
  readonly how: TaskExitHow;
  readonly by: string | null;
  readonly reason?: string | null;
}

const NOTHING = () => Promise.resolve();

/** The figures ops set that the board is counted by. */
export function boardFigures(inputs: OpsInputs, fitsSelfBooked: boolean) {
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

/**
 * Reads one client's board before an action that runs in steps, and gives what writes an exit for each task gone once
 * it is done. An action that stops short records nothing; one about nobody known clears nothing of anyone's.
 */
export async function tasksBeforeClearing(basis: ClearingBasis, cleared: Clearing): Promise<() => Promise<void>> {
  const { person } = cleared;
  if (person === null) return NOTHING;
  const { db, inputs, log } = basis;
  const figures = boardFigures(inputs, basis.fitsSelfBooked);
  const read = () => outstandingTasks(db, basis.now(), inputs.taskSlaHours, { ...figures, person });
  const notWritten = (error: unknown) => {
    log.warn("task_exits_not_written", { how: cleared.how, error: error instanceof Error ? error.name : "unknown" });
  };
  // Exits not written fail nothing of the action, before it or after: the night's look writes them, by System.
  let before: Awaited<ReturnType<typeof read>>;
  try {
    before = await read();
  } catch (error) {
    notWritten(error);
    return NOTHING;
  }
  return async () => {
    try {
      const after = await read();
      const now = basis.now();
      const gone = tasksGone(before.tasks, after.tasks, { now, lapseDays: inputs.taskLapseDays });
      await recordTaskExits(db, gone, { how: cleared.how, by: cleared.by, at: now, reason: cleared.reason ?? null });
    } catch (error) {
      notWritten(error);
    }
  };
}
