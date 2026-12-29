// How Frappe HR's documents read in the console's terms (./frappe.ts): the fields asked for, the kinds of leave by
// Frappe's names, an employee, a leave application, and the reason in a refusal.

import type { HrEmployee, HrLeave, HrLeaveType } from "./types.ts";

export type Doc = Record<string, unknown>;

/** Frappe's name for each kind of leave the console names (scripts/lib/frappe-setup-plan.ts makes them). */
export const TYPE_NAMES: Readonly<Record<HrLeaveType, string>> = {
  casual: "Casual Leave",
  sick: "Sick Leave",
  privilege: "Privilege Leave",
  unpaid: "Leave Without Pay",
};

const typeOf = (name: unknown): HrLeaveType | null =>
  (Object.keys(TYPE_NAMES) as HrLeaveType[]).find((type) => TYPE_NAMES[type] === name) ?? null;

export const LEAVE_METHODS = "hrms.hr.doctype.leave_application.leave_application";

export const EMPLOYEE_FIELDS = [
  "name",
  "employee_name",
  "cell_number",
  "branch",
  "mm_console_role",
  "mm_technician_id",
  "company_email",
  "status",
  "relieving_date",
  "mm_test_employee",
  "modified",
];

export const LEAVE_FIELDS = [
  "name",
  "employee",
  "leave_type",
  "from_date",
  "to_date",
  "half_day",
  "half_day_date",
  "docstatus",
  "status",
  "owner",
  "modified_by",
  "mm_console_leave",
  "modified",
];

export const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

export function employeeOf(doc: Doc): HrEmployee {
  const role = text(doc.mm_console_role)?.toLowerCase() ?? null;
  const id = text(doc.name) ?? "";
  return {
    id,
    name: text(doc.employee_name) ?? id,
    mobile: text(doc.cell_number),
    branch: text(doc.branch),
    role: role === "technician" || role === "care" || role === "office" ? role : null,
    technicianId: text(doc.mm_technician_id),
    email: text(doc.company_email),
    active: doc.status === "Active",
    relievingDate: text(doc.relieving_date),
    test: Number(doc.mm_test_employee) === 1,
    modified: text(doc.modified) ?? "",
  };
}

export function leaveOf(doc: Doc, integrationUser: string): HrLeave {
  const from = text(doc.from_date) ?? "";
  return {
    id: text(doc.name) ?? "",
    employeeId: text(doc.employee) ?? "",
    type: typeOf(doc.leave_type),
    from,
    to: text(doc.to_date) ?? from,
    halfDayOn: Number(doc.half_day) === 1 ? (text(doc.half_day_date) ?? from) : null,
    // Frappe submits a rejected application too: only an approved one, still standing, is leave.
    cancelled: Number(doc.docstatus) === 2 || doc.status !== "Approved",
    byIntegration: doc.owner === integrationUser,
    cancelledByUs: Number(doc.docstatus) === 2 && doc.modified_by === integrationUser,
    marker: text(doc.mm_console_leave),
    modified: text(doc.modified) ?? "",
  };
}

/** Frappe's reason for a refusal: its exception's last line, or its messages, without the exception's class or markup. */
export function reasonOf(body: unknown): string {
  const answer = (typeof body === "object" && body !== null ? body : {}) as Doc;
  const exception = text(answer.exception);
  if (exception !== null) return (exception.split("\n").at(-1) ?? exception).replace(/^[\w.]+(Error|Exception): /, "");
  const messages = text(answer._server_messages);
  if (messages === null) return "Frappe gave no reason";
  try {
    return (JSON.parse(messages) as string[])
      .map((m) => text((JSON.parse(m) as { message?: unknown }).message) ?? m)
      .join("; ")
      .replace(/<[^>]+>/g, "");
  } catch {
    return messages;
  }
}
