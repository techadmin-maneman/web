// Frappe HR's REST API (docs/hr/frappe-hr-design.md): employees, leave applications and holiday lists, signed with the
// integration user's API key. Every call goes through vendorFetch, which never logs the URL or the key. On staging
// (testOnly) every read applied and every write made is for a Test employee: a real one is refused before anything is
// written.

import type { FrappeSettings } from "../../config/hr-settings.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import {
  EMPLOYEE_FIELDS,
  employeeOf,
  LEAVE_FIELDS,
  LEAVE_METHODS,
  leaveOf,
  text,
  TYPE_NAMES,
  type Doc,
} from "./frappe-docs.ts";
import { payroll } from "./frappe-payroll.ts";
import { monthSlip, ownPayslips, payslips, recentPayroll } from "./frappe-payslips.ts";
import { dataOf, frappeSite, resource, testFilter, type Site } from "./frappe-site.ts";
import { HrRefused, type HrAllowance, type HrCheckin, type HrLeaveType, type HrProvider } from "./types.ts";

function employees(
  site: Site,
): Pick<
  HrProvider,
  "employee" | "employeeByEmail" | "employeeByExpenseUser" | "employeesChangedSince" | "linkTechnician"
> {
  return {
    async employee(id) {
      const doc = await site.employeeDoc(id);
      return doc === null ? null : employeeOf(doc);
    },
    async employeeByEmail(email) {
      const [row] = await site.list("employee_by_email", "Employee", {
        fields: EMPLOYEE_FIELDS,
        filters: [["company_email", "=", email], ...testFilter(site)],
      });
      return row === undefined ? null : employeeOf(row);
    },
    async employeeByExpenseUser(user) {
      const [row] = await site.list("employee_by_expense_user", "Employee", {
        fields: EMPLOYEE_FIELDS,
        filters: [
          ["mm_zoho_expense_user", "in", [user.id, ...(user.email === null ? [] : [user.email])]],
          ...testFilter(site),
        ],
      });
      return row === undefined ? null : employeeOf(row);
    },
    async employeesChangedSince(since) {
      const rows = await site.list("employees_changed", "Employee", {
        fields: EMPLOYEE_FIELDS,
        filters: [["modified", ">", since], ...testFilter(site)],
        order_by: "modified asc",
      });
      return rows.map(employeeOf);
    },
    async linkTechnician(employeeId, technicianId) {
      await site.existing(employeeId);
      await site.call("link_technician", "PUT", resource("Employee", employeeId), { mm_technician_id: technicianId });
    },
  };
}

function leaveReads(site: Site): Pick<HrProvider, "leave" | "leaveOn" | "leaveChangedSince"> {
  return {
    async leave(id) {
      const doc = dataOf(await site.call("leave", "GET", resource("Leave Application", id))) as Doc | null;
      if (doc === null) return null;
      await site.existing(text(doc.employee) ?? "");
      return leaveOf(doc, await site.me());
    },
    async leaveOn(employeeId, from, to) {
      await site.existing(employeeId);
      const rows = await site.list("leave_on", "Leave Application", {
        fields: LEAVE_FIELDS,
        filters: [
          ["employee", "=", employeeId],
          ["docstatus", "=", 1],
          ["status", "=", "Approved"],
          ["from_date", "<=", to],
          ["to_date", ">=", from],
        ],
      });
      const user = await site.me();
      return rows.map((row) => leaveOf(row, user));
    },
    async leaveChangedSince(since) {
      // Frappe is asked only for the leave of the employees this console keeps, so no other's leave is read.
      const tests = await site.list("test_employees", "Employee", {
        fields: ["name"],
        filters: [["mm_test_employee", "=", 1]],
      });
      const testNames = tests.map((employee) => String(employee.name));
      if (site.testOnly && testNames.length === 0) return [];
      const whose = testNames.length === 0 ? [] : [["employee", site.testOnly ? "in" : "not in", testNames]];
      const rows = await site.list("leave_changed", "Leave Application", {
        fields: LEAVE_FIELDS,
        filters: [["modified", ">", since], ["docstatus", "in", [1, 2]], ...whose],
        order_by: "modified asc",
      });
      const user = await site.me();
      return rows.map((row) => leaveOf(row, user));
    },
  };
}

function balances(site: Site): Pick<HrProvider, "balances" | "leaveDays" | "available"> {
  return {
    async balances(employeeId, on) {
      await site.existing(employeeId);
      const details = (await site.method("leave_details", `${LEAVE_METHODS}.get_leave_details`, {
        employee: employeeId,
        date: on,
      })) as { leave_allocation?: Record<string, { remaining_leaves?: number }> } | null;
      const left = (type: HrLeaveType) => details?.leave_allocation?.[TYPE_NAMES[type]]?.remaining_leaves ?? 0;
      return { casual: left("casual"), sick: left("sick"), privilege: left("privilege") };
    },
    async leaveDays(leave) {
      await site.existing(leave.employeeId);
      return Number(
        await site.method("leave_days", `${LEAVE_METHODS}.get_number_of_leave_days`, {
          employee: leave.employeeId,
          leave_type: TYPE_NAMES[leave.type],
          from_date: leave.from,
          to_date: leave.to,
          half_day: leave.halfDayOn === null ? 0 : 1,
          half_day_date: leave.halfDayOn,
        }),
      );
    },
    async available(employeeId, type, from, to): Promise<HrAllowance | null> {
      if (type === "unpaid") return { days: Number.POSITIVE_INFINITY, until: to };
      await site.existing(employeeId);
      // Frappe answers 0 where nothing is allocated, which is not a balance spent: no allocation is told apart.
      const [allocation] = await site.list("leave_allocation", "Leave Allocation", {
        fields: ["to_date"],
        filters: [
          ["employee", "=", employeeId],
          ["leave_type", "=", TYPE_NAMES[type]],
          ["docstatus", "=", 1],
          ["from_date", "<=", from],
          ["to_date", ">=", from],
        ],
        order_by: "to_date desc",
        limit_page_length: 1,
      });
      const until = text(allocation?.to_date);
      if (until === null) return null;
      const balance = (await site.method("leave_balance", `${LEAVE_METHODS}.get_leave_balance_on`, {
        employee: employeeId,
        leave_type: TYPE_NAMES[type],
        date: from,
        to_date: until < to ? until : to,
        consider_all_leaves_in_the_allocation_period: 1,
        for_consumption: 1,
      })) as { leave_balance_for_consumption?: number } | number | null;
      const days = typeof balance === "number" ? balance : (balance?.leave_balance_for_consumption ?? 0);
      return { days, until };
    },
  };
}

function leaveWrites(site: Site): Pick<HrProvider, "submitLeave" | "cancelLeave"> {
  return {
    async submitLeave(leave) {
      const employee = await site.existing(leave.employeeId);
      const application = {
        employee: leave.employeeId,
        company: employee.company,
        leave_type: TYPE_NAMES[leave.type],
        from_date: leave.from,
        to_date: leave.to,
        half_day: leave.halfDayOn === null ? 0 : 1,
        half_day_date: leave.halfDayOn,
        status: "Approved",
        leave_approver: await site.me(),
        // The console's own note may be personal; it stays in the console.
        description: "Recorded in the console",
        follow_via_email: 0,
        mm_console_leave: leave.marker,
      };
      // An earlier try's: submitted already, or left a draft by a submit that did not answer. Only ever the
      // employee's own, so a marker someone wrote on another's application is never taken for it.
      const [earlier] = await site.list("leave_marked", "Leave Application", {
        fields: ["name", "docstatus"],
        filters: [
          ["mm_console_leave", "=", leave.marker],
          ["employee", "=", leave.employeeId],
          ["docstatus", "<", 2],
        ],
        limit_page_length: 1,
      });
      const found = text(earlier?.name);
      if (found !== null && Number(earlier?.docstatus) === 1) return found;
      const made =
        found ??
        text(
          (dataOf(await site.call("submit_leave", "POST", resource("Leave Application"), application)) as Doc | null)
            ?.name,
        );
      if (made === null) throw new HrRefused("validation", "Frappe made the application but gave no name for it");
      await site.call("submit_leave", "PUT", resource("Leave Application", made), { ...application, docstatus: 1 });
      return made;
    },
    async cancelLeave(applicationId) {
      const doc = dataOf(await site.call("leave", "GET", resource("Leave Application", applicationId))) as Doc | null;
      if (doc === null) return null;
      await site.existing(text(doc.employee) ?? "");
      const leave = leaveOf(doc, await site.me());
      if (Number(doc.docstatus) === 2) return leave;
      await site.method("cancel_leave", "frappe.client.cancel", { doctype: "Leave Application", name: applicationId });
      return leave;
    },
  };
}

/** The site's clock (Asia/Kolkata) as Frappe takes a datetime: "2026-12-14 09:42:00". */
const siteTime = (iso: string): string =>
  new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 19).replace("T", " ");

function attendance(site: Site): Pick<HrProvider, "logCheckin"> {
  return {
    async logCheckin(checkin: HrCheckin) {
      await site.existing(checkin.employeeId);
      const [earlier] = await site.list("checkin_marked", "Employee Checkin", {
        fields: ["name"],
        filters: [["device_id", "=", checkin.marker]],
        limit_page_length: 1,
      });
      if (earlier !== undefined) return "already";
      await site.call("log_checkin", "POST", resource("Employee Checkin"), {
        employee: checkin.employeeId,
        log_type: checkin.logType,
        time: siteTime(checkin.at),
        // Frappe's own field for where a log came from: the console's name for it.
        device_id: checkin.marker,
      });
      return "logged";
    },
  };
}

function holidays(site: Site): Pick<HrProvider, "assignHolidayList"> {
  return {
    async assignHolidayList(employeeId, holidayList, from) {
      await site.existing(employeeId);
      // The list in force on the day: the latest assignment from that day or before. The same one is left as it is.
      const [inForce] = await site.list("holiday_assignments", "Holiday List Assignment", {
        fields: ["name", "holiday_list", "from_date"],
        filters: [
          ["applicable_for", "=", "Employee"],
          ["assigned_to", "=", employeeId],
          ["from_date", "<=", from],
          ["docstatus", "=", 1],
        ],
        order_by: "from_date desc",
        limit_page_length: 1,
      });
      if (inForce?.holiday_list === holidayList) return;
      // One from the same day is replaced: Frappe holds one an employee a day.
      if (inForce?.from_date === from) {
        await site.method("cancel_assignment", "frappe.client.cancel", {
          doctype: "Holiday List Assignment",
          name: inForce.name,
        });
      }
      const made = dataOf(
        await site.call("assign_holidays", "POST", resource("Holiday List Assignment"), {
          applicable_for: "Employee",
          assigned_to: employeeId,
          holiday_list: holidayList,
          from_date: from,
        }),
      ) as Doc | null;
      const name = text(made?.name);
      if (name === null) throw new HrRefused("validation", "Frappe made the assignment but gave no name for it");
      await site.call("assign_holidays", "PUT", resource("Holiday List Assignment", name), { docstatus: 1 });
    },
  };
}

export function createFrappeHr(
  settings: FrappeSettings,
  deps: VendorFetchDependencies & { readonly timeoutMs?: number },
): HrProvider {
  const site = frappeSite(settings, deps);
  return {
    ...employees(site),
    ...leaveReads(site),
    ...balances(site),
    ...leaveWrites(site),
    ...attendance(site),
    ...payroll(site),
    ...payslips(site),
    ...recentPayroll(site),
    ...monthSlip(site),
    ...ownPayslips(site),
    ...holidays(site),
  };
}
