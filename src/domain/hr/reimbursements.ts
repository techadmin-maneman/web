// Expense reports paid with salary (docs/hr/frappe-hr-design.md, "Expense reimbursements"): each report Zoho Expense
// approved by a month's last day and not yet reimbursed goes, summed for each person, as one Expense reimbursement line
// on that month's payroll, and is marked reimbursed there once the month's salaries are paid. A report goes in one
// month only. A submitter no Frappe employee matches, by the Zoho Expense user on their record or their company e-mail,
// is a task for Finance.

import { addDays, monthOf } from "../../lib/india-time.ts";
import type { ExpenseProvider, ExpenseReport } from "../../providers/expense/index.ts";
import type { HrEmployee } from "../../providers/hr/index.ts";
import type { HrContext } from "./employees.ts";
import { taskOnce } from "./tasks.ts";

const lastDayOf = (month: string): string => addDays(`${monthOf(addDays(`${month}-28`, 7))}-01`, -1);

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

/** Each person's reports for the month, and the submitters no employee matched. */
async function owedFor(context: HrContext, month: string, reports: readonly ExpenseReport[]) {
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
  return { owed, unmatched: [...unmatched.values()] };
}

/**
 * Sends each person's approved reports to the month's payroll as one Expense reimbursement line, in place of what went
 * before, while their slip is a draft; a person whose slip is submitted has theirs go the next month. How many lines
 * went, and the submitters Frappe does not know.
 */
export async function collectReimbursements(
  context: HrContext,
  expense: ExpenseProvider,
  month: string,
): Promise<{ sent: number; unmatched: string[] }> {
  const { db, hr, now } = context;
  const { owed, unmatched } = await owedFor(context, month, await expense.approvedUnpaid(lastDayOf(month)));
  for (const report of unmatched) {
    const about = `${report.submitterName}'s approved expense reports wait for a Frappe employee`;
    const what = `${about}: set their Zoho Expense user on their Frappe record (${report.number}).`;
    await taskOnce(db, now, { what, city: null, about, department: "finance" });
  }
  let sent = 0;
  for (const { employee, reports } of owed.values()) {
    if (await hr.slipSubmitted(employee.id, month)) continue;
    const paise = reports.reduce((sum, report) => sum + report.paise, 0);
    const line = { employeeId: employee.id, amount: paise / 100, payrollDate: lastDayOf(month) };
    const marker = `reimbursement:${employee.id}:${month}`;
    if ((await hr.sendPayLine({ ...line, component: "Expense reimbursement", marker })) === "sent") sent += 1;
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
  }
  return { sent, unmatched: unmatched.map((report) => report.submitterName).sort() };
}

/** Once the month's salaries are paid: each of its reports marked reimbursed in Zoho Expense, once. How many. */
export async function markReimbursed(
  context: Pick<HrContext, "db" | "now">,
  expense: ExpenseProvider,
  paid: { readonly month: string; readonly on: string },
): Promise<number> {
  const { db, now } = context;
  const { results } = await db
    .prepare("SELECT report_id, amount_paise FROM hr_reimbursements WHERE month = ?1 AND reimbursed_at IS NULL")
    .bind(paid.month)
    .all<{ report_id: string; amount_paise: number }>();
  for (const report of results) {
    await expense.markReimbursed(
      { id: report.report_id, paise: report.amount_paise },
      { date: paid.on, reference: `Payroll ${paid.month}` },
    );
    await db
      .prepare("UPDATE hr_reimbursements SET reimbursed_at = ?2 WHERE report_id = ?1")
      .bind(report.report_id, now.toISOString())
      .run();
  }
  return results.length;
}
