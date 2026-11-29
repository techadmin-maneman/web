// Frappe HR's REST API (docs/hr/frappe-hr-design.md): employees, leave applications and holiday lists, signed with the
// integration user's API key. Every call goes through vendorFetch, which never logs the URL or the key. On staging
// (testOnly) every read applied and every write made is for a Test employee: a real one is refused before anything is
// written.

import type { FrappeSettings } from "../../config/hr-settings.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import {
  HrRefused,
  type HrAllowance,
  type HrEmployee,
  type HrLeave,
  type HrLeaveType,
  type HrProvider,
} from "./types.ts";

type Doc = Record<string, unknown>;

/** Frappe's name for each kind of leave the console names (scripts/lib/frappe-setup-plan.ts makes them). */
const TYPE_NAMES: Readonly<Record<HrLeaveType, string>> = {
  casual: "Casual Leave",
  sick: "Sick Leave",
  privilege: "Privilege Leave",
  unpaid: "Leave Without Pay",
};

const typeOf = (name: unknown): HrLeaveType | null =>
  (Object.keys(TYPE_NAMES) as HrLeaveType[]).find((type) => TYPE_NAMES[type] === name) ?? null;

const LEAVE_METHODS = "hrms.hr.doctype.leave_application.leave_application";

const EMPLOYEE_FIELDS = [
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

const LEAVE_FIELDS = [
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
  "mm_console_leave",
  "modified",
];

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

function employeeOf(doc: Doc): HrEmployee {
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

function leaveOf(doc: Doc, integrationUser: string): HrLeave {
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
    marker: text(doc.mm_console_leave),
    modified: text(doc.modified) ?? "",
  };
}

/** Frappe's reason for a refusal: its exception's last line, or its messages, without the exception's class or markup. */
function reasonOf(body: unknown): string {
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

const resource = (doctype: string, name?: string) =>
  `/api/resource/${encodeURIComponent(doctype)}${name === undefined ? "" : `/${encodeURIComponent(name)}`}`;

const query = (params: Record<string, unknown>) =>
  "?" +
  new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]),
  ).toString();

const dataOf = (answer: unknown): unknown => (answer as { data?: unknown } | null)?.data ?? null;
const messageOf = (answer: unknown): unknown => (answer as { message?: unknown } | null)?.message ?? null;

/** The calls every part below makes: one request, a list, a server method, and the employee behind staging's guard. */
interface Site {
  call(step: string, method: string, path: string, body?: unknown): Promise<unknown>;
  list(step: string, doctype: string, params: Record<string, unknown>): Promise<Doc[]>;
  method(step: string, path: string, args: Doc): Promise<unknown>;
  /** The integration user's own name, as Frappe records it as each document's owner. */
  me(): Promise<string>;
  /** Null for no such employee; refused on staging for anyone but a Test employee. */
  employeeDoc(id: string): Promise<Doc | null>;
  /** As employeeDoc, and refused for no such employee. */
  existing(id: string): Promise<Doc>;
  readonly testOnly: boolean;
}

function frappeSite(settings: FrappeSettings, deps: VendorFetchDependencies & { readonly timeoutMs?: number }): Site {
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const headers = { Authorization: `token ${settings.apiKey}:${settings.apiSecret}`, Accept: "application/json" };
  let integrationUser: Promise<string> | null = null;

  /** One call; null for a GET of something Frappe does not have. Any other failure is an HrRefused. */
  async function call(step: string, method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await vendorFetch(deps, { vendor: "frappe-hr", step, timeoutMs }, settings.url + path, {
      method,
      headers: body === undefined ? headers : { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response instanceof VendorUnreachable) throw new HrRefused("unavailable", response.message);
    const answer: unknown = await response.json().catch(() => null);
    if (response.ok) return answer;
    if (response.status === 404 && method === "GET") return null;
    // Our key, our pace, or Frappe itself: nothing about the record, so it is asked again later.
    if ([401, 403, 429].includes(response.status) || response.status >= 500) {
      throw new HrRefused(
        "unavailable",
        `Frappe answered ${String(response.status)}: ${reasonOf(answer)}`,
        response.status,
      );
    }
    throw new HrRefused("validation", reasonOf(answer), response.status);
  }

  const site: Site = {
    call,
    testOnly: settings.testOnly,
    async list(step, doctype, params) {
      const rows = dataOf(await call(step, "GET", resource(doctype) + query({ limit_page_length: 500, ...params })));
      return Array.isArray(rows) ? (rows as Doc[]) : [];
    },
    async method(step, path, args) {
      return messageOf(await call(step, "POST", `/api/method/${path}`, args));
    },
    me() {
      integrationUser ??= call("logged_user", "GET", "/api/method/frappe.auth.get_logged_user").then(
        (answer) => text(messageOf(answer)) ?? "",
      );
      return integrationUser;
    },
    async employeeDoc(id) {
      const doc = dataOf(await call("employee", "GET", resource("Employee", id))) as Doc | null;
      if (doc === null) return null;
      const test = Number(doc.mm_test_employee) === 1;
      if (settings.testOnly && !test) {
        throw new HrRefused("not_test", `${id} is not a Test employee, and staging touches only those`);
      }
      // Production's guard, the mirror of staging's: a Test employee is staging's, never a real technician.
      if (!settings.testOnly && test) {
        throw new HrRefused("not_test", `${id} is a Test employee, which production passes over`);
      }
      return doc;
    },
    async existing(id) {
      const doc = await site.employeeDoc(id);
      if (doc === null) throw new HrRefused("validation", `Frappe has no employee ${id}`);
      return doc;
    },
  };
  return site;
}

/** The employees each console keeps: staging its Test employees alone, production everyone else. */
const testFilter = (site: Site): unknown[] => [["mm_test_employee", site.testOnly ? "=" : "!=", 1]];

function employees(
  site: Site,
): Pick<HrProvider, "employee" | "employeeByEmail" | "employeesChangedSince" | "linkTechnician"> {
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
      // An earlier try's: submitted already, or left a draft by a submit that did not answer.
      const [earlier] = await site.list("leave_marked", "Leave Application", {
        fields: ["name", "docstatus"],
        filters: [
          ["mm_console_leave", "=", leave.marker],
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
  return { ...employees(site), ...leaveReads(site), ...balances(site), ...leaveWrites(site), ...holidays(site) };
}
