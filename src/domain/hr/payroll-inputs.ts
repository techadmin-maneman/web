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
import { HrRefused } from "../../providers/hr/index.ts";
import { claimed } from "./claims.ts";
import type { HrContext, PayContext } from "./employees.ts";
import { counted, lastDayOf, nextMonth, sendLine } from "./pay-lines.ts";
import { collectReimbursements } from "./reimbursements.ts";
import { taskOnce } from "./tasks.ts";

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
  /** People whose lines Frappe refused; tried again with the next send. */
  readonly refused: number;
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

interface Person {
  /** The technician's ID, or the Care member's Frappe employee: what the line's marker names. */
  readonly key: string;
  readonly name: string;
  readonly employeeId: string;
}

/**
 * Sends the technician's visit pay: the month's own line, or once its slip is submitted, what it now stands above the
 * submitted figure as next month's arrear, none where it no longer does.
 */
async function sendVisitPay(context: HrContext, person: Person, month: string, paise: number): Promise<number> {
  const { hr } = context;
  const marker = `visit-pay:${person.key}:${month}`;
  if (!(await hr.slipSubmitted(person.employeeId, month))) {
    return counted(await sendLine(context, person, { component: "Visit pay", rupees: rupees(paise), month, marker }));
  }
  const submitted = await hr.payLine(person.employeeId, marker);
  if (submitted === null && (await hr.lineElsewhere(person.employeeId, marker))) {
    // Linked to another Frappe employee since the month was paid: its line stands on the one before, so none is arrear.
    const about = `${marker} stands on another Frappe employee than ${person.name}'s`;
    const what = `${about}: settle ${month}'s visit pay with that employee's payroll in Frappe.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
    return 0;
  }
  const rise = paise - Math.round((submitted ?? 0) * 100);
  if (rise < 0) {
    const about = `${person.name}'s visit pay for ${month} fell after its payroll was submitted`;
    const what = `${about}, by Rs ${String(rupees(-rise))}. Recover it in Frappe.`;
    await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
  }
  const arrear = { component: "Visit pay arrear" as const, rupees: rupees(Math.max(rise, 0)) };
  const arrearMarker = `visit-pay-arrear:${person.key}:${month}`;
  if (await hr.slipSubmitted(person.employeeId, nextMonth(month))) {
    // The next month's payroll, which paid the arrear, is approved: a change to it is settled by hand.
    const paid = (await hr.payLine(person.employeeId, arrearMarker)) ?? 0;
    if (paid !== arrear.rupees) {
      const about = `${person.name}'s visit pay arrear for ${month} changed after ${nextMonth(month)}'s payroll was approved`;
      const what = `${about}: it is now Rs ${String(arrear.rupees)}, Rs ${String(paid)} was paid. Settle it in Frappe.`;
      await taskOnce(context.db, context.now, { what, city: null, about, department: "finance" });
    }
    return 0;
  }
  return counted(await sendLine(context, person, { ...arrear, month: nextMonth(month), marker: arrearMarker }));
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
async function sendHolidayPay(context: HrContext, person: Person, month: string, worked: number): Promise<number> {
  const { hr } = context;
  if (await hr.slipSubmitted(person.employeeId, month)) return 0;
  const marker = `holiday-pay:${person.key}:${month}`;
  if (worked === 0)
    return counted(await sendLine(context, person, { component: "Holiday pay", rupees: 0, month, marker }));
  const base = await hr.baseSalary(person.employeeId, lastDayOf(month));
  if (base === null) {
    const what = `${person.name} has no base salary in Frappe, so ${month}'s holiday pay was not sent.`;
    await taskOnce(context.db, context.now, { what, city: null, department: "finance" });
    return 0;
  }
  const days = Number(lastDayOf(month).slice(8));
  const amount = Math.round(((base * 100) / days) * worked) / 100;
  return counted(await sendLine(context, person, { component: "Holiday pay", rupees: amount, month, marker }));
}

/** The person's Frappe employee, null where Frappe has none; "skipped" where it refused, counted as `each` counts. */
async function knownEmployee<T>(tally: { refused: number }, read: () => Promise<T>): Promise<T | "skipped"> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof HrRefused && error.reason === "not_test")) tally.refused += 1;
    return "skipped";
  }
}

/** Runs `send` for one person: a refusal is counted and the rest go on; staging's guard is no refusal. */
async function each(tally: { sent: number; refused: number }, send: () => Promise<number>) {
  try {
    tally.sent += await send();
  } catch (error) {
    if (!(error instanceof HrRefused && error.reason === "not_test")) tally.refused += 1;
  }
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
  return claimed(context.db, `send:${month}`, context.clock, () => sendMonth(context, month, sender));
}

async function sendMonth(
  context: HrContext,
  month: string,
  sender: { readonly by: string; readonly expense: ExpenseProvider | null },
): Promise<PayrollSent> {
  const { by, expense } = sender;
  const { db, hr, now } = context;
  const { totals, withoutRate } = await visitPayOf(db, month);
  const { results: technicians } = await db
    .prepare("SELECT id, name, hr_employee FROM technicians WHERE hr_employee IS NOT NULL ORDER BY name")
    .all<{ id: string; name: string; hr_employee: string }>();
  const linked = new Set(technicians.map((technician) => technician.id));
  const unlinked = [...totals].filter(([id]) => !linked.has(id)).map(([, total]) => total.name);
  const holidays = nationalHolidaysIn(month);
  const tally = { sent: 0, refused: 0 };
  // A technician whose Frappe employee is gone is no one payroll knows: named with those not in Frappe.
  const gone: string[] = [];
  for (const technician of technicians) {
    const person = { key: technician.id, name: technician.name, employeeId: technician.hr_employee };
    const known = await knownEmployee(tally, () => hr.employee(technician.hr_employee));
    if (known === "skipped") continue;
    if (known === null) {
      gone.push(technician.name);
      continue;
    }
    // Every linked technician, so a figure come to nothing takes back the line sent before it.
    await each(tally, () => sendVisitPay(context, person, month, totals.get(technician.id)?.paise ?? 0));
    if (holidays.length === 0) continue;
    await each(tally, async () =>
      sendHolidayPay(context, person, month, (await technicianWorked(db, technician.id, holidays)).length),
    );
  }
  const notInFrappe = [...unlinked, ...gone];
  for (const member of holidays.length === 0 ? [] : await careTeam(db)) {
    await each(tally, async () => {
      const employee = await hr.employeeByEmail(member.email);
      if (employee === null) return 0;
      // Keyed by their Frappe employee, never their e-mail, which a Test employee on the shared site may share.
      const person = { key: employee.id, name: employee.name, employeeId: employee.id };
      return sendHolidayPay(context, person, month, (await careWorked(db, member.email, holidays)).length);
    });
  }
  if (expense !== null) {
    await each(tally, async () => {
      const reimbursed = await collectReimbursements(context, expense, month);
      tally.refused += reimbursed.refused;
      return reimbursed.sent;
    });
  }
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
      tally.sent,
      JSON.stringify(withoutRate),
      JSON.stringify(notInFrappe.sort()),
      tally.refused,
    )
    .run();
  return { ...tally, withoutRate, notInFrappe: notInFrappe.sort() };
}
