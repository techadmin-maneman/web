// The HR sync's work from the cron (docs/hr/frappe-hr-design.md): sending the leave waiting to reach Frappe, reading
// what Frappe changed that a webhook missed, and switching off the technicians Frappe says have left.

import { sendAttendance } from "../domain/hr/attendance.ts";
import { switchOffRelieved, type PayContext } from "../domain/hr/employees.ts";
import { sendPayrollInputs } from "../domain/hr/payroll-inputs.ts";
import { taskOnce } from "../domain/hr/tasks.ts";
import { postRecentPayroll } from "../domain/hr/payroll-post.ts";
import { pushPending, type PushContext } from "../domain/hr/leave-push.ts";
import { reconcile } from "../domain/hr/reconcile.ts";
import { assignAllWeeklyOffs } from "../domain/hr/weekly-off.ts";
import { addDays, indiaDate, monthOf } from "../lib/india-time.ts";
import type { CronContext } from "./cron.ts";

/** Each night: technicians whose relieving date has passed are switched off (src/domain/hr/employees.ts). */
export const hrRelievingJob = async ({ env, deps, slot }: CronContext) => ({
  switched_off: await switchOffRelieved(env.DB, slot?.date ?? indiaDate(deps.now()), deps.now()),
});

/** What the sync works with; null where HR_PROVIDER is "none". */
async function syncContext({ env, deps, config, inputs }: CronContext): Promise<(PushContext & PayContext) | null> {
  const hr = deps.hr;
  if (hr === null) return null;
  const { workingHours, halfDayLeaveHours } = await inputs();
  const now = deps.now();
  return {
    db: env.DB,
    hr,
    environment: config.environment,
    now,
    clock: deps.now,
    hours: workingHours,
    halfDayMinutes: halfDayLeaveHours * 60,
  };
}

/** Every five minutes: leave recorded or taken back in the console that has not yet reached Frappe. */
export async function hrPendingJob(cron: CronContext) {
  const context = await syncContext(cron);
  return context === null ? { sent: 0 } : { sent: await pushPending(context) };
}

/**
 * Each hour: what Frappe changed that a webhook missed, the leave Frappe refused, sent again, and in production any
 * payroll or payout a webhook missed, posted to Books.
 */
export async function hrReconcileJob(cron: CronContext) {
  const context = await syncContext(cron);
  if (context === null) return { employees: 0, leave: 0, sent: 0, books: { posted: 0, failed: 0 } };
  const { deps, config } = cron;
  const payout = { expense: deps.expense, bankAccountId: config.settings.zohoBooks?.bankAccountId ?? null };
  const done = { ...(await reconcile(context)), books: await postRecentPayroll(context, deps.books, payout) };
  // Each posting that failed is tried again next hour; the run fails, so a month stuck short of Books is told.
  if (done.books.failed > 0) throw new Error(`payroll_postings_failed: ${String(done.books.failed)}`);
  return done;
}

/** Each night: each linked technician's day, from their visits' check-ins and closes, as Frappe's attendance. */
export async function hrAttendanceJob(cron: CronContext) {
  const context = await syncContext(cron);
  if (context === null) return { logged: 0, refused: 0 };
  return sendAttendance(context, cron.slot?.date ?? indiaDate(context.now));
}

/** On the 1st: the month before's visit pay and holiday pay, to Frappe's payroll (src/domain/hr/payroll-inputs.ts). */
export async function hrPayrollInputsJob(cron: CronContext) {
  const context = await syncContext(cron);
  const today = cron.slot?.date ?? indiaDate(cron.deps.now());
  if (context === null || !today.endsWith("-01")) return { sent: 0, refused: 0 };
  const month = monthOf(addDays(today, -1));
  const sent = await sendPayrollInputs(context, month, { by: "cron", expense: cron.deps.expense });
  if (typeof sent === "string") {
    // Finance pressed Send as the 1st's run began, and theirs may have sent nothing, where the figures had moved.
    const about = `${month}'s pay was already being sent on the 1st`;
    const what = `${about}. Open Technician pay and check that it went.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
    return { sent: 0, refused: 0 };
  }
  if (sent.refused > 0) {
    const about = `Payroll has not confirmed ${String(sent.refused)} of ${month}'s people`;
    const what = `${about}. Open Technician pay and send ${month} again.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
  }
  return { sent: sent.sent, refused: sent.refused };
}

/** Each night: every linked technician and Care member holds the field list of their weekly off, from today. */
export async function hrWeeklyOffsJob(cron: CronContext) {
  const context = await syncContext(cron);
  if (context === null) return { ran: false, refused: 0 };
  return { ran: true, refused: await assignAllWeeklyOffs(context, cron.slot?.date ?? indiaDate(context.now)) };
}
