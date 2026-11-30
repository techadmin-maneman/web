// Zoho Expense's API as the console calls it (src/providers/expense/zoho.ts): approved reports read page by page, owed
// in paise, and a report marked reimbursed, paid offline from the account set. Zoho is answered by a fake requester.

import { describe, expect, it } from "vitest";
import { createExpenseProvider } from "../../../src/providers/expense/index.ts";
import { createZohoExpense } from "../../../src/providers/expense/zoho.ts";
import type { ZohoBooksSettings } from "../../../src/config/settings.ts";
import { createLogger } from "../../../src/log.ts";
import type { ZohoRequest, ZohoWrite } from "../../../src/providers/zoho-http.ts";

const SETTINGS = { orgId: "60012345678", accountId: "4242595000001689024" };

function requester(pages: readonly Record<string, unknown>[][]) {
  const calls: { path: string; write: ZohoWrite | undefined }[] = [];
  const request: ZohoRequest = (_step, path, write) => {
    calls.push({ path, write });
    const page = Number(new URLSearchParams(path.split("?")[1]).get("page") ?? "1");
    return Promise.resolve(Response.json({ code: 0, expense_reports: pages[page - 1] ?? [] }));
  };
  return { calls, request };
}

const zohoReport = (n: number) => ({
  report_id: `16367000000081${String(n).padStart(3, "0")}`,
  report_number: `ER-${String(n).padStart(5, "0")}`,
  submitted_by: "16367000000073071",
  submitter_name: "Asha Rao",
  submitter_email: "Asha@Maneman.test",
  reimbursable_total: 1200.5,
  total: 1300,
  approved_date: "2026-11-20",
  status: "approved",
});

describe("Zoho Expense", () => {
  it("reads every approved report up to the day, a full page at a time, owed in paise", async () => {
    const full = Array.from({ length: 200 }, (_, n) => zohoReport(n + 1));
    const { calls, request } = requester([full, [zohoReport(201)]]);
    const reports = await createZohoExpense(SETTINGS, request).approvedUnpaid("2026-11-30");
    expect(reports).toHaveLength(201);
    expect(reports[0]).toEqual({
      id: "16367000000081001",
      number: "ER-00001",
      submitterId: "16367000000073071",
      submitterName: "Asha Rao",
      submitterEmail: "asha@maneman.test",
      paise: 120_050,
      approvedDate: "2026-11-20",
    });
    expect(calls.map((call) => call.path)).toEqual([
      "/expense/v1/expensereports?organization_id=60012345678&filter_by=Status.Approved&approved_date_end=2026-11-30&page=1&per_page=200",
      "/expense/v1/expensereports?organization_id=60012345678&filter_by=Status.Approved&approved_date_end=2026-11-30&page=2&per_page=200",
    ]);
    // The report calls name the organisation in a header as well, as Zoho Expense's reference has them do.
    expect(calls[0]?.write).toEqual({ method: "GET", headers: { "X-com-zoho-expense-organizationid": "60012345678" } });
  });

  it("marks a report reimbursed, paid offline from the account set, with the payroll's reference", async () => {
    const { calls, request } = requester([]);
    await createZohoExpense(SETTINGS, request).markReimbursed(
      { id: "16367000000081005", paise: 120_050 },
      { date: "2026-12-05", reference: "Payroll 2026-11" },
    );
    expect(calls).toEqual([
      {
        path: "/expense/v1/expensereports/16367000000081005/reimburse?organization_id=60012345678",
        write: {
          method: "POST",
          headers: { "X-com-zoho-expense-organizationid": "60012345678" },
          body: {
            account_id: "4242595000001689024",
            amount: 1200.5,
            date: "2026-12-05",
            reference_number: "Payroll 2026-11",
            notes: "Paid with salary",
          },
        },
      },
    ]);
  });
});

describe("a report as Zoho Expense may give it", () => {
  it("owes the total where no reimbursable total is given, keeps no e-mail it lacks, and passes over one owed nothing", async () => {
    const sparse = { report_id: "16367000000081009", report_number: "ER-00009", total: 450 };
    const nothing = { report_id: "16367000000081010", report_number: "ER-00010" };
    const unnamed = { report_number: "ER-00011", reimbursable_total: 80 };
    const { request } = requester([[sparse, nothing, unnamed]]);
    expect(await createZohoExpense(SETTINGS, request).approvedUnpaid("2026-11-30")).toEqual([
      {
        id: "16367000000081009",
        number: "ER-00009",
        submitterId: "",
        submitterName: "",
        submitterEmail: null,
        paise: 45_000,
        approvedDate: null,
      },
    ]);
  });
});

describe("the expense provider", () => {
  const books = { orgId: "60088931635", expense: SETTINGS } as unknown as ZohoBooksSettings;
  const deps = { db: {} as D1Database, fetch, now: () => new Date(), log: createLogger() };

  it("is the stand-in with Books' stub, none without Zoho Expense's settings, and Zoho Expense with them", async () => {
    const stub = createExpenseProvider("stub", null, deps);
    expect(await stub?.approvedUnpaid("2026-11-30")).toEqual([]);
    await expect(
      stub?.markReimbursed({ id: "r1", paise: 100 }, { date: "2026-12-05", reference: "x" }),
    ).resolves.toBeUndefined();
    expect(createExpenseProvider(undefined, books, deps)).toBeNull();
    expect(createExpenseProvider("zoho", null, deps)).toBeNull();
    expect(createExpenseProvider("zoho", { ...books, expense: null }, deps)).toBeNull();
    expect(typeof createExpenseProvider("zoho", books, deps)?.approvedUnpaid).toBe("function");
  });
});
