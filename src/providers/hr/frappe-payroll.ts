// Payroll's inputs in Frappe HR (docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"): the base a day's holiday
// pay is worked from, whether a month's slip is submitted, and the lines the console sends as Additional Salaries, each
// carrying the console's name for it (mm_console_ref) so a second send replaces the first rather than adding to it.

import { text, type Doc } from "./frappe-docs.ts";
import { dataOf, resource, type Site } from "./frappe-site.ts";
import { HrRefused, type HrPayLine, type HrProvider } from "./types.ts";

const paise = (rupees: unknown): number => Math.round(Number(rupees) * 100);

type PayrollInputs =
  | "baseSalary"
  | "slipSubmitted"
  | "slipDrafted"
  | "lineElsewhere"
  | "payLine"
  | "sendPayLine"
  | "withdrawPayLine";

/** Whether the employee has a salary slip for the month in that state: 0 a draft, 1 submitted. */
async function slipIn(site: Site, employeeId: string, month: string, docstatus: 0 | 1): Promise<boolean> {
  await site.existing(employeeId);
  const [slip] = await site.list("salary_slip", "Salary Slip", {
    fields: ["name"],
    filters: [
      ["employee", "=", employeeId],
      ["docstatus", "=", docstatus],
      ["start_date", "=", `${month}-01`],
    ],
    limit_page_length: 1,
  });
  return slip !== undefined;
}

/**
 * The employee's line under the marker, submitted or a draft an earlier send left; null for none. Only ever the
 * employee's own, whom the guard has checked: another's line under the same marker is never read to be changed.
 */
async function markedOn(site: Site, employeeId: string, marker: string): Promise<Doc | null> {
  const [line] = await site.list("pay_line", "Additional Salary", {
    fields: ["name", "amount", "docstatus"],
    filters: [
      ["mm_console_ref", "=", marker],
      ["employee", "=", employeeId],
      ["docstatus", "<", 2],
    ],
    limit_page_length: 1,
  });
  return line ?? null;
}

/** Whether a line under the marker stands on another employee, as after a technician is linked to a new one. */
async function standsElsewhere(site: Site, employeeId: string, marker: string): Promise<boolean> {
  const [other] = await site.list("pay_line_elsewhere", "Additional Salary", {
    fields: ["name"],
    filters: [
      ["mm_console_ref", "=", marker],
      ["employee", "!=", employeeId],
      ["docstatus", "<", 2],
    ],
    limit_page_length: 1,
  });
  return other !== undefined;
}

/** A line taken back: cancelled where submitted, deleted where a draft. */
function withdrawal(site: Site): Pick<HrProvider, "withdrawPayLine" | "lineElsewhere"> {
  return {
    async lineElsewhere(employeeId, marker) {
      await site.existing(employeeId);
      return standsElsewhere(site, employeeId, marker);
    },
    async withdrawPayLine(employeeId, marker) {
      await site.existing(employeeId);
      const earlier = await markedOn(site, employeeId, marker);
      const name = text(earlier?.name);
      if (earlier === null || name === null) return "none";
      if (Number(earlier.docstatus) === 1) {
        await site.method("cancel_pay_line", "frappe.client.cancel", { doctype: "Additional Salary", name });
      } else {
        await site.call("withdraw_pay_line", "DELETE", resource("Additional Salary", name));
      }
      return "withdrawn";
    },
  };
}

export function payroll(site: Site): Pick<HrProvider, PayrollInputs> {
  return {
    ...withdrawal(site),
    async baseSalary(employeeId, on) {
      await site.existing(employeeId);
      const [assignment] = await site.list("salary_base", "Salary Structure Assignment", {
        fields: ["base"],
        filters: [
          ["employee", "=", employeeId],
          ["docstatus", "=", 1],
          ["from_date", "<=", on],
        ],
        order_by: "from_date desc",
        limit_page_length: 1,
      });
      const base = Number(assignment?.base);
      return assignment === undefined || !Number.isFinite(base) || base <= 0 ? null : base;
    },
    slipSubmitted: (employeeId, month) => slipIn(site, employeeId, month, 1),
    slipDrafted: (employeeId, month) => slipIn(site, employeeId, month, 0),
    async payLine(employeeId, marker) {
      await site.existing(employeeId);
      const line = await markedOn(site, employeeId, marker);
      return line === null || Number(line.docstatus) !== 1 ? null : paise(line.amount) / 100;
    },
    async sendPayLine(line: HrPayLine) {
      const employee = await site.existing(line.employeeId);
      const earlier = await markedOn(site, line.employeeId, line.marker);
      if (earlier === null && (await standsElsewhere(site, line.employeeId, line.marker))) return "elsewhere";
      if (earlier !== null && Number(earlier.docstatus) === 1) {
        if (paise(earlier.amount) === paise(line.amount)) return "same";
        await site.method("cancel_pay_line", "frappe.client.cancel", {
          doctype: "Additional Salary",
          name: earlier.name,
        });
      }
      const doc = {
        employee: line.employeeId,
        company: employee.company,
        salary_component: line.component,
        amount: line.amount,
        payroll_date: line.payrollDate,
        // Added to what the structure pays, never in place of it: none of these components is in the structure.
        overwrite_salary_structure_amount: 0,
        mm_console_ref: line.marker,
      };
      const draft = earlier !== null && Number(earlier.docstatus) === 0 ? text(earlier.name) : null;
      const made =
        draft ??
        text((dataOf(await site.call("pay_line", "POST", resource("Additional Salary"), doc)) as Doc | null)?.name);
      if (made === null) throw new HrRefused("validation", "Frappe made the pay line but gave no name for it");
      await site.call("pay_line", "PUT", resource("Additional Salary", made), { ...doc, docstatus: 1 });
      return "sent";
    },
  };
}
