// What a month's send to payroll would come to, for the question asked before it (Technician pay), worked out by the
// send's own rules (./payroll-inputs.ts, ./reimbursements.ts) and written nowhere: whom it pays and how much, and who
// is left out of it. The send asks for it again, so a month that has moved since it was agreed to does not go.

import { careTeam } from "../care/care-people.ts";
import { nationalHolidaysIn } from "../../policy/national-holidays.ts";
import type { ExpenseProvider } from "../../providers/expense/index.ts";
import type { HrContext } from "./employees.ts";
import { wouldGo, type PaidPerson, type PayLine } from "./pay-lines.ts";
import {
  carePerson,
  careWorked,
  holidayPayLine,
  isStagingsGuard,
  linkedTechnicians,
  technicianWorked,
  visitPayLine,
  visitPayOf,
  type Person,
} from "./payroll-inputs.ts";
import { expensesOwed, reimbursementLine } from "./reimbursements.ts";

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
function adding(context: HrContext) {
  const paid = new Set<string>();
  const unread = new Set<string>();
  const paise: Record<PayLine["component"], number> = {
    "Visit pay": 0,
    "Visit pay arrear": 0,
    "Holiday pay": 0,
    "Expense reimbursement": 0,
  };
  /** One person's part, on its own: one Frappe would not read leaves the rest standing. */
  const read = async (who: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      if (!isStagingsGuard(error)) unread.add(who);
    }
  };
  const add = (person: PaidPerson, work: () => Promise<PayLine | null>) =>
    read(person.employeeId, async () => {
      const line = await work();
      if (line === null || !(await wouldGo(context, person, line))) return;
      paid.add(person.employeeId);
      paise[line.component] += Math.round(line.rupees * 100);
    });
  return { paid, unread, paise, read, add };
}

/** Each person's approved expenses; true where Zoho Expense, or whom a report is owed to, could not be read. */
async function addExpenses(
  context: HrContext,
  sum: ReturnType<typeof adding>,
  { expense, month }: { readonly expense: ExpenseProvider; readonly month: string },
): Promise<boolean> {
  try {
    const { owed } = await expensesOwed(context, expense, month);
    await fewAtOnce([...owed.values()], ({ employee, reports }) =>
      sum.add({ employeeId: employee.id, name: employee.name }, () =>
        reimbursementLine(context, employee, month, reports),
      ),
    );
    return false;
  } catch (error) {
    return !isStagingsGuard(error);
  }
}

export async function payrollToSend(
  context: HrContext,
  month: string,
  expense: ExpenseProvider | null,
): Promise<PayrollToSend> {
  const { db, hr } = context;
  const { totals, withoutRate } = await visitPayOf(db, month);
  const technicians = await linkedTechnicians(db);
  const holidays = nationalHolidaysIn(month);
  const sum = adding(context);
  const linked = new Set(technicians.map((person) => person.key));
  const notInFrappe = [...totals].filter(([id]) => !linked.has(id)).map(([, total]) => total.name);
  const addHoliday = (person: Person, worked: () => Promise<readonly string[]>) =>
    sum.add(person, async () => (await holidayPayLine(context, person, month, (await worked()).length)).line);
  await fewAtOnce(technicians, (person) =>
    sum.read(person.employeeId, async () => {
      if ((await hr.employee(person.employeeId)) === null) {
        notInFrappe.push(person.name);
        return;
      }
      const owed = totals.get(person.key)?.paise ?? 0;
      await sum.add(person, async () => (await visitPayLine(context, person, month, owed)).line);
      if (holidays.length > 0) await addHoliday(person, () => technicianWorked(db, person.key, holidays));
    }),
  );
  await fewAtOnce(holidays.length === 0 ? [] : await careTeam(db), ({ email }) =>
    sum.read(email, async () => {
      const person = await carePerson(context, email);
      if (person !== null) await addHoliday(person, () => careWorked(db, email, holidays));
    }),
  );
  const expensesUnread = expense !== null && (await addExpenses(context, sum, { expense, month }));
  const { paise } = sum;
  return {
    people: sum.paid.size,
    total: Object.values(paise).reduce((all, each) => all + each, 0),
    holidayPay: paise["Holiday pay"],
    expenses: paise["Expense reimbursement"],
    withoutRate,
    notInFrappe: notInFrappe.sort(),
    unread: sum.unread.size,
    expensesUnread,
  };
}
