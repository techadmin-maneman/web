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
export const counted = (sent: LineSent): number => (sent === "sent" || sent === "withdrawn" ? 1 : 0);

/** Sends the line, or takes it back where its figure is nothing. */
export async function sendLine(
  context: HrContext,
  person: PaidPerson,
  line: { readonly component: HrPayLine["component"]; readonly rupees: number; month: string; marker: string },
): Promise<LineSent> {
  const { hr } = context;
  if (line.rupees <= 0) return hr.withdrawPayLine(person.employeeId, line.marker);
  const payrollDate = await payDayOf(context, person.employeeId, line.month);
  if (payrollDate === null) {
    const about = `${person.name} left before ${line.month}, so ${line.marker} was not sent to payroll`;
    const what = `${about}: add its Rs ${String(line.rupees)} to their full and final settlement.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
    return "left";
  }
  const sent = await hr.sendPayLine({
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
