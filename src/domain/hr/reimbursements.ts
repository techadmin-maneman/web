// Expense reports paid with salary (docs/hr/frappe-hr-design.md, "Expense reimbursements"): each report Zoho Expense
// approved by a month's last day and not yet reimbursed goes, summed for each person, as one Expense reimbursement line
// on that month's payroll, and is marked reimbursed there once the month's salaries are paid. A report goes in one
// month only, and one no longer approved and unpaid is taken back out of it. A submitter no Frappe employee matches, by
// the Zoho Expense user on their record or their company e-mail, is a task for Finance. Each person goes on their own:
// one Frappe refuses holds up no other.

import type { ExpenseProvider, ExpenseReport } from "../../providers/expense/index.ts";
import { HrRefused, type HrEmployee } from "../../providers/hr/index.ts";
import type { HrContext } from "./employees.ts";
import { lastDayOf, sendLine, type PayLine } from "./pay-lines.ts";
import { taskOnce } from "./tasks.ts";

/** The Frappe employee a report is owed to: by the Zoho Expense user on their record, then by company e-mail. */
async function employeeOf(context: HrContext, report: ExpenseReport): Promise<HrEmployee | null> {
  const { hr } = context;
  const byUser = await hr.employeeByExpenseUser({ id: report.submitterId, email: report.submitterEmail });
  if (byUser !== null || report.submitterEmail === null) return byUser;
  return hr.employeeByEmail(report.submitterEmail);
}

/** The reports sent in a payroll before, by report, with the month each went in. */
async function sentBefore(db: D1Database, reports: readonly ExpenseReport[]): Promise<Map<string, string>> {
  const { results } = await db
    .prepare("SELECT report_id, month FROM hr_reimbursements WHERE report_id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(reports.map((report) => report.id)))
    .all<{ report_id: string; month: string }>();
  return new Map(results.map((row) => [row.report_id, row.month]));
}

/** The month's approved reports, each person's own among them, and the submitters no employee matched. */
export async function expensesOwed(context: HrContext, expense: ExpenseProvider, month: string) {
  const last = lastDayOf(month);
  // Approved by the month's last day: asked of Zoho Expense, and held to here as well.
  const reports = (await expense.approvedUnpaid(last)).filter(
    (report) => report.approvedDate === null || report.approvedDate <= last,
  );
  const sent = await sentBefore(context.db, reports);
  const owed = new Map<string, { employee: HrEmployee; reports: ExpenseReport[] }>();
  const unmatched = new Map<string, ExpenseReport>();
  for (const report of reports) {
    if ((sent.get(report.id) ?? month) !== month) continue;
    const employee = await employeeOf(context, report);
    if (employee === null) {
      unmatched.set(report.submitterId, report);
      continue;
    }
    const theirs = owed.get(employee.id) ?? { employee, reports: [] };
    owed.set(employee.id, { ...theirs, reports: [...theirs.reports, report] });
  }
  return { reports, owed, unmatched: [...unmatched.values()] };
}

/** The person's reports as one line, while their slip is a draft. */
export async function reimbursementLine(
  { hr }: HrContext,
  employee: HrEmployee,
  month: string,
  reports: readonly ExpenseReport[],
): Promise<PayLine | null> {
  if (await hr.slipSubmitted(employee.id, month)) return null;
  const paise = reports.reduce((sum, report) => sum + report.paise, 0);
  const marker = `reimbursement:${employee.id}:${month}`;
  return { component: "Expense reimbursement", rupees: paise / 100, month, marker };
}

/** Sends the person's reports as one line, and records each as gone in the month. */
async function reimburse(context: HrContext, employee: HrEmployee, month: string, reports: readonly ExpenseReport[]) {
  const { db, now } = context;
  const line = await reimbursementLine(context, employee, month, reports);
  if (line === null) return 0;
  const sent = await sendLine(context, { employeeId: employee.id, name: employee.name }, line);
  if (sent === "left") return 0;
  await db.batch(
    reports.map((report) =>
      db
        .prepare(
          `INSERT INTO hr_reimbursements (report_id, report_number, employee_id, month, amount_paise, sent_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT (report_id) DO UPDATE SET amount_paise = ?5, sent_at = ?6`,
        )
        .bind(report.id, report.number, employee.id, month, report.paise, now.toISOString()),
    ),
  );
  return sent === "sent" ? 1 : 0;
}

/**
 * The month's reports sent before that are no longer approved and unpaid, taken out of it; the line of anyone now owed
 * nothing, taken back. A person's reports leave the month only once their line is settled, so one Frappe refuses is
 * tried again with the next send. How many lines were taken back, and how many people Frappe refused.
 */
async function takeBackGone(
  context: HrContext,
  month: string,
  reports: readonly ExpenseReport[],
  owed: ReadonlySet<string>,
): Promise<{ taken: number; refused: number }> {
  const { db, hr } = context;
  const { results: gone } = await db
    .prepare(
      `SELECT report_id, employee_id FROM hr_reimbursements
       WHERE month = ?1 AND reimbursed_at IS NULL AND report_id NOT IN (SELECT value FROM json_each(?2))`,
    )
    .bind(month, JSON.stringify(reports.map((report) => report.id)))
    .all<{ report_id: string; employee_id: string }>();
  const tally = { taken: 0, refused: 0 };
  for (const employeeId of new Set(gone.map((report) => report.employee_id))) {
    try {
      // One still owed has their line sent again at what they are owed now; one owed nothing has it taken back.
      if (!owed.has(employeeId)) {
        // Through sendLine at nothing, which tells Finance of a draft slip the line stood on.
        const name = (await hr.employee(employeeId))?.name ?? employeeId;
        const line = {
          component: "Expense reimbursement" as const,
          rupees: 0,
          month,
          marker: `reimbursement:${employeeId}:${month}`,
        };
        if ((await sendLine(context, { employeeId, name }, line)) === "withdrawn") tally.taken += 1;
      }
    } catch (error) {
      if (!(error instanceof HrRefused && error.reason === "not_test")) tally.refused += 1;
      continue;
    }
    const theirs = gone.filter((report) => report.employee_id === employeeId).map((report) => report.report_id);
    await db
      .prepare("DELETE FROM hr_reimbursements WHERE report_id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(theirs))
      .run();
  }
  return tally;
}

/**
 * Sends each person's approved reports to the month's payroll as one Expense reimbursement line, in place of what went
 * before, while their slip is a draft; a person whose slip is submitted has theirs go the next month. How many lines
 * went, how many people Frappe refused, and the submitters Frappe does not know.
 */
export async function collectReimbursements(
  context: HrContext,
  expense: ExpenseProvider,
  month: string,
): Promise<{ sent: number; refused: number; unmatched: string[] }> {
  const { db, now } = context;
  const { reports: approved, owed, unmatched } = await expensesOwed(context, expense, month);
  for (const report of unmatched) {
    const about = `${report.submitterName}'s approved expense reports wait for a Frappe employee`;
    const what = `${about}: set their Zoho Expense user on their Frappe record (${report.number}).`;
    await taskOnce(db, now, { what, city: null, about, department: "finance" });
  }
  const tally = { sent: 0, refused: 0 };
  const one = async (send: () => Promise<number>) => {
    try {
      tally.sent += await send();
    } catch (error) {
      if (!(error instanceof HrRefused && error.reason === "not_test")) tally.refused += 1;
    }
  };
  for (const { employee, reports } of owed.values()) await one(() => reimburse(context, employee, month, reports));
  const back = await takeBackGone(context, month, approved, new Set(owed.keys()));
  return {
    sent: tally.sent + back.taken,
    refused: tally.refused + back.refused,
    unmatched: unmatched.map((report) => report.submitterName).sort(),
  };
}

/**
 * Once an entry's salaries are paid: each report of its people for the month marked reimbursed in Zoho Expense, once.
 * One Zoho Expense refuses waits for the next pass, and Finance is told. How many were marked.
 */
export async function markReimbursed(
  context: Pick<HrContext, "db" | "now">,
  expense: ExpenseProvider,
  paid: { readonly month: string; readonly on: string; readonly employees: readonly string[] },
): Promise<number> {
  const { db, now } = context;
  const { results } = await db
    .prepare(
      `SELECT report_id, report_number, amount_paise FROM hr_reimbursements
       WHERE month = ?1 AND reimbursed_at IS NULL AND employee_id IN (SELECT value FROM json_each(?2))`,
    )
    .bind(paid.month, JSON.stringify(paid.employees))
    .all<{ report_id: string; report_number: string; amount_paise: number }>();
  const failed: string[] = [];
  for (const report of results) {
    try {
      await expense.markReimbursed(
        { id: report.report_id, paise: report.amount_paise },
        { date: paid.on, reference: `Payroll ${paid.month}` },
      );
    } catch {
      failed.push(report.report_number);
      continue;
    }
    await db
      .prepare("UPDATE hr_reimbursements SET reimbursed_at = ?2 WHERE report_id = ?1")
      .bind(report.report_id, now.toISOString())
      .run();
  }
  if (failed.length > 0) {
    const about = `${paid.month}'s expense reports are not all marked paid in Zoho Expense`;
    const what = `${about}: ${failed.join(", ")}. The console tries again each hour.`;
    await taskOnce(db, now, { what, city: null, about, department: "finance" });
  }
  return results.length - failed.length;
}
