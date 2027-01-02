// A line of pay the console sends to Frappe HR's payroll as an Additional Salary (docs/hr/frappe-hr-design.md): dated
// the month's last day, or the day someone who left within the month left, since Frappe refuses a line dated after an
// employee's relieving date. Someone who left before the month began has none sent, and Finance adds it to their full
// and final settlement. A figure come to nothing takes back the line sent before it. People are paid by their payslip,
// which keeps the lines it was made with, so after every line it is asked whether it carries what was sent.

import { addDays, monthOf } from "../../lib/india-time.ts";
import { HrRefused, type HrMonthSlip, type HrPayLine } from "../../providers/hr/index.ts";
import type { PayContext } from "./employees.ts";
import { closeTasks, tellFinance, type Tell } from "./tasks.ts";

export const nextMonth = (month: string): string => monthOf(addDays(`${month}-28`, 7));
export const lastDayOf = (month: string): string => addDays(`${nextMonth(month)}-01`, -1);

/** Who a line is for: their Frappe employee, their name as Finance knows it, and the day they left, if they have. */
export interface PaidPerson {
  readonly employeeId: string;
  readonly name: string;
  readonly relievingDate: string | null;
}

/** A line of pay: what it is for, its sum in paise, the month it is paid in, and the marker it is known by. */
export interface PayLine {
  readonly component: HrPayLine["component"];
  readonly paise: number;
  readonly month: string;
  readonly marker: string;
}

/** What a line is written with: the work's own context, and whether a write may still start (./claims.ts). */
export interface LineContext extends PayContext {
  readonly mayWrite: () => boolean;
}

/** How Finance's tasks open: who, as Frappe has them. */
export const whoIs = (person: Pick<PaidPerson, "employeeId" | "name">): string =>
  `${person.name} (${person.employeeId})`;

export const rupeesOf = (paise: number): string => `Rs ${String(Math.round(paise) / 100)}`;

/** The day a line of the month is dated for the person; null where they left before it began. */
export function payDayOf({ relievingDate: left }: PaidPerson, month: string): string | null {
  const last = lastDayOf(month);
  if (left === null || left >= last) return last;
  return left >= `${month}-01` ? left : null;
}

const aboutLine = (person: PaidPerson, { component, month }: PayLine): string =>
  `${whoIs(person)}: ${component.toLowerCase()} for ${month}`;

/** What Finance does about a payslip that does not carry its line, or that Frappe would not show. */
function mending(slip: HrMonthSlip | "unknown", line: PayLine, wasRefused: boolean): string {
  const should = `It should pay ${line.paise <= 0 ? "none" : rupeesOf(line.paise)}.`;
  if (slip === "unknown" || !slip.approved) {
    const first = wasRefused ? "Send the month again, then make" : "Make";
    return `${should} ${first} the draft again before it is approved.`;
  }
  return line.component === "Expense reimbursement"
    ? `${should} It is approved: where it pays none of them, they go with the next month.`
    : `${should} It is approved: settle the difference in Frappe.`;
}

/** Tells Finance where there is a payslip for the line's month and it does not carry the line as it was asked for. */
async function checkSlip(context: LineContext, person: PaidPerson, line: PayLine, wasRefused: boolean): Promise<void> {
  const slip = await context.hr.slip(person.employeeId, line.month).catch(() => "unknown" as const);
  if (slip === null) return;
  if (slip !== "unknown") {
    if ((slip.earnings[line.component] ?? 0) === Math.max(line.paise, 0)) return;
    // An approved slip's own visit pay is settled by the arrear (./month-pay.ts).
    if (slip.approved && line.component === "Visit pay") return;
  }
  const about = `${aboutLine(person, line)}: its payslip may not carry it`;
  await tellFinance(context.db, context.now, [{ about, what: mending(slip, line, wasRefused) }]);
}

/** Why a line is not payroll's to take: nobody to date it for, or one of its marker on another employee. */
export const notTaken = (person: PaidPerson, line: PayLine, why: "left" | "elsewhere"): Tell => {
  const about = aboutLine(person, line);
  return why === "left"
    ? {
        about: `${about}: they left before it, so it was not sent`,
        what: `Add its ${rupeesOf(line.paise)} to their full and final settlement.`,
      }
    : {
        about: `${about}: it stands on another Frappe employee`,
        what: "Take it back there, then send the month again; where its payslip is approved, settle it there.",
      };
};

/** Asks payroll for the line at its sum, or for none; a refusal is given back rather than thrown. */
async function askFor({ hr, mayWrite }: LineContext, person: PaidPerson, line: PayLine) {
  const { employeeId } = person;
  const payrollDate = payDayOf(person, line.month);
  try {
    if (line.paise <= 0) return await hr.withdrawPayLine(employeeId, line.marker, mayWrite);
    if (payrollDate === null) return "left";
    const { component, marker } = line;
    return await hr.sendPayLine({ employeeId, component, amount: line.paise / 100, payrollDate, marker }, mayWrite);
  } catch (error) {
    if (error instanceof HrRefused && error.reason !== "not_test") return error;
    throw error;
  }
}

/**
 * Sends the line, or takes it back where its sum is nothing: 1 where payroll took a change, else 0. Finance is told where
 * payroll has not confirmed it, and where a payslip already made does not carry it, whatever became of it.
 */
export async function sendLine(context: LineContext, person: PaidPerson, line: PayLine): Promise<number> {
  const { db, now } = context;
  const became = await askFor(context, person, line);
  if (became === "left" || became === "elsewhere") {
    await tellFinance(db, now, [notTaken(person, line, became)]);
    return 0;
  }
  const about = `${aboutLine(person, line)}: payroll has not confirmed it`;
  const refusal = became instanceof HrRefused ? became : null;
  if (refusal === null) await closeTasks(db, now, about, "finance");
  if (refusal?.reason === "unconfirmed") await tellFinance(db, now, [{ about, what: "Send the month again." }]);
  await checkSlip(context, person, line, refusal !== null);
  if (refusal !== null) throw refusal;
  return became === "sent" || became === "withdrawn" ? 1 : 0;
}
