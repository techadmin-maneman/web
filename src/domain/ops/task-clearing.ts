// One client's board read before an action that may clear some of their tasks, and an exit written for each it cleared
// once the action is done (docs/decisions/0434-task-exits.md). Routes reach it through src/http/task-board.ts; the
// Razorpay queue, which answers no request, directly.

import type { Logger } from "../../log.ts";
import { boardDays } from "../../policy/next-visit.ts";
import type { TaskExitHow } from "../../policy/tasks.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { recordTaskExits, tasksGone } from "./task-exits.ts";
import { boardTimes, outstandingTasks, type BoardTimes } from "./tasks.ts";

/** What the board is read with outside a look at it: the inputs in force, and whether clients book their own first fit. */
export interface ClearingBasis {
  readonly db: D1Database;
  readonly now: () => Date;
  readonly inputs: OpsInputs;
  readonly fitsSelfBooked: boolean;
  readonly log: Logger;
  /** The board's times where the caller has read them already. */
  readonly times?: BoardTimes | null;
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
  const read = (times: BoardTimes) =>
    outstandingTasks(db, basis.now(), inputs.taskSlaHours, { ...figures, person, times });
  const notWritten = (error: unknown) => {
    log.warn("task_exits_not_written", { how: cleared.how, error: error instanceof Error ? error.name : "unknown" });
  };
  // Exits not written fail nothing of the action, before it or after: the night's look writes them, by System.
  // The times are read once for both looks, so the second waits on one round trip.
  let times: BoardTimes;
  let before: Awaited<ReturnType<typeof read>>;
  try {
    times = basis.times ?? (await boardTimes(db));
    before = await read(times);
  } catch (error) {
    notWritten(error);
    return NOTHING;
  }
  return async () => {
    try {
      const after = await read(times);
      const now = basis.now();
      const gone = tasksGone(before.tasks, after.tasks, { now, lapseDays: inputs.taskLapseDays });
      const { how, by, reason = null } = cleared;
      await recordTaskExits(db, gone, { how, by, at: now, reason, person });
    } catch (error) {
      notWritten(error);
    }
  };
}

/** The client whose task a decision on each kind of record clears: the one the board names on that task. */
const DECIDED_ON = {
  remedy: "SELECT person_id FROM remedies WHERE id = ?1",
  call_ask: "SELECT person_id FROM call_asks WHERE id = ?1",
  grievance: "SELECT person_id FROM grievances WHERE id = ?1",
  number_change: "SELECT person_id FROM number_change_requests WHERE id = ?1",
  deletion_request: "SELECT person_id FROM deletion_requests WHERE id = ?1",
  dispute: "SELECT person_id FROM no_show_disputes WHERE id = ?1",
  no_show: "SELECT a.person_id FROM no_show_cases n JOIN appointments a ON a.id = n.appointment_id WHERE n.id = ?1",
  // A referral held for review is the referrer's task: the client whose code it came by.
  referral: "SELECT c.person_id FROM referral_attributions r JOIN referral_codes c ON c.code = r.code WHERE r.id = ?1",
} as const;

export type DecidedRecord = keyof typeof DECIDED_ON;

/** The client a decision on one record clears a task of; null where there is no such record, or none can be read. */
export async function personDecidedOn(
  db: D1Database,
  log: Logger,
  record: DecidedRecord,
  id: string,
): Promise<string | null> {
  try {
    return await db.prepare(DECIDED_ON[record]).bind(id).first<string | null>("person_id");
  } catch (error) {
    log.warn("task_exits_not_written", { record, error: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}
