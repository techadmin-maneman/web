// Payroll's inputs from the console (docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"): each linked
// technician's visit pay from the month's statement, and a day's base pay for each national holiday a technician or
// Care member worked, sent to Frappe HR as Additional Salaries (./pay-lines.ts). Sending again replaces a month's
// figures while its slips are not approved, and takes back one come to nothing; a rise after a slip is approved goes
// with the next month as visit pay arrear, and a fall is a task for Finance (./month-pay.ts). Visits at no rate, and
// technicians Frappe does not know, are held back and named. One send of a month runs at a time (./claims.ts).

import { careTeam } from "../care/care-people.ts";
import { payStatement } from "../field/pay-statement.ts";
import { addDays, indiaDateSql, indiaInstant, weekdayOf } from "../../lib/india-time.ts";
import { nationalHolidaysIn } from "../../policy/national-holidays.ts";
import type { ExpenseProvider } from "../../providers/expense/index.ts";
import { claimed, type Claim } from "./claims.ts";
import type { PayContext } from "./employees.ts";
import { holidayPay, visitPay, type Person, type Worked, type WorkedOut } from "./month-pay.ts";
import { lastDayOf, sendLine, whoIs } from "./pay-lines.ts";
import { isStagingsGuard, tallying } from "./pay-tally.ts";
import { expensesOwed, sendExpenses } from "./reimbursements.ts";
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
  /** People not all of whose pay is settled, tried again with the next send; one more where no expenses could be read. */
  readonly refused: number;
  readonly withoutRate: readonly string[];
  readonly notInFrappe: readonly string[];
}

/** Each technician's pay at their rates, and the technicians with visits at no rate. */
async function visitPayOf(db: D1Database, month: string) {
  const totals = new Map<string, { name: string; paise: number }>();
  const withoutRate = new Set<string>();
  for (const line of await payStatement(db, month)) {
    if (line.amount === null) {
      if (line.visits > 0) withoutRate.add(line.technician);
      continue;
    }
    const total = totals.get(line.technician_id) ?? { name: line.technician, paise: 0 };
    totals.set(line.technician_id, { ...total, paise: total.paise + line.amount });
  }
  return { totals, withoutRate: [...withoutRate].sort() };
}

/** The national holidays in the month the technician checked in at a door. */
async function technicianWorked(db: D1Database, technicianId: string, holidays: readonly string[]) {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT ${indiaDateSql("c.at")} AS day FROM appointments a JOIN checkins c ON c.appointment_id = a.id
       WHERE a.technician_id = ?1 AND a.window_start >= ?2 AND a.window_start < ?3 AND a.deleted_at IS NULL`,
    )
    .bind(
      technicianId,
      indiaInstant(holidays[0] ?? "", "00:00").toISOString(),
      indiaInstant(addDays(holidays.at(-1) ?? "", 1), "00:00").toISOString(),
    )
    .all<{ day: string }>();
  return holidays.filter((day) => results.some((row) => row.day === day));
}

/** The national holidays in the month the Care member worked: not their day off, and not on leave. */
async function careWorked(db: D1Database, email: string, holidays: readonly string[]) {
  const { results: off } = await db
    .prepare("SELECT weekday FROM care_weekly_off WHERE email = ?1")
    .bind(email)
    .all<{ weekday: number }>();
  const { results: away } = await db
    .prepare("SELECT from_date, to_date FROM care_leave WHERE email = ?1 AND from_date <= ?3 AND to_date >= ?2")
    .bind(email, holidays[0] ?? "", holidays.at(-1) ?? "")
    .all<{ from_date: string; to_date: string }>();
  return holidays.filter(
    (day) =>
      !off.some((row) => row.weekday === weekdayOf(day)) &&
      !away.some((leave) => leave.from_date <= day && day <= leave.to_date),
  );
}

/**
 * Sends the month's visit pay, holiday pay and, where Zoho Expense is connected, its approved expense reports to Frappe,
 * and records the send for the Technician pay page; "busy" while another send of the month is under way.
 */
export async function sendPayrollInputs(
  context: PayContext,
  month: string,
  sender: { readonly by: string; readonly expense: ExpenseProvider | null },
): Promise<PayrollSent | "busy"> {
  return claimed(context.db, `send:${month}`, context.clock, (claim) =>
    sendMonth(context, month, { ...sender, claim }),
  );
}

async function sendMonth(
  context: PayContext,
  month: string,
  sender: { readonly by: string; readonly expense: ExpenseProvider | null; readonly claim: Claim },
): Promise<PayrollSent> {
  const { by, expense, claim } = sender;
  const { db, hr, environment, now } = context;
  const { totals, withoutRate } = await visitPayOf(db, month);
  const { results: technicians } = await db
    .prepare("SELECT id, name, hr_employee FROM technicians WHERE hr_employee IS NOT NULL ORDER BY name")
    .all<{ id: string; name: string; hr_employee: string }>();
  const linked = new Set(technicians.map((technician) => technician.id));
  const unlinked = [...totals].filter(([id]) => !linked.has(id)).map(([, total]) => total.name);
  const holidays = nationalHolidaysIn(month);
  const tally = tallying();
  // Worked out just before it is written, so a slip approved since the send began is seen.
  const pay = async (person: Person, work: () => Promise<WorkedOut>) => {
    const worked = await tally.read(person.employeeId, work);
    if (worked === "skipped") return;
    const writing = { ...context, mayWrite: await claim.keep() };
    await tally.write(person.employeeId, async () => {
      await tellFinance(db, now, worked.tell);
      let changed = 0;
      for (const line of worked.lines) changed += await sendLine(writing, person, line);
      return changed;
    });
  };
  const holidaysOf = (person: Person, days: readonly string[]): Worked => ({
    days: days.length,
    base: () => hr.baseSalary(person.employeeId, lastDayOf(month)),
  });
  // A technician whose Frappe employee is gone is no one payroll knows: named with those not in Frappe.
  const gone: string[] = [];
  for (const { id, name, hr_employee: employeeId } of technicians) {
    const known = await tally.read(employeeId, () => hr.employee(employeeId));
    if (known === "skipped") continue;
    if (known === null) {
      gone.push(name);
      continue;
    }
    const person = { named: id, name, employeeId, relievingDate: known.relievingDate };
    // Every linked technician, so a figure come to nothing takes back the line sent before it.
    await pay(person, () => visitPay(context, person, month, totals.get(id)?.paise ?? 0));
    if (holidays.length === 0) continue;
    await pay(person, async () =>
      holidayPay(context, person, month, holidaysOf(person, await technicianWorked(db, id, holidays))),
    );
  }
  const notInFrappe = [...unlinked, ...gone];
  for (const { email } of holidays.length === 0 ? [] : await careTeam(db)) {
    const employee = await tally.read(email, () => hr.employeeByEmail(email));
    if (employee === "skipped" || employee === null) continue;
    const { id: employeeId, name, relievingDate } = employee;
    // With the console's own name: staging's Test employee on the shared site may have the same e-mail.
    const person = { named: `care:${environment}:${email}`, name, employeeId, relievingDate };
    await pay(person, async () => {
      const worked = holidaysOf(person, await careWorked(db, email, holidays));
      if (!technicians.some((each) => each.hr_employee === employeeId)) {
        return holidayPay(context, person, month, worked);
      }
      // An employee has one holiday line a month: a technician's own.
      const about = `${whoIs(person)}: holiday pay for ${month} went as a technician's alone`;
      const what = "They are on Care too: add any more it owes in Frappe.";
      return { lines: [], tell: worked.days === 0 ? [] : [{ about, what }] };
    });
  }
  const owed = await (expense === null ? Promise.resolve(null) : expensesOwed(context, expense, month)).catch(
    (error: unknown) => (isStagingsGuard(error) ? null : ("unread" as const)),
  );
  if (owed !== null && owed !== "unread") await sendExpenses(context, month, owed, { claim, tally });
  const { sent, unsettled } = tally.counted();
  const refused = unsettled + (owed === "unread" ? 1 : 0);
  await db
    .prepare(
      `INSERT INTO hr_payroll_sends (month, sent_at, sent_by, lines_sent, without_rate, not_in_frappe, refused)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (month) DO UPDATE SET sent_at = ?2, sent_by = ?3, lines_sent = ?4, without_rate = ?5,
         not_in_frappe = ?6, refused = ?7`,
    )
    .bind(month, now.toISOString(), by, sent, JSON.stringify(withoutRate), JSON.stringify(notInFrappe.sort()), refused)
    .run();
  return { sent, refused, withoutRate, notInFrappe: notInFrappe.sort() };
}
