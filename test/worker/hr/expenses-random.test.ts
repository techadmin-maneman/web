// Expense reports paid with salary, over months sent in any order (src/domain/hr/payroll-inputs.ts, reimbursements.ts,
// payroll-post.ts), seeded runs through the real provider on a payroll of documents (./frappe-payroll-site.ts): calls
// to Frappe are lost before they land, after, or land late; Frappe refuses; a run is cut off; two months go at once; HR
// makes, approves, cancels and remakes payslips between; a report is no longer approved, and is again. Each report is
// its own power of two in paise, so a payslip's sum names the reports it paid. None is ever paid twice, none is marked
// reimbursed that was not paid, and one not paid by the end was told to Finance. A failure names its seed.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import { sendPayrollInputs } from "../../../src/domain/hr/payroll-inputs.ts";
import { postRecentPayroll } from "../../../src/domain/hr/payroll-post.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubBooks } from "../../../src/providers/books/stub.ts";
import type { ExpenseReport } from "../../../src/providers/expense/index.ts";
import { createFrappeHr } from "../../../src/providers/hr/frappe.ts";
import { markDatabase } from "../basics.ts";
import { PRODUCTION } from "./fake-frappe-site.ts";
import { frappePayrollSite, type Fate } from "./frappe-payroll-site.ts";

/** As many as one file may run: each call to Frappe sets a timer, and a Worker holds ten thousand. */
const SEEDS = 36;
const STEPS = 24;
/** No national holiday in any: the last takes what the others left. */
const MONTHS = ["2026-11", "2026-12", "2027-02", "2027-03"] as const;
const PEOPLE = ["HR-EMP-00002", "HR-EMP-00009"] as const;
const PART = "Expense reimbursement";

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

beforeEach(async () => {
  await markDatabase();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

async function run(seed: number): Promise<void> {
  await env.DB.batch(
    ["hr_reimbursements", "hr_claims", "hr_payroll_sends", "hr_payroll_postings", "staff_tasks"].map((table) =>
      env.DB.prepare(`DELETE FROM ${table}`),
    ),
  );
  const next = numbers(seed);
  const chance = (of: number) => next() < of;
  const pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)] as T;
  const site = frappePayrollSite();
  for (const id of PEOPLE) site.employee(id, { mm_zoho_expense_user: id });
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
    const who = pick(PEOPLE);
    reports.push({
      id: `r${String(nth)}`,
      number: `ER-${String(nth).padStart(5, "0")}`,
      submitterId: who,
      submitterName: who,
      submitterEmail: null,
      paise: 2 ** nth,
      approvedDate: `${pick(MONTHS.slice(0, 2))}-20`,
      isApproved: true,
    });
  };

  const hr = createFrappeHr(PRODUCTION, { fetch: site.fetch, log: createLogger() });
  const context = () => ({ db: env.DB, hr, environment: "production" as const, now: clock(), clock });
  const send = (month: string) => sendPayrollInputs(context(), month, { by: "finance", expense }).catch(() => null);
  const troubled = (): Fate => {
    if (!chance(0.08)) return "answered";
    return pick(["lost", "lost after", "lost after", "late", "refused", "down"] as const);
  };
  /** Each call may go wrong; or the run is cut off: after some call, none is ever answered. */
  const trouble = () => {
    let left = chance(0.25) ? Math.floor(next() * 25) : Number.POSITIVE_INFINITY;
    site.fates((method) => {
      left -= 1;
      if (left < 0) return "lost";
      const fate = troubled();
      return method === "GET" && fate === "late" ? "lost" : fate;
    });
  };

  const closed = new Set<string>();
  const open = () => MONTHS.filter((month) => !closed.has(month));
  const payslip = () => {
    const [who, month] = [pick(PEOPLE), pick(open().slice(0, 2))];
    const slip = site.slipOf(who, month);
    if (slip === undefined) site.draftSlip(who, month);
    else if (chance(0.4)) site.approveSlip(who, month);
    else site.dropSlip(who, month);
  };
  const steps: (() => unknown)[] = [
    approve,
    approve,
    payslip,
    payslip,
    () => {
      if (reports.length > 0) {
        const report = pick(reports);
        report.isApproved = !report.isApproved;
      }
    },
    () => {
      later(pick([1, 4, 11, 30]));
    },
    async () => {
      trouble();
      await send(pick(MONTHS.slice(0, 3)));
    },
    async () => {
      trouble();
      await send(pick(MONTHS.slice(0, 3)));
    },
    async () => {
      trouble();
      await Promise.all([send(MONTHS[0]), send(MONTHS[1])]);
    },
  ];
  for (let step = 0; step < STEPS; step += 1) {
    await pick(steps)();
    site.fates(() => "answered");
  }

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
    closed.add(month);
    at = Math.max(at, Date.parse(`${month}-28T12:00:00.000Z`));
    for (let hour = 0; hour < 6; hour += 1) {
      await postRecentPayroll(context(), books, { expense, bankAccountId: "4242595000001689024" });
    }
  }

  const told = (
    await env.DB.prepare("SELECT what FROM staff_tasks WHERE department = 'finance'").all<{ what: string }>()
  ).results
    .map((task) => task.what)
    .join("\n");
  for (const report of reports) {
    const paidIn = MONTHS.filter((month) =>
      PEOPLE.some((who) => (site.paid(who, month, PART) & report.paise) === report.paise),
    );
    const about = `seed ${String(seed)}, ${report.number} of ${report.submitterId}`;
    expect(paidIn.length, `${about}: paid in ${paidIn.join(" and ")}`).toBeLessThanOrEqual(1);
    const markedIn = marked.get(report.id);
    if (markedIn !== undefined) expect(paidIn, `${about}: marked reimbursed`).toEqual([markedIn]);
    if (paidIn.length === 0) expect(told, `${about}: never paid, and nobody told`).toContain(report.number);
  }
}

it.each(Array.from({ length: SEEDS }, (_, nth) => nth + 1))("pays each report once, seed %i", run, 30_000);
