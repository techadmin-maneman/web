// Expense reports paid with salary (docs/hr/frappe-hr-design.md, "Expense reimbursements"): each report Zoho Expense
// approved by a month's last day and not yet reimbursed goes, summed for each person, as one Expense reimbursement line
// on that month's payroll, and is marked reimbursed there once the month's salaries are paid. A report goes in one
// month only, and one no longer approved and unpaid is taken back out of it. A submitter no Frappe employee matches, by
// the Zoho Expense user on their record or their company e-mail, is a task for Finance. Each person goes on their own:
// one Frappe refuses holds up no other.

import type { ExpenseProvider, ExpenseReport } from "../../providers/expense/index.ts";
import type { HrEmployee } from "../../providers/hr/index.ts";
import { claimed } from "./claims.ts";
import type { HrContext } from "./employees.ts";
import { lastDayOf, sendLine, type PayLine } from "./pay-lines.ts";
import type { Tally } from "./pay-tally.ts";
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

type ExpensesOwed = Awaited<ReturnType<typeof expensesOwed>>;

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

/** Records the person's reports as gone in the line's month. */
async function recordGone(
  { db, now }: HrContext,
  employee: HrEmployee,
  line: PayLine,
  reports: readonly ExpenseReport[],
): Promise<void> {
  await db.batch(
    reports.map((report) =>
      db
        .prepare(
          `INSERT INTO hr_reimbursements (report_id, report_number, employee_id, month, amount_paise, sent_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT (report_id) DO UPDATE SET amount_paise = ?5, sent_at = ?6`,
        )
        .bind(report.id, report.number, employee.id, line.month, report.paise, now.toISOString()),
    ),
  );
}

/**
 * The month's reports sent before that are no longer approved and unpaid, taken out of it; the line of anyone now owed
 * nothing, taken back. A person's reports leave the month only once their line is settled, for one still owed in
 * `written`, so one Frappe refuses is tried again with the next send.
 */
async function takeBackGone(
  context: HrContext,
  month: string,
  { reports, owed, written }: ExpensesOwed & { readonly written: ReadonlySet<string> },
  tally: Tally,
) {
  const { db, hr } = context;
  const { results: gone } = await db
    .prepare(
      `SELECT report_id, employee_id FROM hr_reimbursements
       WHERE month = ?1 AND reimbursed_at IS NULL AND report_id NOT IN (SELECT value FROM json_each(?2))`,
    )
    .bind(month, JSON.stringify(reports.map((report) => report.id)))
    .all<{ report_id: string; employee_id: string }>();
  for (const employeeId of new Set(gone.map((report) => report.employee_id))) {
    // One still owed has their line sent again at what they are owed now; one owed nothing has it taken back.
    if (owed.has(employeeId)) {
      if (!written.has(employeeId)) continue;
    } else {
      const employee = await tally.read(employeeId, "expenses", () => hr.employee(employeeId));
      if (employee === "skipped") continue;
      // Through sendLine at nothing, which tells Finance of a draft slip the line stood on.
      const line = {
        component: "Expense reimbursement" as const,
        rupees: 0,
        month,
        marker: `reimbursement:${employeeId}:${month}`,
      };
      const isSettled = await tally.write(employeeId, async () =>
        (await sendLine(context, { employeeId, name: employee?.name ?? employeeId }, line)) === "withdrawn" ? 1 : 0,
      );
      if (!isSettled) continue;
    }
    const theirs = gone.filter((report) => report.employee_id === employeeId).map((report) => report.report_id);
    await db
      .prepare("DELETE FROM hr_reimbursements WHERE report_id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(theirs))
      .run();
  }
}

/**
 * Sends each person's approved reports to the month's payroll as one Expense reimbursement line, in place of what went
 * before, while their slip is a draft; a person whose slip is submitted has theirs go the next month. The lines that
 * went, and whom Frappe refused or would not read, are counted in `tally`. False, with nothing sent, while another
 * month's are being sent: a report goes in one month only, so one month's go at a time.
 */
export async function collectReimbursements(
  context: HrContext,
  month: string,
  expenses: ExpensesOwed,
  tally: Tally,
): Promise<boolean> {
  const done = await claimed(context.db, "expenses", context.now, async () => {
    await sendExpenses(context, month, expenses, tally);
    return true;
  });
  return done !== "busy";
}

async function sendExpenses(context: HrContext, month: string, expenses: ExpensesOwed, tally: Tally): Promise<void> {
  for (const report of expenses.unmatched) {
    const about = `${report.submitterName}'s approved expense reports wait for a Frappe employee`;
    const what = `${about}: set their Zoho Expense user on their Frappe record (${report.number}).`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
  }
  // Read again: `expenses` may be older than another month's send. Someone with a report gone in it is left out whole,
  // as not read, never sent a sum that was not agreed to.
  const sent = await sentBefore(context.db, expenses.reports);
  const written = new Set<string>();
  for (const { employee, reports } of expenses.owed.values()) {
    const line = await tally.read(employee.id, "expenses", async () => {
      if (reports.some((report) => (sent.get(report.id) ?? month) !== month)) throw new Error("gone_in_another_month");
      return reimbursementLine(context, employee, month, reports);
    });
    if (line === "skipped" || line === null) continue;
    await tally.write(employee.id, async () => {
      const gone = await sendLine(context, { employeeId: employee.id, name: employee.name }, line, async (what) => {
        if (what === "left") return;
        await recordGone(context, employee, line, reports);
        written.add(employee.id);
      });
      return gone === "sent" ? 1 : 0;
    });
  }
  await takeBackGone(context, month, { ...expenses, written }, tally);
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
