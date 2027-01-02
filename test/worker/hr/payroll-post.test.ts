// The month's payroll reaching Zoho Books (src/domain/hr/payroll-post.ts; docs/hr/frappe-hr-design.md, "Payroll to
// Books"): one journal once every payslip is submitted, made once, in production alone, its payable accounts made where
// Books lacks them; and the payout, once the bank payment is submitted, with each expense report then marked paid.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { postHeardPayroll, postPayout, postPayroll, postRecentPayroll } from "../../../src/domain/hr/payroll-post.ts";
import { createStubBooks, type StubBooks } from "../../../src/providers/books/stub.ts";
import type { ExpenseProvider } from "../../../src/providers/expense/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { fakeHr, type FakeHr } from "./fake-hr.ts";

let hr: FakeHr;
let books: StubBooks;
let reimbursed: string[];
/** Whether Zoho Expense refuses to mark reports paid, as while it is down. */
let expenseDown: boolean;
const expense: ExpenseProvider = {
  approvedUnpaid: () => Promise.resolve([]),
  markReimbursed: (report) => {
    if (expenseDown) return Promise.reject(new Error("Zoho Expense answered 503"));
    reimbursed.push(report.id);
    return Promise.resolve();
  },
};
const context = (environment: "production" | "staging" = "production") => ({
  db: env.DB,
  hr,
  environment,
  now: NOW,
  clock: () => NOW,
});
const BANK = "4242595000001689024";

const SLIP = {
  employeeId: "HR-EMP-00002",
  grossPaise: 3_350_000,
  netPaise: 3_098_800,
  earnings: { Basic: 3_300_000, "Expense reimbursement": 50_000 },
  deductions: { "Provident Fund": 180_000, "Labour Welfare Fund": 3_400, "Income Tax": 67_800 },
  employerContributions: { "Employer Provident Fund": 180_000 },
};

const financeTasks = async () =>
  (
    await env.DB.prepare("SELECT what FROM staff_tasks WHERE department = 'finance' AND done_at IS NULL").all<{
      what: string;
    }>()
  ).results.map((task) => task.what);

beforeEach(async () => {
  await markDatabase();
  hr = fakeHr();
  books = createStubBooks();
  reimbursed = [];
  expenseDown = false;
  await books.createAccount({ name: "Salaries and Employee Wages", type: "expense" });
  hr.payrolls.set("HR-PRUN-2026-00012", {
    id: "HR-PRUN-2026-00012",
    month: "2026-12",
    postingDate: "2027-01-04",
    allSubmitted: true,
    slips: [SLIP],
  });
  hr.payments.set("ACC-JV-2027-00003", {
    id: "ACC-JV-2027-00003",
    payrollEntry: "HR-PRUN-2026-00012",
    date: "2027-01-05",
    paise: 3_098_800,
  });
  await env.DB.prepare(
    `INSERT INTO hr_reimbursements (report_id, report_number, employee_id, month, amount_paise, sent_at)
     VALUES ('r1', 'ER-00001', 'HR-EMP-00002', '2026-12', 50000, ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
});

const accountOf = async (name: string) => (await books.accounts()).find((each) => each.name === name)?.id;

describe("the month's payroll in Books", () => {
  it("is one journal once every payslip is submitted, its payables made where Books lacks them", async () => {
    expect(await postPayroll(context(), books, "HR-PRUN-2026-00012")).toBe("posted");
    expect(books.made.accountsMade.map((each) => each.name).slice(1)).toEqual([
      "Employer contributions to PF, ESI and LWF",
      "Reimbursements paid with salary",
      "PF payable",
      "LWF payable",
      "TDS payable",
      "Salaries payable",
    ]);
    const [journal] = books.made.journals;
    expect(journal).toMatchObject({ date: "2027-01-04", reference: "Payroll 2026-12 HR-PRUN-2026-00012" });
    expect(journal?.lines.map((line) => [line.side, line.paise])).toEqual([
      ["debit", 3_300_000],
      ["debit", 180_000],
      ["debit", 50_000],
      ["credit", 360_000],
      ["credit", 3_400],
      ["credit", 67_800],
      ["credit", 3_098_800],
    ]);
    // Zoho Expense booked the expense; payroll pays it through the account Zoho Expense's reimbursement clears.
    expect(journal?.lines[2]?.accountId).toBe(await accountOf("Reimbursements paid with salary"));
  });

  it("is posted once, however often it is asked, and even where the console lost its record", async () => {
    await postPayroll(context(), books, "HR-PRUN-2026-00012");
    expect(await postPayroll(context(), books, "HR-PRUN-2026-00012")).toBe("posted_before");
    await env.DB.prepare("DELETE FROM hr_payroll_postings").run();
    expect(await postPayroll(context(), books, "HR-PRUN-2026-00012")).toBe("posted");
    expect(books.made.journals).toHaveLength(1);
  });

  it("asked at once, as each payslip's webhook asks, is posted by one alone", async () => {
    const asked = await Promise.all([1, 2, 3].map(() => postPayroll(context(), books, "HR-PRUN-2026-00012")));
    expect(asked.filter((outcome) => outcome === "posted")).toHaveLength(1);
    expect(books.made.journals).toHaveLength(1);
  });

  it("of a second Payroll Entry in the month is its own journal, and Finance is told of both", async () => {
    hr.payrolls.set("HR-PRUN-2026-00013", {
      id: "HR-PRUN-2026-00013",
      month: "2026-12",
      postingDate: "2027-01-06",
      allSubmitted: true,
      slips: [SLIP],
    });
    expect(await postPayroll(context(), books, "HR-PRUN-2026-00012")).toBe("posted");
    expect(await postPayroll(context(), books, "HR-PRUN-2026-00013")).toBe("posted");
    expect(books.made.journals.map((journal) => journal.reference)).toEqual([
      "Payroll 2026-12 HR-PRUN-2026-00012",
      "Payroll 2026-12 HR-PRUN-2026-00013",
    ]);
    expect(await financeTasks()).toEqual([
      "2026-12 has a second payroll in Books, HR-PRUN-2026-00013 beside HR-PRUN-2026-00012. If it replaces one, reverse that one's journal in Books.",
    ]);
  });

  it("heard from a real payslip in a run holding a Test employee's is not booked, and Finance is told", async () => {
    hr.failNext("payroll", new HrRefused("not_test", "HR-EMP-00099 is a Test employee"));
    expect(await postHeardPayroll(context(), books, "HR-PRUN-2026-00012")).toBe("mixed");
    expect(books.made.journals).toEqual([]);
    expect(await financeTasks()).toEqual([
      "HR-PRUN-2026-00012 holds a Test employee's payslip, so its payroll is not booked: take them out of the run in Frappe, and it is booked once it holds none.",
    ]);
    expect(await postHeardPayroll(context(), books, "HR-PRUN-2026-00012")).toBe("posted");
  });

  it("waits while any payslip is not submitted, and is not posted outside production", async () => {
    const payroll = hr.payrolls.get("HR-PRUN-2026-00012");
    if (payroll === undefined) throw new Error("no payroll");
    hr.payrolls.set(payroll.id, { ...payroll, allSubmitted: false });
    expect(await postPayroll(context(), books, payroll.id)).toBe("waiting");
    hr.payrolls.set(payroll.id, payroll);
    expect(await postPayroll(context("staging"), books, payroll.id)).toBe("not_here");
    expect(books.made.journals).toEqual([]);
  });

  it("that would not balance is held back, and Finance is told by how much", async () => {
    const payroll = hr.payrolls.get("HR-PRUN-2026-00012");
    if (payroll === undefined) throw new Error("no payroll");
    hr.payrolls.set(payroll.id, { ...payroll, slips: [{ ...SLIP, netPaise: SLIP.netPaise + 1_000 }] });
    expect(await postPayroll(context(), books, payroll.id)).toBe("unbalanced");
    expect(books.made.journals).toEqual([]);
    expect(await financeTasks()).toEqual([
      "2026-12's payroll (HR-PRUN-2026-00012) is not in Books: its debits and credits differ by Rs 10.",
    ]);
  });

  it("missing an account it may not make is a task for Finance, and nothing is posted", async () => {
    books = createStubBooks();
    expect(await postPayroll(context(), books, "HR-PRUN-2026-00012")).toBe("no_account");
    expect(await financeTasks()).toEqual([
      "2026-12's payroll (HR-PRUN-2026-00012) is not in Books: it has no account named Salaries and Employee Wages.",
    ]);
    expect(books.made.journals).toEqual([]);
  });
});

describe("the salaries' payout in Books", () => {
  it("moves net pay from Salaries payable to the bank on the day paid, once, and marks expense reports paid", async () => {
    await postPayroll(context(), books, "HR-PRUN-2026-00012");
    const payout = { expense, bankAccountId: BANK };
    expect(await postPayout(context(), books, payout, "ACC-JV-2027-00003")).toBe("posted");
    expect(await postPayout(context(), books, payout, "ACC-JV-2027-00003")).toBe("posted_before");
    expect(books.made.journals).toHaveLength(2);
    expect(books.made.journals[1]).toMatchObject({
      date: "2027-01-05",
      reference: "Salaries 2026-12 HR-PRUN-2026-00012",
      lines: [
        { accountId: await accountOf("Salaries payable"), side: "debit", paise: 3_098_800 },
        { accountId: BANK, side: "credit", paise: 3_098_800 },
      ],
    });
    expect(reimbursed).toEqual(["r1"]);
  });

  it("catches each hour a payroll and its payout a webhook missed, in production alone", async () => {
    const payout = { expense, bankAccountId: BANK };
    expect(await postRecentPayroll(context("staging"), books, payout)).toEqual({ posted: 0, failed: 0 });
    expect(await postRecentPayroll(context(), books, payout)).toEqual({ posted: 2, failed: 0 });
    expect(await postRecentPayroll(context(), books, payout)).toEqual({ posted: 0, failed: 0 });
    expect(books.made.journals.map((journal) => journal.reference)).toEqual([
      "Payroll 2026-12 HR-PRUN-2026-00012",
      "Salaries 2026-12 HR-PRUN-2026-00012",
    ]);
  });

  it("passes each hour over staging's Test entries on the shared site, and goes on past one that fails", async () => {
    hr.payrolls.set("HR-PRUN-2026-00013", {
      id: "HR-PRUN-2026-00013",
      month: "2026-11",
      postingDate: "2026-12-04",
      allSubmitted: true,
      slips: [SLIP],
    });
    const payout = { expense, bankAccountId: BANK };
    // The first entry is staging's: passed over, and its payout waits with it; the second posts.
    hr.failNext("payroll", new HrRefused("not_test", "HR-EMP-00002 is not a Test employee"));
    expect(await postRecentPayroll(context(), books, payout)).toEqual({ posted: 1, failed: 0 });
    // Frappe down for the first: it fails alone, and the next pass posts it and its payout.
    hr.failNext("payroll", new HrRefused("unavailable", "Frappe answered 502"));
    expect(await postRecentPayroll(context(), books, payout)).toEqual({ posted: 0, failed: 1 });
    expect(await postRecentPayroll(context(), books, payout)).toEqual({ posted: 2, failed: 0 });
  });

  it("marks reports paid on a later pass where Zoho Expense refused them", async () => {
    await postPayroll(context(), books, "HR-PRUN-2026-00012");
    const payout = { expense, bankAccountId: BANK };
    expenseDown = true;
    expect(await postPayout(context(), books, payout, "ACC-JV-2027-00003")).toBe("posted");
    expect(reimbursed).toEqual([]);
    expenseDown = false;
    expect(await postPayout(context(), books, payout, "ACC-JV-2027-00003")).toBe("posted_before");
    expect(reimbursed).toEqual(["r1"]);
  });

  it("waits for the month's payroll to be in Books first", async () => {
    expect(await postPayout(context(), books, { expense, bankAccountId: BANK }, "ACC-JV-2027-00003")).toBe("waiting");
    expect(books.made.journals).toEqual([]);
  });
});
