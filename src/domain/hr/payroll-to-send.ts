// What a month's send to payroll would come to, for the question asked before it (Technician pay), worked out by the
// send's own rules (./payroll-inputs.ts, ./reimbursements.ts) and written nowhere: whom it pays and how much, and who
// is left out of it. The send asks for it again, so a month that has moved since it was agreed to does not go.

import type { ExpenseProvider } from "../../providers/expense/index.ts";
import type { HrContext } from "./employees.ts";
import { wouldGo, type PaidPerson, type PayLine } from "./pay-lines.ts";
import { isStagingsGuard, tallying } from "./pay-tally.ts";
import { holidayPayLine, monthOwed, visitPayLine, type MonthOwed } from "./payroll-inputs.ts";
import { reimbursementLine } from "./reimbursements.ts";

export interface PayrollToSend {
  /** How many people the month pays, each once whatever they are paid for. */
  readonly people: number;
  /** Paise, as are the two parts of it named apart. */
  readonly total: number;
  readonly holidayPay: number;
  readonly expenses: number;
  readonly withoutRate: readonly string[];
  readonly notInFrappe: readonly string[];
  /** How many people Frappe would not read, any line of theirs. */
  readonly unread: number;
  readonly expensesUnread: boolean;
}

/** People worked out at once: each is several calls to Frappe, and a Worker holds six open. */
const AT_ONCE = 5;

async function fewAtOnce<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  const waiting = [...items];
  const next = async (): Promise<void> => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
}

/** Adds up the lines payroll would take, and counts whom Frappe would not read. */
function adding(context: HrContext, notRead: Set<string>) {
  const { read, counted } = tallying(notRead);
  const paid = new Set<string>();
  const paise: Record<PayLine["component"], number> = {
    "Visit pay": 0,
    "Visit pay arrear": 0,
    "Holiday pay": 0,
    "Expense reimbursement": 0,
  };
  const add = async (
    person: PaidPerson,
    part: "visit pay" | "holiday pay" | "expenses",
    work: () => Promise<PayLine | null>,
  ) => {
    const line = await read(person.employeeId, part, async () => {
      const each = await work();
      return each !== null && (await wouldGo(context, person, each)) ? each : null;
    });
    if (line === "skipped" || line === null) return;
    paid.add(person.employeeId);
    paise[line.component] += Math.round(line.rupees * 100);
  };
  return { paid, paise, read, add, unread: () => counted().unread };
}

/** Each person's approved expenses; true where Zoho Expense, or whom a report is owed to, could not be read. */
async function addExpenses(
  context: HrContext,
  month: string,
  { expenses }: MonthOwed,
  sum: ReturnType<typeof adding>,
): Promise<boolean> {
  try {
    const owed = (await expenses())?.owed.values() ?? [];
    await fewAtOnce([...owed], ({ employee, reports }) =>
      sum.add({ employeeId: employee.id, name: employee.name }, "expenses", () =>
        reimbursementLine(context, employee, month, reports),
      ),
    );
    return false;
  } catch (error) {
    return !isStagingsGuard(error);
  }
}

/** `owed` holds what this reads of the month, for the send that asks (./payroll-inputs.ts) to pay the same. */
export async function payrollToSend(
  context: HrContext,
  month: string,
  expense: ExpenseProvider | null,
  owed: MonthOwed = monthOwed(context, month, expense),
): Promise<PayrollToSend> {
  const { totals, withoutRate } = await owed.visitPay();
  const technicians = await owed.technicians();
  const sum = adding(context, owed.notRead);
  const linked = new Set(technicians.map((person) => person.key));
  const notInFrappe = [...totals].filter(([id]) => !linked.has(id)).map(([, total]) => total.name);
  await fewAtOnce(technicians, async (person) => {
    const known = await sum.read(person.employeeId, "person", () => context.hr.employee(person.employeeId));
    if (known === null) notInFrappe.push(person.name);
    if (known === "skipped" || known === null) return;
    const paise = totals.get(person.key)?.paise ?? 0;
    await sum.add(person, "visit pay", async () => (await visitPayLine(context, person, month, paise)).line);
    if (!owed.hasHolidays) return;
    await sum.add(
      person,
      "holiday pay",
      async () => (await holidayPayLine(context, person, month, await owed.technicianHolidays(person))).line,
    );
  });
  await fewAtOnce(await owed.care(), async ({ email }) => {
    const person = await sum.read(email, "person", () => owed.carePerson(email));
    if (person === "skipped" || person === null) return;
    await sum.add(
      person,
      "holiday pay",
      async () => (await holidayPayLine(context, person, month, await owed.careHolidays(person, email))).line,
    );
  });
  const expensesUnread = await addExpenses(context, month, owed, sum);
  const { paise } = sum;
  return {
    people: sum.paid.size,
    total: Object.values(paise).reduce((all, each) => all + each, 0),
    holidayPay: paise["Holiday pay"],
    expenses: paise["Expense reimbursement"],
    withoutRate,
    notInFrappe: notInFrappe.sort(),
    unread: sum.unread(),
    expensesUnread,
  };
}
