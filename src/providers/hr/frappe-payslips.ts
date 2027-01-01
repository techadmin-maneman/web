// A month's payroll as Frappe HR ran it (docs/hr/frappe-hr-design.md, "Payroll to Books"): a Payroll Entry's payslips
// once they are all submitted, each with its earnings, deductions and the employer's contributions by salary
// component; the Payroll Entry a payslip is in; and a bank payment made from a Payroll Entry. Every payslip's employee
// is read behind each console's guard.

import { text, type Doc } from "./frappe-docs.ts";
import { dataOf, resource, type Site } from "./frappe-site.ts";
import { HrRefused, type HrPayroll, type HrPayrollPayment, type HrPayslip, type HrProvider } from "./types.ts";

const paise = (rupees: unknown): number => Math.round(Number(rupees ?? 0) * 100);

/** Shown on a slip, never counted in its gross or what it withholds: a statistical row, or one kept out of the totals. */
const uncounted = (row: Doc): boolean =>
  Number(row.do_not_include_in_total) === 1 || Number(row.statistical_component) === 1;

/** A payslip's table of Salary Detail rows, in paise by component; earnings and deductions, those counted alone. */
function byComponent(rows: unknown, all = false): Record<string, number> {
  const figures: Record<string, number> = {};
  for (const row of Array.isArray(rows) ? (rows as Doc[]) : []) {
    const component = text(row.salary_component);
    if (component !== null && (all || !uncounted(row)))
      figures[component] = (figures[component] ?? 0) + paise(row.amount);
  }
  return figures;
}

export function payslips(site: Site): Pick<HrProvider, "payroll" | "slipPayroll" | "payrollPayment"> {
  const read = async (doctype: string, name: string) =>
    dataOf(await site.call("payroll", "GET", resource(doctype, name))) as Doc | null;
  return {
    async payroll(entryId) {
      const entry = await read("Payroll Entry", entryId);
      if (entry === null || Number(entry.docstatus) !== 1) return null;
      const names = await site.list("payroll_slips", "Salary Slip", {
        fields: ["name"],
        filters: [
          ["payroll_entry", "=", entryId],
          ["docstatus", "<", 2],
        ],
      });
      const slips: HrPayroll["slips"][number][] = [];
      let allSubmitted = names.length > 0;
      for (const { name } of names) {
        const slip = await read("Salary Slip", String(name));
        if (slip === null) continue;
        await site.existing(text(slip.employee) ?? "");
        if (Number(slip.docstatus) !== 1) allSubmitted = false;
        slips.push({
          employeeId: text(slip.employee) ?? "",
          grossPaise: paise(slip.gross_pay),
          netPaise: paise(slip.net_pay),
          earnings: byComponent(slip.earnings),
          deductions: byComponent(slip.deductions),
          // The employer's own table: none of it is in the slip's totals, and all of it is owed.
          employerContributions: byComponent(slip.employer_contributions, true),
        });
      }
      const month = (text(entry.start_date) ?? "").slice(0, 7);
      return {
        id: entryId,
        month,
        postingDate: text(entry.posting_date) ?? "",
        allSubmitted,
        slips,
      } satisfies HrPayroll;
    },
    async slipPayroll(slipName) {
      const slip = await read("Salary Slip", slipName);
      if (slip === null) return null;
      await site.existing(text(slip.employee) ?? "");
      return text(slip.payroll_entry);
    },
    async payrollPayment(journalEntryId): Promise<HrPayrollPayment | null> {
      const entry = await read("Journal Entry", journalEntryId);
      if (entry === null || Number(entry.docstatus) !== 1 || entry.voucher_type !== "Bank Entry") return null;
      const rows = Array.isArray(entry.accounts) ? (entry.accounts as Doc[]) : [];
      const paid = rows.find((row) => row.reference_type === "Payroll Entry" && text(row.reference_name) !== null);
      if (paid === undefined) return null;
      return {
        id: journalEntryId,
        payrollEntry: text(paid.reference_name) ?? "",
        date: text(entry.cheque_date) ?? text(entry.posting_date) ?? "",
        paise: rows
          .filter((row) => row.reference_type === "Payroll Entry")
          .reduce((sum, row) => sum + paise(row.debit), 0),
      };
    },
  };
}

/** The last weeks' payroll and its payments, for the hourly pass to catch what a webhook missed. */
export function recentPayroll(site: Site): Pick<HrProvider, "recentPayroll"> {
  return {
    async recentPayroll(since) {
      const entries = await site.list("recent_payroll", "Payroll Entry", {
        fields: ["name"],
        filters: [
          ["docstatus", "=", 1],
          ["salary_slips_submitted", "=", 1],
          ["posting_date", ">=", since],
        ],
      });
      const payments = await site.list("recent_payments", "Journal Entry", {
        fields: ["name"],
        filters: [
          ["docstatus", "=", 1],
          ["voucher_type", "=", "Bank Entry"],
          ["posting_date", ">=", since],
          ["Journal Entry Account", "reference_type", "=", "Payroll Entry"],
        ],
      });
      return { entries: entries.map((row) => String(row.name)), payments: payments.map((row) => String(row.name)) };
    },
  };
}

/** An employee's payslip for a month, which says what payroll pays them whatever has become of their lines since. */
export function monthSlip(site: Site): Pick<HrProvider, "slip"> {
  return {
    async slip(employeeId, month) {
      await site.existing(employeeId);
      const slips = await site.list("month_slip", "Salary Slip", {
        fields: ["name"],
        filters: [
          ["employee", "=", employeeId],
          ["docstatus", "<", 2],
          ["start_date", "=", `${month}-01`],
        ],
      });
      const [only] = slips;
      if (only === undefined) return null;
      if (slips.length > 1) throw new HrRefused("unavailable", `${employeeId} has two payslips for ${month}`);
      const slip = dataOf(
        await site.call("month_slip", "GET", resource("Salary Slip", String(only.name))),
      ) as Doc | null;
      const earnings = byComponent(slip?.earnings);
      if (slip === null || Object.values(earnings).some((sum) => !Number.isFinite(sum))) {
        throw new HrRefused("unavailable", `${employeeId}'s payslip for ${month} can't be read`);
      }
      return { approved: Number(slip.docstatus) === 1, earnings };
    },
  };
}

/** A technician's own payslips, read when they open Pay, and a payslip's PDF, streamed and never kept. */
export function ownPayslips(site: Site): Pick<HrProvider, "payslipsOf" | "payslipPdf"> {
  return {
    async payslipsOf(employeeId) {
      await site.existing(employeeId);
      const rows = await site.list("own_payslips", "Salary Slip", {
        fields: ["name", "start_date", "net_pay"],
        filters: [
          ["employee", "=", employeeId],
          ["docstatus", "=", 1],
        ],
        order_by: "start_date desc",
        limit_page_length: 24,
      });
      return rows.map((row): HrPayslip => ({
        id: text(row.name) ?? "",
        month: (text(row.start_date) ?? "").slice(0, 7),
        netPaise: paise(row.net_pay),
      }));
    },
    async payslipPdf(employeeId, slipId) {
      await site.existing(employeeId);
      const slip = dataOf(await site.call("own_payslip", "GET", resource("Salary Slip", slipId))) as Doc | null;
      if (slip === null || text(slip.employee) !== employeeId || Number(slip.docstatus) !== 1) return null;
      const query = new URLSearchParams({ doctype: "Salary Slip", name: slipId }).toString();
      return site.file("payslip_pdf", `/api/method/frappe.utils.print_format.download_pdf?${query}`);
    },
  };
}
