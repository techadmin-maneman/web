// What the HR provider speaks in (./index.ts): the kinds of leave, an employee and a leave application as the console
// reads them, the provider's calls, and why Frappe's side did not happen.

import { ProviderError } from "../provider-error.ts";

/** The kinds of leave the console names; Frappe's other kinds (maternity and the like) read as null. */
export const HR_LEAVE_TYPES = ["casual", "sick", "privilege", "unpaid"] as const;
export type HrLeaveType = (typeof HR_LEAVE_TYPES)[number];

/** A kind of leave as D1 holds it, or null for none or for one the console no longer names. */
export const leaveTypeOf = (value: string | null): HrLeaveType | null =>
  HR_LEAVE_TYPES.find((type) => type === value) ?? null;

export interface HrEmployee {
  /** Frappe's name for them, e.g. HR-EMP-00002. */
  readonly id: string;
  readonly name: string;
  /** As HR typed it; the console reads it as an Indian mobile number. */
  readonly mobile: string | null;
  /** Their branch, which is a city of ours. */
  readonly branch: string | null;
  readonly role: "technician" | "care" | "office" | null;
  /** The console technician they are linked to; null until linked. */
  readonly technicianId: string | null;
  /** Their company e-mail, which a Care member signs in to the console with. */
  readonly email: string | null;
  readonly active: boolean;
  /** India's date they leave, or left; null for none. */
  readonly relievingDate: string | null;
  readonly test: boolean;
  /** Frappe's own stamp of the last change, in the site's clock. */
  readonly modified: string;
}

export interface HrLeave {
  readonly id: string;
  readonly employeeId: string;
  /** Null for a kind the console does not name; it still keeps them away. */
  readonly type: HrLeaveType | null;
  readonly from: string;
  readonly to: string;
  /** The day taken as half a day; null for whole days. */
  readonly halfDayOn: string | null;
  /** Cancelled, or rejected: either way it is not leave. */
  readonly cancelled: boolean;
  /** Written by the console's own integration user. */
  readonly byIntegration: boolean;
  /** Cancelled by that user, so by the console, and not by a person in Frappe. */
  readonly cancelledByUs: boolean;
  /** The console leave and day it was sent for ("technician:<id>:<from>"); null for one entered in Frappe. */
  readonly marker: string | null;
  readonly modified: string;
}

export interface NewHrLeave {
  readonly employeeId: string;
  readonly type: HrLeaveType;
  readonly from: string;
  readonly to: string;
  readonly halfDayOn: string | null;
}

/** A technician's arrival or leaving on a day, as Frappe's attendance reads it from their visits; never where. */
export interface HrCheckin {
  readonly employeeId: string;
  readonly logType: "IN" | "OUT";
  /** The instant, as an ISO string. */
  readonly at: string;
  /** The console's name for it ("technician:<id>:<date>:IN"), so a rerun finds it. */
  readonly marker: string;
}

/** The pay the console sends to a month's payroll, by Frappe's salary components (scripts/lib/frappe-setup-plan.ts). */
type HrPayComponent = "Visit pay" | "Visit pay arrear" | "Holiday pay" | "Expense reimbursement";

/** A line of pay for a month's payroll, sent as an Additional Salary. */
export interface HrPayLine {
  readonly employeeId: string;
  readonly component: HrPayComponent;
  /** Rupees, to the paisa. */
  readonly amount: number;
  /** A day of the payroll's month. */
  readonly payrollDate: string;
  /** The console's name for the line ("visit-pay:<technician>:<month>"), so sending again replaces it. */
  readonly marker: string;
}

/** A month's payroll as Frappe ran it: a Payroll Entry and its payslips, figures in paise by salary component. */
export interface HrPayroll {
  readonly id: string;
  /** The month it pays, YYYY-MM. */
  readonly month: string;
  readonly postingDate: string;
  /** Whether every one of its payslips is submitted: only then does it reach Books. */
  readonly allSubmitted: boolean;
  readonly slips: readonly {
    readonly employeeId: string;
    readonly grossPaise: number;
    readonly netPaise: number;
    readonly earnings: Readonly<Record<string, number>>;
    readonly deductions: Readonly<Record<string, number>>;
    readonly employerContributions: Readonly<Record<string, number>>;
  }[];
}

/** A payslip as its technician sees it in their app: the month it pays, and the net pay. */
export interface HrPayslip {
  /** Frappe's name for it, e.g. "Sal Slip/HR-EMP-00002/00003". */
  readonly id: string;
  /** YYYY-MM. */
  readonly month: string;
  readonly netPaise: number;
}

/** A bank payment of a Payroll Entry's net pay, as Frappe's Bank Entry made from it records it. */
export interface HrPayrollPayment {
  readonly id: string;
  readonly payrollEntry: string;
  /** India's date it was paid. */
  readonly date: string;
  readonly paise: number;
}

/** What is left of a kind of leave from a day, and the last day of the allocation it is left in. */
export interface HrAllowance {
  readonly days: number;
  readonly until: string;
}

/** An employee's payslip for a month: what it pays by salary component, in paise, as the lines were when it was made. */
export interface HrMonthSlip {
  readonly approved: boolean;
  readonly earnings: Readonly<Record<string, number>>;
}

export interface HrProvider {
  /** Null for no employee of that name. */
  employee(id: string): Promise<HrEmployee | null>;
  /** The employee with this company e-mail, as a Care member signs in with it; null for none. */
  employeeByEmail(email: string): Promise<HrEmployee | null>;
  /** The employee whose Zoho Expense user (on their record) is this user's ID or e-mail; null for none. */
  employeeByExpenseUser(user: { readonly id: string; readonly email: string | null }): Promise<HrEmployee | null>;
  /** Every employee Frappe changed after `since`, oldest change first. */
  employeesChangedSince(since: string): Promise<HrEmployee[]>;
  linkTechnician(employeeId: string, technicianId: string): Promise<void>;
  /** Null for no application of that name. */
  leave(id: string): Promise<HrLeave | null>;
  /** The employee's approved applications over any of the days from `from` to `to`. */
  leaveOn(employeeId: string, from: string, to: string): Promise<HrLeave[]>;
  /** Every decided or cancelled application Frappe changed after `since`, oldest change first. */
  leaveChangedSince(since: string): Promise<HrLeave[]>;
  /** The days left of each kind with a balance, as of `on`. */
  balances(employeeId: string, on: string): Promise<Record<Exclude<HrLeaveType, "unpaid">, number>>;
  /** The days Frappe counts for the leave: weekly offs and holidays within it are not counted. */
  leaveDays(leave: NewHrLeave): Promise<number>;
  /**
   * The days of this kind the employee may take from `from` to `to`, within the allocation `from` falls in; null where
   * no allocation of the kind covers `from`. Unpaid leave has no limit and needs none.
   */
  available(employeeId: string, type: HrLeaveType, from: string, to: string): Promise<HrAllowance | null>;
  /**
   * Makes the leave an approved application and submits it; its name. The marker finds what an earlier try made, so
   * a retry submits that one rather than a second.
   */
  submitLeave(leave: NewHrLeave & { readonly marker: string }): Promise<string>;
  /** Cancels the application; one cancelled already is left as it is. The application as it stood; null for none. */
  cancelLeave(applicationId: string): Promise<HrLeave | null>;
  /** Records the check-in or check-out; one recorded already under its marker is left as it is. */
  logCheckin(checkin: HrCheckin): Promise<"logged" | "already">;
  /** The employee's base salary in force on the day, in rupees; null where none is assigned. */
  baseSalary(employeeId: string, on: string): Promise<number | null>;
  /** Whether the employee's salary slip for the month is a draft: HR has made it, and it is not yet approved. */
  slipDrafted(employeeId: string, month: string): Promise<boolean>;
  /** Whether a line under the marker stands on another employee than this one, as after a technician is linked anew. */
  lineElsewhere(employeeId: string, marker: string): Promise<boolean>;
  /** Whether the employee's salary slip for the month is submitted: what it pays can no longer change. */
  slipSubmitted(employeeId: string, month: string): Promise<boolean>;
  /** The employee's payslip for the month, a draft or approved; null for none. Refused where it can't be told. */
  slip(employeeId: string, month: string): Promise<HrMonthSlip | null>;
  /** The amount of the employee's own submitted line under the marker, in rupees; null for none. */
  payLine(employeeId: string, marker: string): Promise<number | null>;
  /**
   * Sends the line in place of the employee's own under its marker; "same" where that one stands at the amount already;
   * "elsewhere", and nothing sent, where a line under the marker stands on another employee. Where a write gets no
   * answer Frappe is asked what stands, and "unconfirmed" is refused where it does not say. `mayWrite`, asked before
   * each write, stops a run held up too long.
   */
  sendPayLine(line: HrPayLine, mayWrite?: () => boolean): Promise<"sent" | "same" | "elsewhere">;
  /** Takes back the employee's own line under the marker, submitted or a draft; "none" where they have none. */
  withdrawPayLine(employeeId: string, marker: string, mayWrite?: () => boolean): Promise<"withdrawn" | "none">;
  /** The employee's submitted payslips, the latest first, two years of them at most. */
  payslipsOf(employeeId: string): Promise<HrPayslip[]>;
  /** The payslip's PDF, where it is the employee's and submitted; null otherwise. */
  payslipPdf(employeeId: string, slipId: string): Promise<Uint8Array | null>;
  /** A submitted Payroll Entry and its payslips; null for none of that name, or one not submitted. */
  payroll(entryId: string): Promise<HrPayroll | null>;
  /** The Payroll Entry a payslip is in; null for none. */
  slipPayroll(slipName: string): Promise<string | null>;
  /** A submitted Bank Entry paying a Payroll Entry; null where the journal entry is not one. */
  payrollPayment(journalEntryId: string): Promise<HrPayrollPayment | null>;
  /** Payroll Entries whose payslips are submitted, and Bank Entries paying payroll, posted on or after the day. */
  recentPayroll(since: string): Promise<{ readonly entries: readonly string[]; readonly payments: readonly string[] }>;
  /** Gives the employee a holiday list from a date, in place of any other from that date. */
  assignHolidayList(employeeId: string, list: string, from: string): Promise<void>;
}

/**
 * Why Frappe's side did not happen: staging's guard, Frappe refusing the record, or Frappe not answering; or that it
 * can't be told whether a pay line went, its answer and the asking after it both lost.
 */
export class HrRefused extends ProviderError {
  override readonly name = "HrRefused";
  readonly reason: "not_test" | "validation" | "unavailable" | "unconfirmed";

  constructor(reason: HrRefused["reason"], message: string, status = 0) {
    super(status, reason, message, { refusal: reason !== "unavailable" && reason !== "unconfirmed" });
    this.reason = reason;
  }
}
