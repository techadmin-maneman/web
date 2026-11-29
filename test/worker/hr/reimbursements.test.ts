// Expense reports paid with salary (src/domain/hr/reimbursements.ts; docs/hr/frappe-hr-design.md, "Expense
// reimbursements"): approved reports summed into one line a person on the month's payroll, sent in one month only, a
// submitter Frappe does not know a task for Finance, and each marked reimbursed once salaries are paid. Every name here
// is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { collectReimbursements, markReimbursed } from "../../../src/domain/hr/reimbursements.ts";
import type { ExpenseProvider, ExpenseReport } from "../../../src/providers/expense/index.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";

let hr: FakeHr;
let reports: ExpenseReport[];
let marked: { id: string; paise: number; date: string; reference: string }[];
const expense: ExpenseProvider = {
  approvedUnpaid: (approvedBy) =>
    Promise.resolve(reports.filter((report) => (report.approvedDate ?? "") <= approvedBy)),
  markReimbursed: (report, paid) => {
    marked.push({ ...report, ...paid });
    return Promise.resolve();
  },
};
const context = () => ({ db: env.DB, hr, environment: "staging" as const, now: NOW });

const report = (overrides: Partial<ExpenseReport>): ExpenseReport => ({
  id: "r1",
  number: "ER-00001",
  submitterId: "zx-imran",
  submitterName: "Imran Qureshi",
  submitterEmail: "imran@maneman.test",
  paise: 120_050,
  approvedDate: "2026-11-20",
  ...overrides,
});

const financeTasks = async () =>
  (
    await env.DB.prepare("SELECT what FROM staff_tasks WHERE department = 'finance' AND done_at IS NULL").all<{
      what: string;
    }>()
  ).results.map((task) => task.what);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  marked = [];
  hr.employees.set("HR-EMP-00002", anEmployee({ name: "Imran Qureshi" }));
  hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", name: "Asha Rao", email: "asha@maneman.test" }));
  hr.expenseUsers.set("HR-EMP-00002", "zx-imran");
  reports = [
    report({}),
    report({ id: "r2", number: "ER-00002", paise: 29_950 }),
    report({
      id: "r3",
      number: "ER-00003",
      submitterId: "zx-asha",
      submitterName: "Asha Rao",
      submitterEmail: "asha@maneman.test",
      paise: 50_000,
    }),
    report({
      id: "r4",
      number: "ER-00004",
      submitterId: "zx-ravi",
      submitterName: "Ravi Menon",
      submitterEmail: "ravi@gmail.test",
      paise: 10_000,
    }),
  ];
});

describe("approved expense reports", () => {
  it("go as one line a person, matched by Zoho Expense user or company e-mail, and name who matched no one", async () => {
    expect(await collectReimbursements(context(), expense, "2026-11")).toEqual({ sent: 2, unmatched: ["Ravi Menon"] });
    expect([...hr.payLines.values()]).toEqual([
      {
        employeeId: "HR-EMP-00002",
        component: "Expense reimbursement",
        amount: 1500,
        payrollDate: "2026-11-30",
        marker: "reimbursement:HR-EMP-00002:2026-11",
      },
      {
        employeeId: "HR-EMP-00007",
        component: "Expense reimbursement",
        amount: 500,
        payrollDate: "2026-11-30",
        marker: "reimbursement:HR-EMP-00007:2026-11",
      },
    ]);
    expect(await financeTasks()).toEqual([
      "Ravi Menon's approved expense reports wait for a Frappe employee: set their Zoho Expense user on their Frappe record (ER-00004).",
    ]);
  });

  it("collected again in the same month change nothing, and are never sent in a later month", async () => {
    await collectReimbursements(context(), expense, "2026-11");
    expect((await collectReimbursements(context(), expense, "2026-11")).sent).toBe(0);
    reports.push(report({ id: "r5", number: "ER-00005", paise: 70_000, approvedDate: "2026-12-03" }));
    await collectReimbursements(context(), expense, "2026-12");
    expect(hr.payLines.get("reimbursement:HR-EMP-00002:2026-12")?.amount).toBe(700);
  });

  it("of someone whose slip is submitted wait for the next month's payroll", async () => {
    hr.submitted.add("HR-EMP-00002:2026-11");
    await collectReimbursements(context(), expense, "2026-11");
    expect(hr.payLines.has("reimbursement:HR-EMP-00002:2026-11")).toBe(false);
    await collectReimbursements(context(), expense, "2026-12");
    expect(hr.payLines.get("reimbursement:HR-EMP-00002:2026-12")?.amount).toBe(1500);
  });

  it("are each marked reimbursed once the month's salaries are paid, and only once", async () => {
    await collectReimbursements(context(), expense, "2026-11");
    const paid = { month: "2026-11", on: "2026-12-05" };
    expect(await markReimbursed(context(), expense, paid)).toBe(3);
    expect(marked.map((each) => `${each.id} ${String(each.paise)} ${each.date} ${each.reference}`)).toEqual([
      "r1 120050 2026-12-05 Payroll 2026-11",
      "r2 29950 2026-12-05 Payroll 2026-11",
      "r3 50000 2026-12-05 Payroll 2026-11",
    ]);
    expect(await markReimbursed(context(), expense, paid)).toBe(0);
  });
});
