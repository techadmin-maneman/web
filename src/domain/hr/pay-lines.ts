// A line of pay the console sends to Frappe HR's payroll as an Additional Salary (docs/hr/frappe-hr-design.md): dated
// the month's last day, or the day someone who left within the month left, since Frappe refuses a line dated after an
// employee's relieving date. Someone who left before the month began has none sent, and Finance adds it to their full
// and final settlement. A figure come to nothing takes back the line sent before it.

import { addDays, monthOf } from "../../lib/india-time.ts";
import type { HrPayLine } from "../../providers/hr/index.ts";
import type { HrContext } from "./employees.ts";
import { taskOnce } from "./tasks.ts";

export const nextMonth = (month: string): string => monthOf(addDays(`${month}-28`, 7));
export const lastDayOf = (month: string): string => addDays(`${nextMonth(month)}-01`, -1);

/** Who a line is for: their Frappe employee, and their name as Finance knows it. */
export interface PaidPerson {
  readonly employeeId: string;
  readonly name: string;
}

/** A line of pay for one person: what it is for, its figure, the month it is paid in, and the marker it is known by. */
export interface PayLine {
  readonly component: HrPayLine["component"];
  readonly rupees: number;
  readonly month: string;
  readonly marker: string;
}

/** What a person is owed as it stands: the line to write, none where nothing is, and what Finance is to settle by hand. */
export interface WorkedOut {
  readonly line: PayLine | null;
  readonly tell: readonly { readonly what: string; readonly about?: string }[];
}

/** Tells Finance what was worked out, then writes its line: 1 where Frappe took a change, else 0. */
export async function writeWorkedOut(context: HrContext, person: PaidPerson, { line, tell }: WorkedOut) {
  for (const task of tell) await taskOnce(context.db, context.now, { ...task, city: null, department: "finance" });
  return line === null ? 0 : counted(await sendLine(context, person, line));
}

/** Whether payroll would take the line: of some sum, for one not gone before its month, on no other employee. */
export async function wouldGo(context: HrContext, person: PaidPerson, line: PayLine): Promise<boolean> {
  if (line.rupees <= 0 || (await payDayOf(context, person.employeeId, line.month)) === null) return false;
  if ((await context.hr.payLine(person.employeeId, line.marker)) !== null) return true;
  return !(await context.hr.lineElsewhere(person.employeeId, line.marker));
}

/** The day a line of the month is dated for the employee; null where they left before it began. */
async function payDayOf(context: HrContext, employeeId: string, month: string): Promise<string | null> {
  const last = lastDayOf(month);
  const left = (await context.hr.employee(employeeId))?.relievingDate ?? null;
  if (left === null || left >= last) return last;
  return left >= `${month}-01` ? left : null;
}

/**
 * What became of a line: Frappe took it or took it back, held it as it was, it was held back for one who left, or one
 * under its marker stands on another employee.
 */
export type LineSent = "sent" | "same" | "withdrawn" | "none" | "left" | "elsewhere";

/** 1 where Frappe took a change, else 0: what a send counts. */
const counted = (sent: LineSent): number => (sent === "sent" || sent === "withdrawn" ? 1 : 0);

/** Sends the line at its figure, dated for a leaver; one who left before the month gets none, and Finance is told. */
async function sendFigure(context: HrContext, person: PaidPerson, line: PayLine): Promise<LineSent> {
  const payrollDate = await payDayOf(context, person.employeeId, line.month);
  if (payrollDate === null) {
    const about = `${person.name} left before ${line.month}, so ${line.marker} was not sent to payroll`;
    const what = `${about}: add its Rs ${String(line.rupees)} to their full and final settlement.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
    return "left";
  }
  const sent = await context.hr.sendPayLine({
    employeeId: person.employeeId,
    component: line.component,
    amount: line.rupees,
    payrollDate,
    marker: line.marker,
  });
  if (sent === "elsewhere") {
    // Linked to another Frappe employee since the line went: the line stands on the one before.
    const about = `${line.marker} stands on another Frappe employee than ${person.name}'s`;
    const what = `${about}: take it back there in Frappe, then send the month again.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
  }
  return sent;
}

/**
 * Sends the line, or takes it back where its figure is nothing. A draft slip keeps the lines it was made with, so a
 * change after HR made the month's draft is told to Finance: the draft is made again before it is approved. `settled`
 * records what became of the line, before anything else is asked of Frappe, which may fail.
 */
export async function sendLine(
  context: HrContext,
  person: PaidPerson,
  line: PayLine,
  settled?: (sent: LineSent) => Promise<void>,
): Promise<LineSent> {
  const { hr } = context;
  const sent =
    line.rupees <= 0
      ? await hr.withdrawPayLine(person.employeeId, line.marker)
      : await sendFigure(context, person, line);
  await settled?.(sent);
  if (counted(sent) === 1 && (await hr.slipDrafted(person.employeeId, line.month))) {
    const about = `${person.name}'s draft payslip for ${line.month} no longer matches the console's pay lines`;
    const what = `${about}: delete the draft and create it again from the Payroll Entry before approving it.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
  }
  return sent;
}
