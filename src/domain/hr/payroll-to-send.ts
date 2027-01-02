// What a month's send to payroll would come to, for the question asked before it (Technician pay), worked out by the
// send's own rules (./month-owed.ts, ./reimbursements.ts) and written nowhere: whom it pays and how much, and who is left
// out of it. The send asks for it again, so a month that has moved since it was agreed to does not go.

import type { PayContext } from "./employees.ts";
import { payEach, type MonthOwed } from "./month-owed.ts";
import { payDayOf, type PaidPerson } from "./pay-lines.ts";
import { agreedKey, isStagingsGuard, tallying, type Agreed, type PayKind } from "./pay-tally.ts";
import { expensesFor } from "./reimbursements.ts";

export interface PayrollToSend {
  /** How many people the month pays, each once whatever they are paid for. */
  readonly people: number;
  /** Paise, as are the two parts of it named apart. */
  readonly total: number;
  readonly holidayPay: number;
  readonly expenses: number;
  readonly withoutRate: readonly string[];
  readonly notInFrappe: readonly string[];
  /** How many people Frappe would not read, any pay of theirs. */
  readonly unread: number;
  readonly expensesUnread: boolean;
  /** Each sum it is made of, by person and kind: the most that a send agreed to on it writes. */
  readonly counted: Agreed;
}

/** People worked out at once: each is several calls to Frappe, and a Worker holds six open. */
const AT_ONCE = 5;

export async function payrollToSend(context: PayContext, month: string, owed: MonthOwed): Promise<PayrollToSend> {
  const tally = tallying();
  const counted: Agreed = new Map();
  const paid = new Set<string>();
  const sums: Record<PayKind, number> = { "visit pay": 0, "holiday pay": 0, "Care holiday pay": 0, expenses: 0 };
  const add = async (person: PaidPerson, kind: PayKind, work: () => Promise<number>) => {
    const paise = await tally.read(person.employeeId, work);
    if (paise === "skipped") return;
    counted.set(agreedKey(person.employeeId, kind), paise);
    sums[kind] += paise;
    if (paise > 0) paid.add(person.employeeId);
  };
  const names = await payEach(context, month, owed, {
    tally,
    atOnce: AT_ONCE,
    pay: ({ person, kind, work }) => add(person, kind, async () => (await work()).counted),
  });
  const expenses = await owed.expenses().catch((error: unknown) => (isStagingsGuard(error) ? null : "unread"));
  if (expenses !== null && expenses !== "unread") {
    for (const claimant of expenses.owed.values()) {
      const { person } = claimant;
      await add(person, "expenses", async () => {
        const { paise } = await expensesFor(context, month, claimant);
        return payDayOf(person, month) === null ? 0 : paise;
      });
    }
  }
  const holidayPay = sums["holiday pay"] + sums["Care holiday pay"];
  return {
    people: paid.size,
    total: sums["visit pay"] + holidayPay + sums.expenses,
    holidayPay,
    expenses: sums.expenses,
    ...names,
    unread: tally.counted().unread,
    expensesUnread: expenses === "unread",
    counted,
  };
}
