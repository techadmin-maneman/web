// Payroll's inputs from the console (docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"): each linked
// technician's visit pay from the month's statement, and a day's base pay for each national holiday a technician or
// Care member worked, sent to Frappe HR as Additional Salaries (./pay-lines.ts). Sending again replaces a month's
// figures while its slips are drafts, and takes back one come to nothing; a rise after a slip is submitted goes with
// the next month as visit pay arrear, and a fall is a task for Finance. Visits at no rate, and technicians Frappe does
// not know, are held back and named. One send of a month runs at a time (./claims.ts).

import { careTeam } from "../care/care-people.ts";
import { payStatement } from "../field/pay-statement.ts";
import { addDays, indiaDateSql, indiaInstant, weekdayOf } from "../../lib/india-time.ts";
import { nationalHolidaysIn } from "../../policy/national-holidays.ts";
import type { ExpenseProvider } from "../../providers/expense/index.ts";
import { claimed } from "./claims.ts";
import type { HrContext } from "./employees.ts";
import { lastDayOf, nextMonth, writeWorkedOut, type WorkedOut } from "./pay-lines.ts";
import { isStagingsGuard, tallying } from "./pay-tally.ts";
import { collectReimbursements, expensesOwed } from "./reimbursements.ts";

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
  /** Lines and reads Frappe refused, as the month's record counts them; tried again with the next send. */
  readonly refused: number;
  /** How many people Frappe refused a line of, as it was written. */
  readonly refusedOnly: number;
  /** How many people Frappe would not read, whose lines were never tried. */
  readonly unread: number;
  /** Zoho Expense, or who its reports are owed to, could not be read, or another month's were going, so none went. */
  readonly expensesUnread: boolean;
  readonly withoutRate: readonly string[];
  readonly notInFrappe: readonly string[];
}

const rupees = (paise: number): number => Math.round(paise) / 100;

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

export interface Person {
  /** The technician's ID, or the Care member's Frappe employee: what the line's marker names. */
  readonly key: string;
  readonly name: string;
  readonly employeeId: string;
}

/**
 * The technician's visit pay: the month's own line, or once its slip is submitted, what it now stands above the
 * submitted figure as next month's arrear, none where it no longer does.
 */
export async function visitPayLine(
  { hr }: HrContext,
  person: Person,
  month: string,
  paise: number,
): Promise<WorkedOut> {
  const marker = `visit-pay:${person.key}:${month}`;
  if (!(await hr.slipSubmitted(person.employeeId, month))) {
    return { line: { component: "Visit pay", rupees: rupees(paise), month, marker }, tell: [] };
  }
  const submitted = await hr.payLine(person.employeeId, marker);
  if (submitted === null && (await hr.lineElsewhere(person.employeeId, marker))) {
    // Linked to another Frappe employee since the month was paid: its line stands on the one before, so none is arrear.
    const about = `${marker} stands on another Frappe employee than ${person.name}'s`;
    const what = `${about}: settle ${month}'s visit pay with that employee's payroll in Frappe.`;
    return { line: null, tell: [{ what, about }] };
  }
  const tell: { what: string; about: string }[] = [];
  const rise = paise - Math.round((submitted ?? 0) * 100);
  if (rise < 0) {
    const about = `${person.name}'s visit pay for ${month} fell after its payroll was submitted`;
    tell.push({ what: `${about}, by Rs ${String(rupees(-rise))}. Recover it in Frappe.`, about });
  }
  const arrear = { component: "Visit pay arrear" as const, rupees: rupees(Math.max(rise, 0)) };
  const arrearMarker = `visit-pay-arrear:${person.key}:${month}`;
  if (await hr.slipSubmitted(person.employeeId, nextMonth(month))) {
    // The next month's payroll, which paid the arrear, is approved: a change to it is settled by hand.
    const paid = (await hr.payLine(person.employeeId, arrearMarker)) ?? 0;
    if (paid !== arrear.rupees) {
      const about = `${person.name}'s visit pay arrear for ${month} changed after ${nextMonth(month)}'s payroll was approved`;
      const what = `${about}: it is now Rs ${String(arrear.rupees)}, Rs ${String(paid)} was paid. Settle it in Frappe.`;
      tell.push({ what, about });
    }
    return { line: null, tell };
  }
  return { line: { ...arrear, month: nextMonth(month), marker: arrearMarker }, tell };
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

/** A day's base pay for each holiday worked, while the month's slip is a draft; none, taken back, for none worked. */
export async function holidayPayLine(
  { hr }: HrContext,
  person: Person,
  month: string,
  { worked, base: baseOf }: { readonly worked: number; readonly base: () => Promise<number | null> },
): Promise<WorkedOut> {
  if (await hr.slipSubmitted(person.employeeId, month)) return { line: null, tell: [] };
  const marker = `holiday-pay:${person.key}:${month}`;
  if (worked === 0) return { line: { component: "Holiday pay", rupees: 0, month, marker }, tell: [] };
  const base = await baseOf();
  if (base === null) {
    const what = `${person.name} has no base salary in Frappe, so ${month}'s holiday pay was not sent.`;
    return { line: null, tell: [{ what }] };
  }
  const days = Number(lastDayOf(month).slice(8));
  const amount = Math.round(((base * 100) / days) * worked) / 100;
  return { line: { component: "Holiday pay", rupees: amount, month, marker }, tell: [] };
}

/** The technicians with a Frappe employee, by name, each as payroll knows them. */
async function linkedTechnicians(db: D1Database): Promise<Person[]> {
  const { results } = await db
    .prepare("SELECT id, name, hr_employee FROM technicians WHERE hr_employee IS NOT NULL ORDER BY name")
    .all<{ id: string; name: string; hr_employee: string }>();
  return results.map((technician) => ({
    key: technician.id,
    name: technician.name,
    employeeId: technician.hr_employee,
  }));
}

/** A Care member as payroll knows them: by their Frappe employee, never their e-mail, which a Test one may share. */
async function carePerson({ hr }: HrContext, email: string): Promise<Person | null> {
  const employee = await hr.employeeByEmail(email);
  return employee === null ? null : { key: employee.id, name: employee.name, employeeId: employee.id };
}

/**
 * What a month's pay is worked out from, each figure read once and held, a failed read with it: a send pays what its
 * check added up, whatever has moved since. Whether a slip is approved is not held, and is read before each line.
 */
export function monthOwed(context: HrContext, month: string, expense: ExpenseProvider | null) {
  const { db, hr } = context;
  const held = new Map<string, Promise<unknown>>();
  const once = <T>(what: string, read: () => Promise<T>): Promise<T> => {
    const figure = (held.get(what) as Promise<T> | undefined) ?? read();
    held.set(what, figure);
    return figure;
  };
  const holidays = nationalHolidaysIn(month);
  /** Their holidays worked, and a day's base for them. */
  const holidayPay = async (person: Person, worked: () => Promise<readonly string[]>) => ({
    worked: (await once(`worked ${person.key}`, worked)).length,
    base: () => once(`base ${person.employeeId}`, () => hr.baseSalary(person.employeeId, lastDayOf(month))),
  });
  return {
    /** The parts its check could not read (./pay-tally.ts), which the send leaves out. */
    notRead: new Set<string>(),
    hasHolidays: holidays.length > 0,
    visitPay: () => once("visit pay", () => visitPayOf(db, month)),
    technicians: () => once("technicians", () => linkedTechnicians(db)),
    /** Whoever answers clients, in a month with a national holiday, which is all payroll takes for them. */
    care: () => once("care", async () => (holidays.length === 0 ? [] : careTeam(db))),
    carePerson: (email: string) => once(`care ${email}`, () => carePerson(context, email)),
    technicianHolidays: (person: Person) => holidayPay(person, () => technicianWorked(db, person.key, holidays)),
    careHolidays: (person: Person, email: string) => holidayPay(person, () => careWorked(db, email, holidays)),
    /** Null where Zoho Expense is not connected. */
    expenses: () => once("expenses", async () => (expense === null ? null : expensesOwed(context, expense, month))),
  };
}

export type MonthOwed = ReturnType<typeof monthOwed>;

interface Sender {
  readonly by: string;
  readonly expense: ExpenseProvider | null;
}

/**
 * Sends the month's visit pay, holiday pay and, where Zoho Expense is connected, its approved expense reports to Frappe,
 * and records the send for the Technician pay page; "busy" while another send of the month is under way. `stop`, asked
 * once the month is this send's alone, gives why nothing is to go, as where it is no longer what was agreed to; what it
 * read of the month is what is sent.
 */
export async function sendPayrollInputs<Why extends string = never>(
  context: HrContext,
  month: string,
  sender: Sender,
  stop?: (owed: MonthOwed) => Promise<Why | null>,
): Promise<PayrollSent | Why | "busy"> {
  return claimed(context.db, `send:${month}`, context.now, async () => {
    const owed = monthOwed(context, month, sender.expense);
    const why = (await stop?.(owed)) ?? null;
    return why ?? sendMonth(context, month, sender.by, owed);
  });
}

async function sendMonth(context: HrContext, month: string, by: string, owed: MonthOwed): Promise<PayrollSent> {
  const { db, hr, now } = context;
  const { totals, withoutRate } = await owed.visitPay();
  const technicians = await owed.technicians();
  const linked = new Set(technicians.map((technician) => technician.key));
  const unlinked = [...totals].filter(([id]) => !linked.has(id)).map(([, total]) => total.name);
  const tally = tallying(owed.notRead);
  // Worked out just before it is written: a slip approved since the month was asked about is seen.
  const pay = async (person: Person, part: "visit pay" | "holiday pay", work: () => Promise<WorkedOut>) => {
    const worked = await tally.read(person.employeeId, part, work);
    if (worked !== "skipped") await tally.write(person.employeeId, () => writeWorkedOut(context, person, worked));
  };
  // A technician whose Frappe employee is gone is no one payroll knows: named with those not in Frappe.
  const gone: string[] = [];
  for (const person of technicians) {
    const known = await tally.read(person.employeeId, "person", () => hr.employee(person.employeeId));
    if (known === "skipped") continue;
    if (known === null) {
      gone.push(person.name);
      continue;
    }
    // Every linked technician, so a figure come to nothing takes back the line sent before it.
    await pay(person, "visit pay", () => visitPayLine(context, person, month, totals.get(person.key)?.paise ?? 0));
    if (!owed.hasHolidays) continue;
    await pay(person, "holiday pay", async () =>
      holidayPayLine(context, person, month, await owed.technicianHolidays(person)),
    );
  }
  for (const { email } of await owed.care()) {
    const person = await tally.read(email, "person", () => owed.carePerson(email));
    if (person === "skipped" || person === null) continue;
    await pay(person, "holiday pay", async () =>
      holidayPayLine(context, person, month, await owed.careHolidays(person, email)),
    );
  }
  let expensesUnread = false;
  try {
    const expenses = await owed.expenses();
    if (expenses !== null) expensesUnread = !(await collectReimbursements(context, month, expenses, tally));
  } catch (error) {
    expensesUnread = !isStagingsGuard(error);
  }
  const tallied = tally.counted();
  // Expenses not read are one refusal in the record, as a person's lines are.
  const counts = { ...tallied, refused: tallied.refused + (expensesUnread ? 1 : 0) };
  const notInFrappe = [...unlinked, ...gone].sort();
  await db
    .prepare(
      `INSERT INTO hr_payroll_sends (month, sent_at, sent_by, lines_sent, without_rate, not_in_frappe, refused)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (month) DO UPDATE SET sent_at = ?2, sent_by = ?3, lines_sent = ?4, without_rate = ?5,
         not_in_frappe = ?6, refused = ?7`,
    )
    .bind(
      month,
      now.toISOString(),
      by,
      counts.sent,
      JSON.stringify(withoutRate),
      JSON.stringify(notInFrappe),
      counts.refused,
    )
    .run();
  return { ...counts, expensesUnread, withoutRate, notInFrappe };
}
