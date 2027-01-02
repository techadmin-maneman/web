// Expense reports paid with salary, over months sent in any order (src/domain/hr/payroll-inputs.ts, reimbursements.ts,
// payroll-post.ts), seeded runs through the real provider on a payroll of documents (./frappe-payroll-site.ts): calls to
// Frappe and D1 are lost before they land, after, or land late; Frappe refuses; a run is cut off; two months go at once;
// HR makes, approves, cancels and remakes payslips between; a report is no longer approved, and is again; its submitter
// moves to another employee. In the odd seeds each report is its own power of two in paise, so a payslip's sum names the
// reports it paid; in the even ones all are equal, and each submitter's total is what is judged. None is ever paid twice,
// none is marked reimbursed that was not paid, and one not paid by the end was told to Finance. Every name is made up.

import { env } from "cloudflare:workers";
import { expect, vi } from "vitest";
import { sendPayrollInputs } from "../../../src/domain/hr/payroll-inputs.ts";
import { postRecentPayroll } from "../../../src/domain/hr/payroll-post.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubBooks } from "../../../src/providers/books/stub.ts";
import type { ExpenseReport } from "../../../src/providers/expense/index.ts";
import { createFrappeHr } from "../../../src/providers/hr/frappe.ts";
import { markDatabase } from "../basics.ts";
import { PRODUCTION } from "./fake-frappe-site.ts";
import { frappePayrollSite } from "./frappe-payroll-site.ts";
import { numbers, toldFinance, troubles } from "./payroll-seeds.ts";

const STEPS = 24;
/** No national holiday in any: the last takes what the others left. */
const MONTHS = ["2026-11", "2026-12", "2027-02", "2027-03"] as const;
/** Each submitter, and the two employees they may be: the first, and the one they move to. */
const SUBMITTERS = {
  "zx-imran": ["HR-EMP-00002", "HR-EMP-00012"],
  "zx-asha": ["HR-EMP-00009", "HR-EMP-00019"],
} as const;
type Submitter = keyof typeof SUBMITTERS;
const WHO = ["zx-imran", "zx-asha"] as const;
const PEOPLE = WHO.flatMap((who) => SUBMITTERS[who]);
const PART = "Expense reimbursement";

export async function quiet(): Promise<void> {
  await markDatabase();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
}

export async function runExpenses(seed: number): Promise<void> {
  await env.DB.batch(
    ["hr_reimbursements", "hr_claims", "hr_payroll_sends", "hr_payroll_postings", "staff_tasks"].map((table) =>
      env.DB.prepare(`DELETE FROM ${table}`),
    ),
  );
  const site = frappePayrollSite();
  const isNamed = seed % 2 === 1;
  const trouble = troubles(numbers(seed), site);
  const { chance, pick } = trouble;
  const employees = new Map(PEOPLE.map((id) => [id, site.employee(id)]));
  const moveTo = (who: Submitter, nth: 0 | 1) => {
    for (const [each, id] of SUBMITTERS[who].entries()) {
      Object.assign(employees.get(id) ?? {}, { mm_zoho_expense_user: each === nth ? who : "" });
    }
  };
  for (const who of WHO) moveTo(who, 0);
  const books = createStubBooks();
  await books.createAccount({ name: "Salaries and Employee Wages", type: "expense" });
  let at = Date.parse("2026-12-01T01:00:00.000Z");
  const clock = () => new Date(at);
  const later = (minutes: number) => {
    site.landAll();
    at += minutes * 60_000;
  };

  const reports: (ExpenseReport & { isApproved: boolean })[] = [];
  const marked = new Map<string, string>();
  const expense = {
    approvedUnpaid: (by: string) =>
      Promise.resolve(
        reports.filter((each) => each.isApproved && !marked.has(each.id) && (each.approvedDate ?? "") <= by),
      ),
    markReimbursed: ({ id }: { id: string }, { reference }: { reference: string }) => {
      if (chance(0.1)) return Promise.reject(new Error("Zoho Expense answered 503"));
      marked.set(id, reference.slice(-7));
      return Promise.resolve();
    },
  };
  const approve = () => {
    const nth = reports.length;
    const who = pick(WHO);
    reports.push({
      id: `r${String(nth)}`,
      number: `ER-${String(nth).padStart(5, "0")}`,
      submitterId: who,
      submitterName: who,
      submitterEmail: null,
      paise: isNamed ? 2 ** nth : 1000,
      approvedDate: `${pick(MONTHS.slice(0, 2))}-20`,
      isApproved: true,
    });
  };

  // Each send is a run of its own, and makes its own provider.
  const context = () => {
    const hr = createFrappeHr(PRODUCTION, { fetch: site.fetch, log: createLogger() });
    return { db: trouble.db, hr, environment: "production" as const, now: clock(), clock };
  };
  const send = (month: string) => sendPayrollInputs(context(), month, { by: "finance", expense }).catch(() => null);
  const open = new Set<string>(MONTHS);
  const payslip = () => {
    const [who, month] = [pick(PEOPLE), pick([...open].slice(0, 2))];
    const slip = site.slipOf(who, month);
    if (slip === undefined) site.draftSlip(who, month);
    else if (chance(0.4)) site.approveSlip(who, month);
    else site.dropSlip(who, month);
  };
  const troubled = async (work: () => Promise<unknown>) => {
    trouble.start();
    await work();
    trouble.stop();
  };
  const steps: (() => unknown)[] = [
    approve,
    approve,
    payslip,
    payslip,
    () => {
      const report = reports.length === 0 ? undefined : pick(reports);
      if (report !== undefined) report.isApproved = !report.isApproved;
    },
    () => {
      if (chance(0.4)) moveTo(pick(WHO), pick([0, 1] as const));
    },
    () => {
      later(pick([1, 4, 11, 30]));
    },
    () => troubled(() => send(pick(MONTHS.slice(0, 3)))),
    () => troubled(() => send(pick(MONTHS.slice(0, 3)))),
    () => troubled(() => Promise.all([send(MONTHS[0]), send(MONTHS[1])])),
    () => troubled(() => Promise.all([send(MONTHS[0]), send(MONTHS[0])])),
  ];
  for (let step = 0; step < STEPS; step += 1) await pick(steps)();

  // All is quiet: each month in turn is sent, its payslips are approved, some as they were drafted, and it is paid out.
  for (const report of reports) report.isApproved = true;
  for (const month of MONTHS) {
    later(11);
    await send(month);
    for (const who of PEOPLE) {
      if (chance(0.7) && site.slipOf(who, month)?.docstatus === 0) site.dropSlip(who, month);
      site.draftSlip(who, month);
      site.approveSlip(who, month);
    }
    site.payOut(month, `${month}-28`);
    open.delete(month);
    at = Math.max(at, Date.parse(`${month}-28T12:00:00.000Z`));
    for (let hour = 0; hour < 6; hour += 1) {
      await postRecentPayroll(context(), books, { expense, bankAccountId: "4242595000001689024" });
    }
  }

  const told = (await toldFinance()).join("\n");
  for (const who of WHO) {
    const theirs = reports.filter((report) => report.submitterId === who);
    const paidOf = (month: string) => SUBMITTERS[who].map((id) => site.paid(id, month, PART));
    const about = `seed ${String(seed)}, ${who}`;
    const owed = theirs.reduce((sum, report) => sum + report.paise, 0);
    const paid = MONTHS.flatMap(paidOf).reduce((sum, paise) => sum + paise, 0);
    const markedSum = theirs.filter((report) => marked.has(report.id)).reduce((sum, report) => sum + report.paise, 0);
    expect(paid, `${about}: paid more than is owed`).toBeLessThanOrEqual(owed);
    expect(markedSum, `${about}: marked reimbursed and not paid`).toBeLessThanOrEqual(paid);
    if (paid < owed) expect(told, `${about}: paid short, and nobody told`).toMatch(/expense/);
    for (const report of isNamed ? theirs : []) {
      const paidIn = MONTHS.flatMap((month) =>
        paidOf(month).flatMap((paise) => ((paise & report.paise) === report.paise ? [month] : [])),
      );
      expect(paidIn.length, `${about}: ${report.number} paid in ${paidIn.join(" and ")}`).toBeLessThanOrEqual(1);
      const markedIn = marked.get(report.id);
      if (markedIn !== undefined) expect(paidIn, `${about}: ${report.number} marked`).toEqual([markedIn]);
      if (paidIn.length === 0)
        expect(told, `${about}: ${report.number} not paid, nobody told`).toContain(report.number);
    }
  }
}
