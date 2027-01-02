// Expense reports paid with salary (src/domain/hr/reimbursements.ts; docs/hr/frappe-hr-design.md, "Expense
// reimbursements"): approved reports summed into one line a person on the month's payroll, sent in one month only, a
// submitter Frappe does not know a task for Finance, and each marked reimbursed once salaries are paid. Every name here
// is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sendPayrollInputs } from "../../../src/domain/hr/payroll-inputs.ts";
import { markReimbursed } from "../../../src/domain/hr/reimbursements.ts";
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
const IMRAN = "HR-EMP-00002";
const ASHA = "HR-EMP-00007";
let now: Date;
const context = () => ({ db: env.DB, hr, environment: "staging" as const, now, clock: () => now });
const later = (minutes: number) => {
  now = new Date(now.getTime() + minutes * 60_000);
};
/** The month sent: there is no technician here, so the expenses are all of it. */
async function collect(month: string) {
  const sent = await sendPayrollInputs(context(), month, { by: "finance@maneman.test", expense });
  if (typeof sent === "string") throw new Error(`the month did not go: ${sent}`);
  return sent;
}
const amount = (employee: string, month: string) => hr.payLines.get(`reimbursement:${employee}:${month}`)?.amount;
const november = { month: "2026-11", on: "2026-12-05" };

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
  now = NOW;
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
        employeeId: IMRAN,
        component: "Expense reimbursement",
        amount: 1500,
        payrollDate: "2026-11-30",
        marker: "reimbursement:HR-EMP-00002:2026-11",
      },
      {
        employeeId: ASHA,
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

  it("sent again in the same month change nothing, and are not sent in a later month while the line stands", async () => {
    await collect("2026-11");
    expect((await collect("2026-11")).sent).toBe(0);
    later(11);
    reports.push(report({ id: "r5", number: "ER-00005", paise: 70_000, approvedDate: "2026-12-03" }));
    await collect("2026-12");
    expect(amount(IMRAN, "2026-12")).toBe(700);
  });

  it("of someone whose slip is approved wait for the next month's payroll", async () => {
    hr.submitted.add(`${IMRAN}:2026-11`);
    await collect("2026-11");
    expect(amount(IMRAN, "2026-11")).toBeUndefined();
    await collect("2026-12");
    expect(amount(IMRAN, "2026-12")).toBe(1500);
  });

  it("that an approved slip was made without go with the next month, once payroll has had time to settle", async () => {
    hr.drafted.add(`${IMRAN}:2026-11`);
    await collect("2026-11");
    expect(await financeTasks()).toContain(
      "Imran Qureshi (HR-EMP-00002): expense reimbursement for 2026-11: its payslip may not carry it. It should pay Rs 1500. Make the draft again before it is approved.",
    );
    hr.submitted.approve(`${IMRAN}:2026-11`, {});
    expect(await collect("2026-12")).toMatchObject({ unread: 1 });
    expect(amount(IMRAN, "2026-12")).toBeUndefined();
    later(11);
    await collect("2026-12");
    expect(amount(IMRAN, "2026-12")).toBe(1500);
    expect(amount(IMRAN, "2026-11")).toBeUndefined();
  });

  it("are each marked reimbursed once the month's salaries are paid, and only once", async () => {
    await collect("2026-11");
    const slips = [
      { employeeId: IMRAN, paise: 150_000 },
      { employeeId: ASHA, paise: 50_000 },
    ];
    expect(await markReimbursed(context(), expense, { ...november, slips })).toBe(3);
    expect(marked.map((each) => `${each.id} ${String(each.paise)} ${each.date} ${each.reference}`)).toEqual([
      "r1 120050 2026-12-05 Payroll 2026-11",
      "r2 29950 2026-12-05 Payroll 2026-11",
      "r3 50000 2026-12-05 Payroll 2026-11",
    ]);
    expect(await markReimbursed(context(), expense, { ...november, slips })).toBe(0);
  });

  it("are not marked where the payslip carried none of them, or another sum, which Finance is told", async () => {
    await collect("2026-11");
    const slips = [
      { employeeId: IMRAN, paise: 0 },
      { employeeId: ASHA, paise: 40_000 },
    ];
    expect(await markReimbursed(context(), expense, { ...november, slips })).toBe(0);
    expect(await financeTasks()).toContain(
      "HR-EMP-00007: expenses paid for 2026-11 are not the reports sent. The payslip has Rs 400, the reports Rs 500. Mark those it paid in Zoho Expense.",
    );
  });

  it("of an entry's people alone are marked, and one Zoho Expense refuses waits, with Finance told", async () => {
    await collect("2026-11");
    refusing.add("r2");
    const imranPaid = { ...november, slips: [{ employeeId: IMRAN, paise: 150_000 }] };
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
    expect(await collect("2026-11")).toMatchObject({ sent: 1, refused: 1, refusedOnly: 1 });
    expect(amount(ASHA, "2026-11")).toBe(500);
  });

  it("that payroll has not confirmed are a task, not a refusal, closed once the line is found standing", async () => {
    hr.failNext("sendPayLine", new HrRefused("unconfirmed", "Frappe did not say"));
    expect(await collect("2026-11")).toMatchObject({ refused: 1, refusedOnly: 0, unconfirmed: 1 });
    const task =
      "Imran Qureshi (HR-EMP-00002): expense reimbursement for 2026-11: payroll has not confirmed it. Send the month again.";
    expect(await financeTasks()).toContain(task);
    await collect("2026-11");
    expect(await financeTasks()).not.toContain(task);
  });

  it("taken back while the person's draft slip exists tells Finance to make the draft again", async () => {
    await collect("2026-11");
    hr.drafted.add(`${ASHA}:2026-11`);
    reports = reports.filter((each) => each.id !== "r3");
    await collect("2026-11");
    expect(await financeTasks()).toContain(
      "Asha Rao (HR-EMP-00007): expense reimbursement for 2026-11: its payslip may not carry it. It should pay none. Make the draft again before it is approved.",
    );
  });

  it("taken back but refused by Frappe are tried again with the next send", async () => {
    await collect("2026-11");
    reports = reports.filter((each) => each.id !== "r3");
    hr.failNext("withdrawPayLine", new HrRefused("unavailable", "Frappe answered 502"));
    expect(await collect("2026-11")).toMatchObject({ refused: 1 });
    expect(amount(ASHA, "2026-11")).toBe(500);
    expect(await collect("2026-11")).toMatchObject({ sent: 1, refused: 0 });
    expect(amount(ASHA, "2026-11")).toBeUndefined();
  });

  it("no longer approved leave the line, and approved again later go with the next month", async () => {
    await collect("2026-11");
    const first = reports.slice(0, 1);
    reports = reports.filter((each) => each.id !== "r1");
    expect(await collect("2026-11")).toMatchObject({ sent: 1, refused: 0 });
    expect(amount(IMRAN, "2026-11")).toBe(299.5);
    later(11);
    reports = [...reports, ...first];
    await collect("2026-12");
    expect(amount(IMRAN, "2026-12")).toBe(1200.5);
    expect(amount(IMRAN, "2026-11")).toBe(299.5);
  });

  it("of two months sent at once go in one of them", async () => {
    await Promise.all([collect("2026-11"), collect("2026-12")]);
    const both = [amount(IMRAN, "2026-11"), amount(IMRAN, "2026-12")];
    expect(both.filter((each) => each !== undefined)).toEqual([1500]);
  });

  it("whose submitter moved to another employee go there only once the line on the first is taken back", async () => {
    await collect("2026-11");
    hr.expenseUsers.delete(IMRAN);
    hr.expenseUsers.set("HR-EMP-00011", "zx-imran");
    hr.employees.set("HR-EMP-00011", anEmployee({ id: "HR-EMP-00011", name: "Imran Qureshi" }));
    await collect("2026-11");
    expect([amount(IMRAN, "2026-11"), amount("HR-EMP-00011", "2026-11")]).toEqual([undefined, undefined]);
    expect(await financeTasks()).toContain(
      "Imran Qureshi (HR-EMP-00011): expenses for 2026-11, ER-00001, are on HR-EMP-00002. Send 2026-11 again to take them back, then send it again ten minutes later.",
    );
    later(11);
    await collect("2026-11");
    expect(amount("HR-EMP-00011", "2026-11")).toBe(1500);
  });

  it("standing in payroll at another sum go nowhere, and Finance is told of both sums", async () => {
    await collect("2026-11");
    hr.payLines.delete(`reimbursement:${IMRAN}:2026-11`);
    hr.submitted.approve(`${IMRAN}:2026-11`, { "Expense reimbursement": 90_000 });
    later(11);
    await collect("2026-12");
    expect(amount(IMRAN, "2026-12")).toBeUndefined();
    expect(await financeTasks()).toContain(
      "Imran Qureshi (HR-EMP-00002): expenses for 2026-11, ER-00001, ER-00002. If that payslip did not pay them, pay them in Frappe; then mark them in Zoho Expense. Payroll has Rs 900, not Rs 1500.",
    );
  });
});
