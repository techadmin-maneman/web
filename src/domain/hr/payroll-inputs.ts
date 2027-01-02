// Payroll's inputs from the console (docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"): each linked technician's
// visit pay from the month's statement, a day's base pay for each national holiday a technician or Care member worked
// (./month-owed.ts), and approved expense reports (./reimbursements.ts), sent to Frappe HR as Additional Salaries
// (./pay-lines.ts). Sending again replaces a month's figures while its slips are not approved, and takes back one come
// to nothing. Visits at no rate, and technicians Frappe does not know, are held back and named. One send of a month runs
// at a time (./claims.ts), and where its figures were agreed to first, no more than those goes.

import type { ExpenseProvider } from "../../providers/expense/index.ts";
import { claimed, type Claim } from "./claims.ts";
import type { PayContext } from "./employees.ts";
import { monthOwed, payEach, type MonthOwed, type PayPart } from "./month-owed.ts";
import { sendLine } from "./pay-lines.ts";
import { isStagingsGuard, tallying, type Agreed } from "./pay-tally.ts";
import { payrollToSend } from "./payroll-to-send.ts";
import { sendExpenses } from "./reimbursements.ts";
import { tellFinance } from "./tasks.ts";

/** A month's last send to payroll, as the Technician pay page shows it. */
export interface PayrollSendRecord {
  readonly sent_at: string;
  readonly sent_by: string;
  readonly lines_sent: number;
  readonly without_rate: string[];
  readonly not_in_frappe: string[];
  readonly refused: number;
}

/** The month's last send; null where it has not gone. */
export async function payrollSent(db: D1Database, month: string): Promise<PayrollSendRecord | null> {
  const row = await db
    .prepare(
      "SELECT sent_at, sent_by, lines_sent, without_rate, not_in_frappe, refused FROM hr_payroll_sends WHERE month = ?1",
    )
    .bind(month)
    .first<
      Omit<PayrollSendRecord, "without_rate" | "not_in_frappe"> & { without_rate: string; not_in_frappe: string }
    >();
  if (row === null) return null;
  const names = (value: string) => JSON.parse(value) as string[];
  return { ...row, without_rate: names(row.without_rate), not_in_frappe: names(row.not_in_frappe) };
}

export interface PayrollSent {
  /** Lines Frappe took new or changed. */
  readonly sent: number;
  /** How many people not all of whose pay is settled, and one more where the expenses could not be read. */
  readonly refused: number;
  /** People, each in one of the three: refused by payroll, not confirmed by it, or sent less than was agreed. */
  readonly refusedOnly: number;
  readonly unconfirmed: number;
  readonly leftOut: number;
  /** How many people could not be read, so not sent. */
  readonly unread: number;
  /** Zoho Expense, or who its reports are owed to, could not be read, so none went. */
  readonly expensesUnread: boolean;
  readonly withoutRate: readonly string[];
  readonly notInFrappe: readonly string[];
}

/** What the question showed whoever pressed Send. */
export interface AgreedFigures {
  readonly people: number;
  readonly total: number;
  readonly unread: number;
  readonly expensesUnread: boolean;
}

interface Sender {
  readonly by: string;
  readonly expense: ExpenseProvider | null;
  /** Left out by the 1st's run, which nobody is asked about. */
  readonly agreed?: AgreedFigures | undefined;
}

/**
 * Sends the month to Frappe and records the send for the Technician pay page. Nothing goes, and why is given back, where
 * another send of the month is under way ("busy"), or the month is no longer what was agreed to.
 */
export async function sendPayrollInputs(
  context: PayContext,
  month: string,
  { by, expense, agreed }: Sender,
): Promise<PayrollSent | "busy" | "pay_changed" | "pay_unread"> {
  return claimed(context.db, `send:${month}`, context.clock, async (claim) => {
    const owed = monthOwed(context, month, expense);
    if (agreed === undefined) return sendMonth(context, month, { by, owed, claim, counted: null });
    const now = await payrollToSend(context, month, owed);
    if (now.unread > agreed.unread || (now.expensesUnread && !agreed.expensesUnread)) return "pay_unread";
    if (now.total !== agreed.total || now.people !== agreed.people) return "pay_changed";
    return sendMonth(context, month, { by, owed, claim, counted: now.counted });
  });
}

async function sendMonth(
  context: PayContext,
  month: string,
  send: { readonly by: string; readonly owed: MonthOwed; readonly claim: Claim; readonly counted: Agreed | null },
): Promise<PayrollSent> {
  const { db, now } = context;
  const { by, owed, claim } = send;
  const tally = tallying(send.counted);
  // Worked out again just before it is written: a slip approved since the month was asked about is seen.
  const pay = async ({ person, kind, work }: PayPart) => {
    const who = person.employeeId;
    const worked = tally.wasRead(who, kind) ? await tally.read(who, work) : "skipped";
    if (worked === "skipped") return;
    const writing = { ...context, mayWrite: await claim.keep() };
    await tally.write(who, async () => {
      await tellFinance(db, now, worked.tell);
      if (!tally.mayGo(who, kind, worked.counted)) return 0;
      let changed = 0;
      for (const line of worked.lines) changed += await sendLine(writing, person, line);
      return changed;
    });
  };
  const { withoutRate, notInFrappe } = await payEach(context, month, owed, { tally, atOnce: 1, pay });
  const expenses = await owed.expenses().catch((error: unknown) => (isStagingsGuard(error) ? null : "unread"));
  if (expenses !== null && expenses !== "unread") await sendExpenses(context, month, expenses, { claim, tally });
  const { unsettled, ...tallied } = tally.counted();
  const expensesUnread = expenses === "unread";
  const refused = unsettled + (expensesUnread ? 1 : 0);
  await db
    .prepare(
      `INSERT INTO hr_payroll_sends (month, sent_at, sent_by, lines_sent, without_rate, not_in_frappe, refused)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (month) DO UPDATE SET sent_at = ?2, sent_by = ?3, lines_sent = ?4, without_rate = ?5,
         not_in_frappe = ?6, refused = ?7`,
    )
    .bind(month, now.toISOString(), by, tallied.sent, JSON.stringify(withoutRate), JSON.stringify(notInFrappe), refused)
    .run();
  return { ...tallied, refused, expensesUnread, withoutRate, notInFrappe };
}
