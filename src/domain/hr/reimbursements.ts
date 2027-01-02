// Expense reports paid with salary (docs/hr/frappe-hr-design.md, "Expense reimbursements"): each report Zoho Expense
// approved by a month's last day and not yet reimbursed goes, summed for each person, as one Expense reimbursement line
// on that month's payroll, and is marked reimbursed there once an approved payslip that carries it is paid. A report
// goes in one month only (./reimbursement-months.ts), and one no longer approved and unpaid leaves the line. A submitter
// no Frappe employee matches, by the Zoho Expense user on their record or their company e-mail, is a task for Finance.
// Each person goes on their own: one Frappe refuses holds up no other.

import { addMonths, indiaDate, monthOf } from "../../lib/india-time.ts";
import type { ExpenseProvider, ExpenseReport } from "../../providers/expense/index.ts";
import type { HrEmployee } from "../../providers/hr/index.ts";
import type { Claim } from "./claims.ts";
import type { HrContext, PayContext } from "./employees.ts";
import { lastDayOf, payDayOf, rupeesOf, sendLine, whoIs, type PaidPerson } from "./pay-lines.ts";
import type { Tally } from "./pay-tally.ts";
import {
  EXPENSES,
  expensesMarker,
  freed,
  hold,
  lastAsked,
  sentRows,
  standingOf,
  type Going,
  type Standing,
} from "./reimbursement-months.ts";
import { taskOnce, tellFinance, type Tell } from "./tasks.ts";

/** How many other months are asked about a report that no row places. */
const MONTHS_BACK = 12;

interface Claimant {
  readonly person: PaidPerson;
  readonly reports: readonly ExpenseReport[];
}

/** The Frappe employee a report is owed to: by the Zoho Expense user on their record, then by company e-mail. */
async function employeeOf({ hr }: HrContext, report: ExpenseReport): Promise<HrEmployee | null> {
  const byUser = await hr.employeeByExpenseUser({ id: report.submitterId, email: report.submitterEmail });
  if (byUser !== null || report.submitterEmail === null) return byUser;
  return hr.employeeByEmail(report.submitterEmail);
}

/** The reports approved by the month's last day and unpaid, by whom they are owed to, and those nobody matched. */
export async function expensesOwed(context: HrContext, expense: ExpenseProvider, month: string) {
  const last = lastDayOf(month);
  // Approved by the month's last day: asked of Zoho Expense, and held to here as well.
  const reports = (await expense.approvedUnpaid(last)).filter(
    (report) => report.approvedDate === null || report.approvedDate <= last,
  );
  const owed = new Map<string, Claimant>();
  const unmatched: ExpenseReport[] = [];
  for (const submitter of new Set(reports.map((report) => report.submitterId))) {
    const [first, ...others] = reports.filter((report) => report.submitterId === submitter);
    if (first === undefined) continue;
    const employee = await employeeOf(context, first);
    if (employee === null) {
      unmatched.push(first);
      continue;
    }
    const { id: employeeId, name, relievingDate } = employee;
    const before = owed.get(employeeId)?.reports ?? [];
    owed.set(employeeId, { person: { employeeId, name, relievingDate }, reports: [...before, first, ...others] });
  }
  return { owed, unmatched };
}

export type ExpensesOwed = Awaited<ReturnType<typeof expensesOwed>>;

const numbersOf = (reports: readonly ExpenseReport[]): string =>
  reports
    .map((report) => report.number)
    .sort()
    .join(", ");

/** Payroll holds neither the sum asked for nor none: nothing of it moves until Finance has put it right. */
function otherSum(standing: Standing, asked: number, numbers: string, name: string): Tell {
  const { employeeId, month, isApproved, held } = standing;
  const about = `${whoIs({ employeeId, name })}: expenses for ${month}, ${numbers}`;
  const what = isApproved
    ? "If that payslip did not pay them, pay them in Frappe; then mark them in Zoho Expense."
    : "Make the draft payslip again, then send the month again.";
  return { about, what: `${what} Payroll has ${rupeesOf(held)}, not ${rupeesOf(asked)}.` };
}

/** The ended months, but for this one, in which a report with no row may stand on a line nobody recorded. */
function monthsSince(report: ExpenseReport, month: string, now: Date): string[] {
  const ended = addMonths(monthOf(indiaDate(now)), -1);
  const first = report.approvedDate === null ? "" : monthOf(report.approvedDate);
  return Array.from({ length: MONTHS_BACK }, (_, back) => addMonths(ended, -back)).filter(
    (each) => each >= first && each !== month,
  );
}

/**
 * Which of the person's reports would go in the month, asked of payroll and written nowhere: each stays in the month it
 * belongs to until payroll holds it no more. Refused, all of them, where that can't be told of one.
 */
export async function expensesFor(context: PayContext, month: string, { person, reports }: Claimant) {
  const none = { going: [] as Going[], tell: [] as Tell[], paise: 0 };
  // Once their payslip is approved nothing more goes with it: what it did not pay goes with the next month.
  const slip = await context.hr.slip(person.employeeId, month);
  if (slip?.approved === true) return { ...none, isClosed: true };
  const asked = new Map<string, Promise<Standing>>();
  const standing = (employeeId: string, at: string) => {
    const found = asked.get(`${at} ${employeeId}`) ?? standingOf(context, employeeId, at);
    asked.set(`${at} ${employeeId}`, found);
    return found;
  };
  const rows = await sentRows(
    context.db,
    reports.map((report) => report.id),
  );
  const going: Going[] = [];
  const others = new Map<Standing, ExpenseReport[]>();
  const moved: Tell[] = [];
  const setAside = (at: Standing, report: ExpenseReport) => others.set(at, [...(others.get(at) ?? []), report]);
  for (const report of reports) {
    const from = rows.get(report.id) ?? null;
    if (from === null) {
      const held = await Promise.all(
        monthsSince(report, month, context.now).map((each) => standing(person.employeeId, each)),
      );
      const odd = held.find((each) => each.held !== 0 && each.held !== each.asked);
      if (odd === undefined) going.push({ report, from });
      else setAside(odd, report);
      continue;
    }
    if (from.month === month && from.employee_id === person.employeeId) {
      going.push({ report, from: null });
      continue;
    }
    const at = await standing(from.employee_id, from.month);
    const fate = at.fateOf(from);
    if (fate === "free") going.push({ report, from });
    if (fate === "other") setAside(at, report);
    if (fate === "held" && from.employee_id !== person.employeeId && !at.isApproved) {
      const about = `${whoIs(person)}: expenses for ${from.month}, ${report.number}, are on ${from.employee_id}`;
      const then = from.month === month ? "send it again ten minutes later" : `send ${month} ten minutes later`;
      moved.push({ about, what: `Send ${from.month} again to take them back, then ${then}.` });
    }
  }
  const odd = [...others].map(([at, theirs]) => otherSum(at, at.asked, numbersOf(theirs), person.name));
  const paise = going.reduce((sum, { report }) => sum + report.paise, 0);
  return { going, tell: [...odd, ...moved], paise, isClosed: false };
}

/** What a month's send goes by: its own claim, and who is counted as what. */
export interface Sending {
  readonly claim: Claim;
  readonly tally: Tally;
}

/** Sends one person's line: their reports held to the month first, all of them or none. How many lines changed. */
async function sendTheirs(
  context: PayContext,
  month: string,
  { person, reports }: Claimant,
  { claim, tally }: Sending,
): Promise<void> {
  const { employeeId: who } = person;
  const worked = await tally.read(who, () => expensesFor(context, month, { person, reports }));
  if (worked === "skipped") return;
  const writing = { ...context, mayWrite: await claim.keep() };
  const line = { component: EXPENSES, month, marker: expensesMarker(who, month) } as const;
  await tally.write(who, async () => {
    await tellFinance(context.db, context.now, worked.tell);
    if (payDayOf(person, month) === null) {
      return worked.paise === 0 ? 0 : sendLine(writing, person, { ...line, paise: worked.paise });
    }
    const going = await freed(writing, month, worked.going);
    if (going.length < worked.going.length) tally.note(who, "left_out");
    const paise = going.reduce((sum, { report }) => sum + report.paise, 0);
    if (!tally.mayGo(who, "expenses", paise) || worked.isClosed) return 0;
    if (going.length === 0) {
      // Owed nothing in the month now: the line sent for reports that have since left it is taken back.
      const { rows } = await lastAsked(context.db, who, month);
      return rows.some((row) => row.reimbursed_at === null) ? sendLine(writing, person, { ...line, paise }) : 0;
    }
    const isHeld = await tally.read(who, () => hold(context, claim, { employeeId: who, month }, going));
    if (isHeld === false) tally.note(who, "left_out");
    return isHeld === true ? sendLine(writing, person, { ...line, paise }) : 0;
  });
}

/** Everyone with a report the month has sent and not paid, whose line is taken back where none of them is owed now. */
async function sentBefore({ db }: HrContext, month: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT employee_id FROM hr_reimbursements WHERE month = ?1 AND reimbursed_at IS NULL")
    .bind(month)
    .all<{ employee_id: string }>();
  return results.map((row) => row.employee_id);
}

/**
 * Sends each person's approved reports to the month's payroll as one Expense reimbursement line, in place of what went
 * before, while their slip is not approved; a person whose slip is has theirs go the next month.
 */
export async function sendExpenses(
  context: PayContext,
  month: string,
  { owed, unmatched }: ExpensesOwed,
  sending: Sending,
): Promise<void> {
  const { db, hr, now } = context;
  const { tally } = sending;
  for (const report of unmatched) {
    const about = `${report.submitterName}'s approved expense reports wait for a Frappe employee`;
    const what = `${about}: set their Zoho Expense user on their Frappe record (${report.number}).`;
    await taskOnce(db, now, { what, city: null, about, department: "finance" });
  }
  for (const [who, theirs] of owed) {
    if (tally.wasRead(who, "expenses")) await sendTheirs(context, month, theirs, sending);
  }
  for (const employeeId of await sentBefore(context, month)) {
    if (owed.has(employeeId)) continue;
    const employee = await tally.read(employeeId, () => hr.employee(employeeId));
    if (employee === "skipped") continue;
    const person = { employeeId, name: employee?.name ?? employeeId, relievingDate: null };
    await sendTheirs(context, month, { person, reports: [] }, sending);
  }
}

/** What an approved, paid payslip carried of its person's expenses, in paise. */
export interface PaidExpenses {
  readonly employeeId: string;
  readonly paise: number;
}

/**
 * Once an entry's salaries are paid: the reports each payslip carried marked reimbursed in Zoho Expense, once. Those of
 * a payslip that carried none go with the next month; of one that carried another sum, Finance is told. One Zoho Expense
 * refuses waits for the next pass, and Finance is told. How many were marked.
 */
export async function markReimbursed(
  context: Pick<HrContext, "db" | "now">,
  expense: ExpenseProvider,
  paid: { readonly month: string; readonly on: string; readonly slips: readonly PaidExpenses[] },
): Promise<number> {
  const { db, now } = context;
  const { month } = paid;
  let marked = 0;
  const failed: string[] = [];
  for (const { employeeId, paise } of paid.slips) {
    const asked = await lastAsked(db, employeeId, month);
    const waiting = asked.newest.filter((row) => row.reimbursed_at === null);
    if (waiting.length === 0 || paise === 0) continue;
    if (paise !== asked.paise) {
      const about = `${employeeId}: expenses paid for ${month} are not the reports sent`;
      const what = `The payslip has ${rupeesOf(paise)}, the reports ${rupeesOf(asked.paise)}. Mark those it paid in Zoho Expense.`;
      await tellFinance(db, now, [{ about, what }]);
      continue;
    }
    for (const report of waiting) {
      try {
        await expense.markReimbursed(
          { id: report.report_id, paise: report.amount_paise },
          { date: paid.on, reference: `Payroll ${month}` },
        );
      } catch {
        failed.push(report.report_number);
        continue;
      }
      await db
        .prepare("UPDATE hr_reimbursements SET reimbursed_at = ?2 WHERE report_id = ?1")
        .bind(report.report_id, now.toISOString())
        .run();
      marked += 1;
    }
  }
  if (failed.length > 0) {
    const about = `${month}'s expense reports are not all marked paid in Zoho Expense`;
    const what = `${about}: ${failed.join(", ")}. The console tries again each hour.`;
    await taskOnce(db, now, { what, city: null, about, department: "finance" });
  }
  return marked;
}
