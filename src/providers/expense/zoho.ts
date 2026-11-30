// Zoho Expense's API (https://www.zoho.com/expense/api/v1/expense-reports/), on Books' Zoho client: one refresh token
// carries both products' scopes, ZohoExpense.expensereport.READ and ZohoExpense.reimbursement.CREATE among them. The
// organisation goes as organization_id on each call; a reimbursement is paid offline, from the account set.

import type { ZohoExpenseSettings } from "../../config/settings.ts";
import type { ZohoRequest } from "../zoho-http.ts";
import type { ExpenseProvider, ExpenseReport } from "./types.ts";

/** Zoho's page of reports; a page short of it is the last. */
const PER_PAGE = 200;

type Report = Record<string, unknown>;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

function reportOf(report: Report): ExpenseReport {
  return {
    id: text(report.report_id) ?? "",
    number: text(report.report_number) ?? "",
    submitterId: text(report.submitted_by) ?? "",
    submitterName: text(report.submitter_name) ?? "",
    submitterEmail: text(report.submitter_email)?.toLowerCase() ?? null,
    paise: Math.round(Number(report.reimbursable_total ?? report.total ?? 0) * 100),
    approvedDate: text(report.approved_date),
  };
}

export function createZohoExpense(settings: ZohoExpenseSettings, request: ZohoRequest): ExpenseProvider {
  // Zoho Expense's reference names the organisation as a query parameter, and its report calls as a header: both go.
  const org = `organization_id=${encodeURIComponent(settings.orgId)}`;
  const headers = { "X-com-zoho-expense-organizationid": settings.orgId };
  return {
    async approvedUnpaid(approvedBy) {
      const reports: ExpenseReport[] = [];
      for (let page = 1; ; page += 1) {
        const query = `filter_by=Status.Approved&approved_date_end=${approvedBy}&page=${String(page)}&per_page=${String(PER_PAGE)}`;
        const response = await request("expense_reports", `/expense/v1/expensereports?${org}&${query}`, {
          method: "GET",
          headers,
        });
        const answer = await response.json<{ expense_reports?: Report[] }>();
        const found = answer.expense_reports ?? [];
        reports.push(...found.map(reportOf).filter((report) => report.id !== "" && report.paise > 0));
        if (found.length < PER_PAGE) return reports;
      }
    },
    async markReimbursed(report, paid) {
      await request("reimburse", `/expense/v1/expensereports/${encodeURIComponent(report.id)}/reimburse?${org}`, {
        method: "POST",
        headers,
        body: {
          account_id: settings.accountId,
          amount: report.paise / 100,
          date: paid.date,
          reference_number: paid.reference,
          notes: "Paid with salary",
        },
      });
    },
  };
}
