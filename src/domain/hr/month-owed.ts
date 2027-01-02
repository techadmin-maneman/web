// What a month's pay comes to for each person (docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"): visit pay from
// the month's statement, and a day's base pay for each national holiday a technician or Care member worked. Worked out
// from what payroll's own payslips say, and written nowhere: the question before a send adds it up
// (./payroll-to-send.ts), and the send works it out again for each line just before writing it (./payroll-inputs.ts).

import { careTeam } from "../care/care-people.ts";
import { payStatement } from "../field/pay-statement.ts";
import { addDays, indiaDateSql, indiaInstant, weekdayOf } from "../../lib/india-time.ts";
import { nationalHolidaysIn } from "../../policy/national-holidays.ts";
import type { ExpenseProvider } from "../../providers/expense/index.ts";
import type { HrContext } from "./employees.ts";
import {
  lastDayOf,
  nextMonth,
  notTaken,
  payDayOf,
  rupeesOf,
  whoIs,
  type PaidPerson,
  type PayLine,
} from "./pay-lines.ts";
import type { PayKind, Tally } from "./pay-tally.ts";
import { expensesOwed } from "./reimbursements.ts";
import type { Tell } from "./tasks.ts";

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

export interface Person extends PaidPerson {
  /** What the line's marker names: the technician's ID, or the Care member's e-mail, and the console it is from. */
  readonly key: string;
}

/** One kind of pay as it stands: what the month pays of it, the lines to write in turn, and what Finance is told. */
export interface WorkedOut {
  readonly counted: number;
  readonly lines: readonly PayLine[];
  readonly tell: readonly Tell[];
}

const paiseOf = (rupees: number | null): number => Math.round((rupees ?? 0) * 100);

/**
 * The technician's visit pay. Until the month's slip is approved, its own line: what is owed, less any arrear already
 * out for it. Once it is, what is owed above what the slip pays goes as the next month's arrear, none where it pays all.
 */
export async function visitPay({ hr }: HrContext, person: Person, month: string, owed: number): Promise<WorkedOut> {
  const { employeeId } = person;
  const next = nextMonth(month);
  const own = { component: "Visit pay", paise: owed, month, marker: `visit-pay:${person.key}:${month}` } as const;
  const arrear = {
    component: "Visit pay arrear",
    paise: 0,
    month: next,
    marker: `visit-pay-arrear:${person.key}:${month}`,
  } as const;
  for (const line of [own, arrear]) {
    if (await hr.lineElsewhere(employeeId, line.marker)) {
      return { counted: 0, lines: [], tell: [notTaken(person, line, "elsewhere")] };
    }
  }
  const slip = await hr.slip(employeeId, month);
  const nextSlip = await hr.slip(employeeId, next);
  // An approved slip has paid what it carries; until then the line that stands is what will be.
  const out =
    nextSlip?.approved === true
      ? (nextSlip.earnings[arrear.component] ?? 0)
      : paiseOf(await hr.payLine(employeeId, arrear.marker));
  const about = `${whoIs(person)}: visit pay for ${month}`;
  const fell = (by: number): Tell => ({
    about: `${about} fell after its payroll was approved`,
    what: `Recover ${rupeesOf(by)} in Frappe.`,
  });
  if (slip?.approved !== true) {
    const counted = payDayOf(person, month) === null ? 0 : owed;
    if (nextSlip?.approved === true) {
      const lines = [{ ...own, paise: Math.max(owed - out, 0) }];
      return { counted, lines, tell: out > owed ? [fell(out - owed)] : [] };
    }
    // With none out a draft an earlier send left is cleared, which would pay beside the month's own line.
    const lines = out === 0 || out > owed ? [arrear, own] : [{ ...own, paise: owed - out }];
    return { counted, lines, tell: [] };
  }
  const paid = slip.earnings[own.component] ?? 0;
  const due = Math.max(owed - paid, 0);
  const tell = owed < paid ? [fell(paid - owed)] : [];
  if (nextSlip?.approved === true) {
    if (out === due) return { counted: 0, lines: [], tell };
    const what = `It should be ${rupeesOf(due)}, and ${rupeesOf(out)} was paid. Settle it in Frappe.`;
    return {
      counted: 0,
      lines: [],
      tell: [...tell, { about: `${about}: its arrear changed after it was paid`, what }],
    };
  }
  const isGone = payDayOf(person, next) === null;
  // A line the slip does not carry would be paid beside the arrear, were the slip made again.
  const isStale = due > 0 && paiseOf(await hr.payLine(employeeId, own.marker)) !== paid;
  if (due > 0 && !isGone) {
    const what = `If that payslip is cancelled, send ${month} again before the new one is approved.`;
    tell.push({ about: `${about}: an arrear goes with ${next}, as its payslip is approved`, what });
  }
  return {
    counted: isGone ? 0 : due,
    lines: [...(isStale ? [{ ...own, paise: 0 }] : []), { ...arrear, paise: due }],
    tell,
  };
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

interface Worked {
  readonly days: number;
  /** Their base salary in force on the month's last day, in rupees. */
  readonly base: () => Promise<number | null>;
}

/** A day's base pay for each holiday worked, until the month's slip is approved; it has no arrear. */
export async function holidayPay(
  { hr }: HrContext,
  person: Person,
  month: string,
  { days, base: baseOf }: Worked,
): Promise<WorkedOut> {
  const line = { component: "Holiday pay", month, marker: `holiday-pay:${person.key}:${month}` } as const;
  const none = { counted: 0, lines: [] };
  const about = `${whoIs(person)}: holiday pay for ${month}`;
  if (await hr.lineElsewhere(person.employeeId, line.marker)) {
    return { ...none, tell: [notTaken(person, { ...line, paise: 0 }, "elsewhere")] };
  }
  const slip = await hr.slip(person.employeeId, month);
  const base = days === 0 ? 0 : await baseOf();
  if (base === null) {
    return {
      ...none,
      tell: [{ about: `${about}: no base salary in Frappe, so none was sent`, what: "Add it there." }],
    };
  }
  const paise = Math.round(((base * 100) / Number(lastDayOf(month).slice(8))) * days);
  if (slip?.approved !== true) {
    return { counted: payDayOf(person, month) === null ? 0 : paise, lines: [{ ...line, paise }], tell: [] };
  }
  const paid = slip.earnings[line.component] ?? 0;
  if (paid === paise) return { ...none, tell: [] };
  const what = `It should be ${rupeesOf(paise)}, and it pays ${rupeesOf(paid)}. Settle it in Frappe.`;
  return { ...none, tell: [{ about: `${about}: its approved payslip has another sum`, what }] };
}

/**
 * What a month's pay is worked out from, each figure read once and held, a failed read with it: a send pays what its
 * check added up, whatever has moved since. What payroll holds is never held, and is read before each line.
 */
export function monthOwed(context: HrContext, month: string, expense: ExpenseProvider | null) {
  const { db, hr, environment } = context;
  const held = new Map<string, Promise<unknown>>();
  const once = <T>(what: string, read: () => Promise<T>): Promise<T> => {
    const figure = (held.get(what) as Promise<T> | undefined) ?? read();
    held.set(what, figure);
    return figure;
  };
  const holidays = nationalHolidaysIn(month);
  const worked = async (person: Person, read: () => Promise<readonly string[]>): Promise<Worked> => ({
    days: (await once(`worked ${person.key}`, read)).length,
    base: () => once(`base ${person.employeeId}`, () => hr.baseSalary(person.employeeId, lastDayOf(month))),
  });
  return {
    hasHolidays: holidays.length > 0,
    visitPay: () => once("visit pay", () => visitPayOf(db, month)),
    /** The technicians with a Frappe employee, by name. */
    technicians: () =>
      once("technicians", async () => {
        const { results } = await db
          .prepare("SELECT id, name, hr_employee FROM technicians WHERE hr_employee IS NOT NULL ORDER BY name")
          .all<{ id: string; name: string; hr_employee: string }>();
        return results.map(({ id, name, hr_employee: employeeId }) => ({ key: id, name, employeeId }));
      }),
    /** The technician as payroll knows them; null where Frappe has their employee no more. */
    technician: (each: Omit<Person, "relievingDate">) =>
      once(`technician ${each.key}`, async (): Promise<Person | null> => {
        const employee = await hr.employee(each.employeeId);
        return employee === null ? null : { ...each, relievingDate: employee.relievingDate };
      }),
    /** Whoever answers clients, in a month with a national holiday, which is all payroll takes for them. */
    care: () => once("care", async () => (holidays.length === 0 ? [] : careTeam(db))),
    carePerson: (email: string) =>
      once(`care ${email}`, async (): Promise<Person | null> => {
        const employee = await hr.employeeByEmail(email);
        if (employee === null) return null;
        const { id: employeeId, name, relievingDate } = employee;
        // With the console's own name: staging's Test employee on the shared site may have the same e-mail.
        return { key: `care:${environment}:${email}`, employeeId, name, relievingDate };
      }),
    technicianHolidays: (person: Person) => worked(person, () => technicianWorked(db, person.key, holidays)),
    careHolidays: (person: Person, email: string) => worked(person, () => careWorked(db, email, holidays)),
    /** Null where Zoho Expense is not connected. */
    expenses: () => once("expenses", async () => (expense === null ? null : expensesOwed(context, expense, month))),
  };
}

export type MonthOwed = ReturnType<typeof monthOwed>;

/** One kind of pay of one person, to be worked out. */
export interface PayPart {
  readonly person: Person;
  readonly kind: PayKind;
  readonly work: () => Promise<WorkedOut>;
}

async function fewAtOnce<T>(items: readonly T[], atOnce: number, work: (item: T) => Promise<void>): Promise<void> {
  const waiting = [...items];
  const next = async (): Promise<void> => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: atOnce }, next));
}

/** Gives `pay` each person's visit pay and holiday pay in turn, and says who is held back: no rate, or not in Frappe. */
export async function payEach(
  context: HrContext,
  month: string,
  owed: MonthOwed,
  { tally, atOnce, pay }: { tally: Tally; atOnce: number; pay: (part: PayPart) => Promise<void> },
): Promise<{ withoutRate: string[]; notInFrappe: string[] }> {
  const { totals, withoutRate } = await owed.visitPay();
  const technicians = await owed.technicians();
  const linked = new Set(technicians.map((each) => each.key));
  const notInFrappe = [...totals].filter(([id]) => !linked.has(id)).map(([, total]) => total.name);
  await fewAtOnce(technicians, atOnce, async (each) => {
    const person = await tally.read(each.employeeId, () => owed.technician(each));
    if (person === null) notInFrappe.push(each.name);
    if (person === "skipped" || person === null) return;
    // Every linked technician, so a sum come to nothing takes back the line sent before it.
    const total = totals.get(each.key)?.paise ?? 0;
    await pay({ person, kind: "visit pay", work: () => visitPay(context, person, month, total) });
    if (!owed.hasHolidays) return;
    const work = async () => holidayPay(context, person, month, await owed.technicianHolidays(person));
    await pay({ person, kind: "holiday pay", work });
  });
  await fewAtOnce(await owed.care(), atOnce, async ({ email }) => {
    const person = await tally.read(email, () => owed.carePerson(email));
    if (person === "skipped" || person === null) return;
    const isTechnician = technicians.some((each) => each.employeeId === person.employeeId);
    const work = async (): Promise<WorkedOut> => {
      const worked = await owed.careHolidays(person, email);
      if (!isTechnician) return holidayPay(context, person, month, worked);
      // An employee has one holiday line a month: a technician's own.
      const about = `${whoIs(person)}: holiday pay for ${month} went as a technician's alone`;
      const tell = worked.days === 0 ? [] : [{ about, what: "They are on Care too: add any more it owes in Frappe." }];
      return { counted: 0, lines: [], tell };
    };
    await pay({ person, kind: "Care holiday pay", work });
  });
  return { withoutRate, notInFrappe: notInFrappe.sort() };
}
