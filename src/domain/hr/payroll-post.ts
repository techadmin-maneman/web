// The month's payroll posted to Zoho Books (docs/hr/frappe-hr-design.md, "Payroll to Books"), in production alone:
// staging's payroll stays on the HR site, the design's stand-in. Once every payslip of a Payroll Entry is submitted, its
// journal (./payroll-books.ts) is posted once, under "Payroll YYYY-MM <entry>", its payable accounts made where Books
// lacks them; once its bank payment is submitted, net pay moves from Salaries payable to the bank, and its people's
// expense reports are marked paid in Zoho Expense. Each entry's posting and payout is claimed by the run doing it
// (./claims.ts), so two webhooks, or a webhook and the hourly pass, never post it twice.

import { addDays, indiaDate } from "../../lib/india-time.ts";
import type { BooksProvider, NewBooksJournal } from "../../providers/books/index.ts";
import type { ExpenseProvider } from "../../providers/expense/index.ts";
import { HrRefused, type HrPayrollPayment } from "../../providers/hr/index.ts";
import { claimed } from "./claims.ts";
import type { HrContext, PayContext } from "./employees.ts";
import { payrollJournal, type PayrollAccount } from "./payroll-books.ts";
import { EXPENSES } from "./reimbursement-months.ts";
import { markReimbursed } from "./reimbursements.ts";
import { taskOnce } from "./tasks.ts";

interface Account {
  readonly name: string;
  readonly type: "expense" | "other_current_liability";
  /** Whether the console may make it where Books lacks it: the payables, not the accounts Books and Expense keep. */
  readonly made: boolean;
  /** What its line says. */
  readonly words: string;
}

const payable = (name: string, words: string): Account => ({
  name,
  type: "other_current_liability",
  made: true,
  words,
});

const ACCOUNTS: Readonly<Record<PayrollAccount, Account>> = {
  wages: {
    name: "Salaries and Employee Wages",
    type: "expense",
    made: false,
    words: "Salaries and wages, less reimbursements",
  },
  employer_contributions: {
    name: "Employer contributions to PF, ESI and LWF",
    type: "expense",
    made: true,
    words: "The employer's PF, ESI and LWF",
  },
  // A clearing account: Zoho Expense's reimbursement, paid through it (ZOHO_EXPENSE_ACCOUNT_ID), credits it, so
  // Employee Reimbursements is cleared once whether or not Zoho Expense tells Books of the reimbursement (ADR 0341).
  reimbursements_owed: payable("Reimbursements paid with salary", "Expense reports paid with salary"),
  pf_payable: payable("PF payable", "PF owed"),
  esi_payable: payable("ESI payable", "ESI owed"),
  lwf_payable: payable("LWF payable", "LWF owed"),
  tds_payable: payable("TDS payable", "TDS on salaries owed"),
  pt_payable: payable("PT payable", "Professional tax owed"),
  salaries_payable: payable("Salaries payable", "Net pay owed"),
};

/** Books' ID for each account named, made where the console may make it; or the names it may not make and lacks. */
async function accountIds(
  books: BooksProvider,
  needed: readonly PayrollAccount[],
): Promise<{ ids: ReadonlyMap<PayrollAccount, string> } | { missing: string[] }> {
  const byName = new Map((await books.accounts()).map((account) => [account.name.toLowerCase(), account.id]));
  const idOf = (account: PayrollAccount) => byName.get(ACCOUNTS[account].name.toLowerCase());
  const missing = needed.filter((account) => !ACCOUNTS[account].made && idOf(account) === undefined);
  if (missing.length > 0) return { missing: missing.map((account) => ACCOUNTS[account].name) };
  const ids = new Map<PayrollAccount, string>();
  for (const account of needed) {
    const { name, type } = ACCOUNTS[account];
    ids.set(account, idOf(account) ?? (await books.createAccount({ name, type })));
  }
  return { ids };
}

export type PostOutcome =
  "posted" | "posted_before" | "waiting" | "not_here" | "unmapped" | "unbalanced" | "no_account" | "mixed" | "busy";

type Payout = { readonly expense: ExpenseProvider | null; readonly bankAccountId: string | null };

const booksHere = (context: HrContext) => context.environment === "production";

/** Records the journal under its reference, unless Books holds one under it already; its ID. */
async function journalOnce(books: BooksProvider, journal: NewBooksJournal): Promise<string> {
  return (await books.findJournal(journal.reference)) ?? books.recordJournal(journal);
}

const finance = (context: HrContext, what: string) =>
  taskOnce(context.db, context.now, { what, city: null, department: "finance" });

/** Once every payslip of the Payroll Entry is submitted: its one journal in Books, made once. */
export async function postPayroll(context: PayContext, books: BooksProvider, entryId: string): Promise<PostOutcome> {
  if (!booksHere(context)) return "not_here";
  return claimed(context.db, `post:${entryId}`, context.clock, () => postEntry(context, books, entryId));
}

async function postEntry(context: HrContext, books: BooksProvider, entryId: string): Promise<PostOutcome> {
  const { db, hr, now } = context;
  const before = await db.prepare("SELECT 1 FROM hr_payroll_postings WHERE payroll_entry = ?1").bind(entryId).first();
  if (before !== null) return "posted_before";
  const payroll = await hr.payroll(entryId);
  if (!payroll?.allSubmitted) return "waiting";
  const journal = payrollJournal(payroll.slips);
  const notIn = `${payroll.month}'s payroll (${entryId}) is not in Books`;
  if ("unmapped" in journal) {
    await finance(context, `${notIn}: it has ${journal.unmapped.join(", ")}, which the console does not book.`);
    return "unmapped";
  }
  if ("unbalanced" in journal) {
    await finance(context, `${notIn}: its debits and credits differ by Rs ${String(journal.unbalanced / 100)}.`);
    return "unbalanced";
  }
  const accounts = await accountIds(
    books,
    journal.lines.map((line) => line.account),
  );
  if ("missing" in accounts) {
    await finance(context, `${notIn}: it has no account named ${accounts.missing.join(", ")}.`);
    return "no_account";
  }
  const id = await journalOnce(books, {
    date: payroll.postingDate,
    reference: `Payroll ${payroll.month} ${entryId}`,
    notes: `${payroll.month}'s payroll from Frappe HR (${entryId})`,
    lines: journal.lines.map((line) => ({
      accountId: accounts.ids.get(line.account) ?? "",
      side: line.side,
      paise: line.paise,
      description: ACCOUNTS[line.account].words,
    })),
  });
  const { results: others } = await db
    .prepare("SELECT payroll_entry FROM hr_payroll_postings WHERE month = ?1 ORDER BY payroll_entry")
    .bind(payroll.month)
    .all<{ payroll_entry: string }>();
  await db
    .prepare(
      `INSERT INTO hr_payroll_postings (payroll_entry, month, journal_id, posted_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (payroll_entry) DO NOTHING`,
    )
    .bind(entryId, payroll.month, id, now.toISOString())
    .run();
  if (others.length > 0) {
    const beside = others.map((other) => other.payroll_entry).join(", ");
    const what = `${payroll.month} has a second payroll in Books, ${entryId} beside ${beside}. If it replaces one, reverse that one's journal in Books.`;
    await finance(context, what);
  }
  return "posted";
}

/**
 * A real employee's payslip submitted, as its webhook says: its Payroll Entry posted as above. Production's guard refuses
 * a Test employee's slip, and a run holding one is never booked; heard from a real slip it is a mixed run, so Finance
 * is told to take the Test employee out. The hourly pass cannot tell such a run from staging's own and passes it over.
 */
export async function postHeardPayroll(
  context: PayContext,
  books: BooksProvider,
  entryId: string,
): Promise<PostOutcome> {
  try {
    return await postPayroll(context, books, entryId);
  } catch (error) {
    if (!(error instanceof HrRefused && error.reason === "not_test")) throw error;
    const about = `${entryId} holds a Test employee's payslip, so its payroll is not booked`;
    await finance(context, `${about}: take them out of the run in Frappe, and it is booked once it holds none.`);
    return "mixed";
  }
}

/**
 * Once the bank payment of a Payroll Entry is submitted: net pay moved from Salaries payable to the company's bank on
 * the day paid, once; then its people's expense reports marked paid in Zoho Expense, those not yet each time it runs.
 */
export async function postPayout(
  context: PayContext,
  books: BooksProvider,
  payout: Payout,
  journalEntryId: string,
): Promise<PostOutcome> {
  if (!booksHere(context)) return "not_here";
  const payment = await context.hr.payrollPayment(journalEntryId);
  if (payment === null) return "not_here";
  const work = () => payOut(context, books, payout, payment);
  return claimed(context.db, `payout:${payment.payrollEntry}`, context.clock, work);
}

async function payOut(
  context: HrContext,
  books: BooksProvider,
  payout: Payout,
  payment: HrPayrollPayment,
): Promise<PostOutcome> {
  const { db } = context;
  const posted = await db
    .prepare("SELECT month, payout_journal_id FROM hr_payroll_postings WHERE payroll_entry = ?1")
    .bind(payment.payrollEntry)
    .first<{ month: string; payout_journal_id: string | null }>();
  if (posted === null) return "waiting";
  if (posted.payout_journal_id === null) {
    const accounts = await accountIds(books, ["salaries_payable"]);
    if (payout.bankAccountId === null || "missing" in accounts) {
      await finance(context, `${posted.month}'s salaries are not paid out in Books: set BOOKS_BANK_ACCOUNT_ID.`);
      return "no_account";
    }
    const lines = [
      { accountId: accounts.ids.get("salaries_payable") ?? "", side: "debit" as const, description: "Net pay paid" },
      { accountId: payout.bankAccountId, side: "credit" as const, description: "Salaries paid from the bank" },
    ];
    const id = await journalOnce(books, {
      date: payment.date,
      reference: `Salaries ${posted.month} ${payment.payrollEntry}`,
      notes: `${posted.month}'s salaries paid (${payment.id})`,
      lines: lines.map((line) => ({ ...line, paise: payment.paise })),
    });
    await db
      .prepare("UPDATE hr_payroll_postings SET payout_journal_id = ?2, paid_date = ?3 WHERE payroll_entry = ?1")
      .bind(payment.payrollEntry, id, payment.date)
      .run();
  }
  if (payout.expense !== null) await reimburseWithSalary(context, payout.expense, posted.month, payment);
  return posted.payout_journal_id === null ? "posted" : "posted_before";
}

/** The entry's people's reports of the month not yet marked paid in Zoho Expense, marked now. */
async function reimburseWithSalary(
  context: HrContext,
  expense: ExpenseProvider,
  month: string,
  payment: HrPayrollPayment,
): Promise<void> {
  const waiting = await context.db
    .prepare("SELECT 1 FROM hr_reimbursements WHERE month = ?1 AND reimbursed_at IS NULL LIMIT 1")
    .bind(month)
    .first();
  if (waiting === null) return;
  const payroll = await context.hr.payroll(payment.payrollEntry);
  // A payslip made again and not yet approved has paid nobody: the entry waits for the next hour.
  if (payroll?.allSubmitted !== true) return;
  const slips = payroll.slips.map(({ employeeId, earnings }) => ({ employeeId, paise: earnings[EXPENSES] ?? 0 }));
  await markReimbursed(context, expense, { month, on: payment.date, slips });
}

/**
 * Each hour, in production: any payroll of the last ten weeks whose payslips, or whose bank payment, a webhook missed,
 * posted as they would have been, and reports still to mark paid marked. Each goes on its own: staging's Test entries
 * on the shared site are passed over, and one that fails holds up no other. How many were posted, and failed.
 */
export async function postRecentPayroll(
  context: PayContext,
  books: BooksProvider,
  payout: Payout,
): Promise<{ posted: number; failed: number }> {
  const tally = { posted: 0, failed: 0 };
  if (!booksHere(context)) return tally;
  const { entries, payments } = await context.hr.recentPayroll(addDays(indiaDate(context.now), -70));
  const one = async (post: () => Promise<PostOutcome>) => {
    try {
      if ((await post()) === "posted") tally.posted += 1;
    } catch (error) {
      if (!(error instanceof HrRefused && error.reason === "not_test")) tally.failed += 1;
    }
  };
  for (const entry of entries) await one(() => postPayroll(context, books, entry));
  for (const payment of payments) await one(() => postPayout(context, books, payout, payment));
  return tally;
}
