// The month's payroll posted to Zoho Books (docs/hr/frappe-hr-design.md, "Payroll to Books"), in production alone:
// staging's payroll stays on the HR site, the design's stand-in. Once every payslip of a Payroll Entry is submitted, its
// journal (./payroll-books.ts) is posted once, under "Payroll YYYY-MM", its payable accounts made where Books lacks
// them; once its bank payment is submitted, net pay moves from Salaries payable to the bank, and the month's expense
// reports are marked paid in Zoho Expense.

import { addDays, indiaDate } from "../../lib/india-time.ts";
import type { BooksProvider, NewBooksJournal } from "../../providers/books/index.ts";
import type { ExpenseProvider } from "../../providers/expense/index.ts";
import type { HrContext } from "./employees.ts";
import { payrollJournal, type PayrollAccount } from "./payroll-books.ts";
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
  reimbursements_owed: {
    name: "Employee Reimbursements",
    type: "other_current_liability",
    made: false,
    words: "Expense reports paid with salary",
  },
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

export type PostOutcome = "posted" | "posted_before" | "waiting" | "not_here" | "unmapped" | "no_account";

const booksHere = (context: HrContext) => context.environment === "production";

/** Records the journal under its reference, unless Books holds one under it already; its ID. */
async function journalOnce(books: BooksProvider, journal: NewBooksJournal): Promise<string> {
  return (await books.findJournal(journal.reference)) ?? books.recordJournal(journal);
}

const finance = (context: HrContext, what: string) =>
  taskOnce(context.db, context.now, { what, city: null, department: "finance" });

/** Once every payslip of the Payroll Entry is submitted: its one journal in Books, made once. */
export async function postPayroll(context: HrContext, books: BooksProvider, entryId: string): Promise<PostOutcome> {
  const { db, hr, now } = context;
  if (!booksHere(context)) return "not_here";
  const before = await db.prepare("SELECT 1 FROM hr_payroll_postings WHERE payroll_entry = ?1").bind(entryId).first();
  if (before !== null) return "posted_before";
  const payroll = await hr.payroll(entryId);
  if (!payroll?.allSubmitted) return "waiting";
  const journal = payrollJournal(payroll.slips);
  const notIn = `${payroll.month}'s payroll is not in Books`;
  if ("unmapped" in journal) {
    await finance(context, `${notIn}: it has ${journal.unmapped.join(", ")}, which the console does not book.`);
    return "unmapped";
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
    reference: `Payroll ${payroll.month}`,
    notes: `${payroll.month}'s payroll from Frappe HR (${entryId})`,
    lines: journal.lines.map((line) => ({
      accountId: accounts.ids.get(line.account) ?? "",
      side: line.side,
      paise: line.paise,
      description: ACCOUNTS[line.account].words,
    })),
  });
  await db
    .prepare(
      `INSERT INTO hr_payroll_postings (month, payroll_entry, journal_id, posted_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (month) DO NOTHING`,
    )
    .bind(payroll.month, entryId, id, now.toISOString())
    .run();
  return "posted";
}

/**
 * Once the bank payment of a Payroll Entry is submitted: net pay moved from Salaries payable to the company's bank on
 * the day paid, once; then the month's expense reports marked paid in Zoho Expense.
 */
export async function postPayout(
  context: HrContext,
  books: BooksProvider,
  payout: { readonly expense: ExpenseProvider | null; readonly bankAccountId: string | null },
  journalEntryId: string,
): Promise<PostOutcome> {
  const { db, hr } = context;
  if (!booksHere(context)) return "not_here";
  const payment = await hr.payrollPayment(journalEntryId);
  if (payment === null) return "not_here";
  const posted = await db
    .prepare("SELECT month, payout_journal_id FROM hr_payroll_postings WHERE payroll_entry = ?1")
    .bind(payment.payrollEntry)
    .first<{ month: string; payout_journal_id: string | null }>();
  if (posted === null) return "waiting";
  if (posted.payout_journal_id !== null) return "posted_before";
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
    reference: `Salaries ${posted.month}`,
    notes: `${posted.month}'s salaries paid (${journalEntryId})`,
    lines: lines.map((line) => ({ ...line, paise: payment.paise })),
  });
  await db
    .prepare("UPDATE hr_payroll_postings SET payout_journal_id = ?2, paid_date = ?3 WHERE month = ?1")
    .bind(posted.month, id, payment.date)
    .run();
  if (payout.expense !== null) await markReimbursed(context, payout.expense, { month: posted.month, on: payment.date });
  return "posted";
}

/**
 * Each hour, in production: any payroll of the last ten weeks whose payslips, or whose bank payment, a webhook missed,
 * posted as they would have been. How many were posted.
 */
export async function postRecentPayroll(
  context: HrContext,
  books: BooksProvider,
  payout: { readonly expense: ExpenseProvider | null; readonly bankAccountId: string | null },
): Promise<number> {
  if (!booksHere(context)) return 0;
  const { entries, payments } = await context.hr.recentPayroll(addDays(indiaDate(context.now), -70));
  let posted = 0;
  for (const entry of entries) if ((await postPayroll(context, books, entry)) === "posted") posted += 1;
  for (const payment of payments) if ((await postPayout(context, books, payout, payment)) === "posted") posted += 1;
  return posted;
}
