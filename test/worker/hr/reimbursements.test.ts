// Expense reports paid with salary (src/domain/hr/reimbursements.ts; docs/hr/frappe-hr-design.md, "Expense
// reimbursements"): approved reports summed into one line a person on the month's payroll, sent in one month only, a
// submitter Frappe does not know a task for Finance, and each marked reimbursed once salaries are paid. Every name here
// is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { collectReimbursements, expensesOwed, markReimbursed } from "../../../src/domain/hr/reimbursements.ts";
import { tallying } from "../../../src/domain/hr/pay-tally.ts";
import type { ExpenseProvider, ExpenseReport } from "../../../src/providers/expense/index.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";

let hr: FakeHr;
let reports: ExpenseReport[];
let marked: { id: string; paise: number; date: string; reference: string }[];
/** Reports Zoho Expense refuses to mark paid, as it does while it is down. */
let refusing: Set<string>;
const expense: ExpenseProvider = {
  approvedUnpaid: (approvedBy) =>
    Promise.resolve(reports.filter((report) => (report.approvedDate ?? "") <= approvedBy)),
  markReimbursed: (report, paid) => {
    if (refusing.has(report.id)) return Promise.reject(new Error("Zoho Expense answered 503"));
    marked.push({ ...report, ...paid });
    return Promise.resolve();
  },
};
const EVERYONE = ["HR-EMP-00002", "HR-EMP-00007"];
const context = () => ({ db: env.DB, hr, environment: "staging" as const, now: NOW });
/** The month's reports as a send finds and sends them, and what it counted. */
async function collect(month: string) {
  const tally = tallying(new Set());
  await collectReimbursements(context(), month, await expensesOwed(context(), expense, month), tally);
  return tally.counted();
}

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
  refusing = new Set();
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
    expect(await collect("2026-11")).toMatchObject({ sent: 2, refused: 0 });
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
    await collect("2026-11");
    expect((await collect("2026-11")).sent).toBe(0);
    reports.push(report({ id: "r5", number: "ER-00005", paise: 70_000, approvedDate: "2026-12-03" }));
    await collect("2026-12");
    expect(hr.payLines.get("reimbursement:HR-EMP-00002:2026-12")?.amount).toBe(700);
  });

  it("of someone whose slip is submitted wait for the next month's payroll", async () => {
    hr.submitted.add("HR-EMP-00002:2026-11");
    await collect("2026-11");
    expect(hr.payLines.has("reimbursement:HR-EMP-00002:2026-11")).toBe(false);
    await collect("2026-12");
    expect(hr.payLines.get("reimbursement:HR-EMP-00002:2026-12")?.amount).toBe(1500);
  });

  it("are each marked reimbursed once the month's salaries are paid, and only once", async () => {
    await collect("2026-11");
    const paid = { month: "2026-11", on: "2026-12-05", employees: EVERYONE };
    expect(await markReimbursed(context(), expense, paid)).toBe(3);
    expect(marked.map((each) => `${each.id} ${String(each.paise)} ${each.date} ${each.reference}`)).toEqual([
      "r1 120050 2026-12-05 Payroll 2026-11",
      "r2 29950 2026-12-05 Payroll 2026-11",
      "r3 50000 2026-12-05 Payroll 2026-11",
    ]);
    expect(await markReimbursed(context(), expense, paid)).toBe(0);
  });

  it("of an entry's people alone are marked, and one Zoho Expense refuses waits, with Finance told", async () => {
    await collect("2026-11");
    refusing.add("r2");
    const imranPaid = { month: "2026-11", on: "2026-12-05", employees: ["HR-EMP-00002"] };
    expect(await markReimbursed(context(), expense, imranPaid)).toBe(1);
    expect(marked.map((each) => each.id)).toEqual(["r1"]);
    expect(await financeTasks()).toContain(
      "2026-11's expense reports are not all marked paid in Zoho Expense: ER-00002. The console tries again each hour.",
    );
    refusing.clear();
    expect(await markReimbursed(context(), expense, imranPaid)).toBe(1);
    expect(marked.map((each) => each.id)).toEqual(["r1", "r2"]);
  });

  it("of one person Frappe refuses hold up no one else's", async () => {
    hr.failNext("sendPayLine", new HrRefused("validation", "No salary structure assigned"));
    expect(await collect("2026-11")).toMatchObject({ sent: 1, refused: 1 });
    expect(hr.payLines.has("reimbursement:HR-EMP-00007:2026-11")).toBe(true);
  });

  it("of one Frappe would not read are unread, not refused, and hold up no one else's", async () => {
    hr.failNext("slipSubmitted", new HrRefused("unavailable", "Frappe answered 502"));
    expect(await collect("2026-11")).toEqual({ sent: 1, refused: 1, refusedOnly: 0, unread: 1 });
    // Owed nothing since, and not read as their line is taken back: the line stands for the next send to take.
    reports = reports.filter((each) => each.id !== "r3");
    hr.failNext("employee", null);
    hr.failNext("employee", new HrRefused("unavailable", "Frappe answered 502"));
    expect(await collect("2026-11")).toMatchObject({ refusedOnly: 0, unread: 1 });
    expect(hr.payLines.has("reimbursement:HR-EMP-00007:2026-11")).toBe(true);
  });

  it("are recorded as gone once Frappe has the line, though what is asked of it next fails", async () => {
    reports = [report({})];
    hr.failNext("slipDrafted", new HrRefused("unavailable", "Frappe answered 502"));
    await collect("2026-11");
    // Another month sent before this one again never pays them a second time.
    await collect("2026-12");
    expect([...hr.payLines.keys()]).toEqual(["reimbursement:HR-EMP-00002:2026-11"]);
  });

  it("no longer approved stay in the month while the line that holds them has not been written again", async () => {
    await collect("2026-11");
    reports = reports.filter((each) => each.id !== "r2");
    hr.failNext("sendPayLine", new HrRefused("validation", "Frappe would not take it"));
    await collect("2026-11");
    const months = await env.DB.prepare("SELECT month FROM hr_reimbursements WHERE report_id = 'r2'").all();
    expect(months.results).toEqual([{ month: "2026-11" }]);
    await collect("2026-11");
    expect(hr.payLines.get("reimbursement:HR-EMP-00002:2026-11")?.amount).toBe(1200.5);
    expect(await env.DB.prepare("SELECT month FROM hr_reimbursements WHERE report_id = 'r2'").first()).toBeNull();
  });

  it("taken back while the person's draft slip exists tells Finance to make the draft again", async () => {
    await collect("2026-11");
    hr.drafted.add("HR-EMP-00007:2026-11");
    reports = reports.filter((each) => each.id !== "r3");
    await collect("2026-11");
    expect(await financeTasks()).toContain(
      "Asha Rao's draft payslip for 2026-11 no longer matches the console's pay lines: delete the draft and create it again from the Payroll Entry before approving it.",
    );
  });

  it("taken back but refused by Frappe are tried again with the next send", async () => {
    await collect("2026-11");
    reports = reports.filter((each) => each.id !== "r3");
    hr.failNext("withdrawPayLine", new HrRefused("unavailable", "Frappe answered 502"));
    expect(await collect("2026-11")).toMatchObject({ refused: 1 });
    expect(hr.payLines.has("reimbursement:HR-EMP-00007:2026-11")).toBe(true);
    expect(await collect("2026-11")).toMatchObject({ sent: 1, refused: 0 });
    expect(hr.payLines.has("reimbursement:HR-EMP-00007:2026-11")).toBe(false);
  });

  it("no longer approved and unpaid are taken out of the month, and the line of one owed nothing taken back", async () => {
    await collect("2026-11");
    reports = reports.filter((each) => each.id !== "r3");
    expect(await collect("2026-11")).toMatchObject({ sent: 1, refused: 0 });
    expect(hr.payLines.has("reimbursement:HR-EMP-00007:2026-11")).toBe(false);
    const left = await env.DB.prepare("SELECT report_id FROM hr_reimbursements ORDER BY report_id").all<{
      report_id: string;
    }>();
    expect(left.results.map((row) => row.report_id)).toEqual(["r1", "r2"]);
  });
});
