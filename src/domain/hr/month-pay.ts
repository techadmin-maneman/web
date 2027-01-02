// What a person's visit pay and holiday pay come to in a month's payroll (docs/hr/frappe-hr-design.md, "Visit pay and
// holiday pay"), worked out from what payroll's own payslips say, and written nowhere: the send writes the lines
// (./payroll-inputs.ts).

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
import type { Tell } from "./tasks.ts";

export interface Person extends PaidPerson {
  /** What the line's marker names: the technician's ID, or the Care member's e-mail, and the console it is from. */
  readonly named: string;
}

/** One kind of pay as it stands: the lines to write in turn, and what Finance is told. */
export interface WorkedOut {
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
  const own = { component: "Visit pay", paise: owed, month, marker: `visit-pay:${person.named}:${month}` } as const;
  const arrear = {
    component: "Visit pay arrear",
    paise: 0,
    month: next,
    marker: `visit-pay-arrear:${person.named}:${month}`,
  } as const;
  for (const line of [own, arrear]) {
    if (await hr.lineElsewhere(employeeId, line.marker)) {
      return { lines: [], tell: [notTaken(person, line, "elsewhere")] };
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
    if (nextSlip?.approved === true) {
      const lines = [{ ...own, paise: Math.max(owed - out, 0) }];
      return { lines, tell: out > owed ? [fell(out - owed)] : [] };
    }
    // With none out a draft an earlier send left is cleared, which would pay beside the month's own line.
    const lines = out === 0 || out > owed ? [arrear, own] : [{ ...own, paise: owed - out }];
    return { lines, tell: [] };
  }
  const paid = slip.earnings[own.component] ?? 0;
  const due = Math.max(owed - paid, 0);
  const tell = owed < paid ? [fell(paid - owed)] : [];
  if (nextSlip?.approved === true) {
    if (out === due) return { lines: [], tell };
    const what = `It should be ${rupeesOf(due)}, and ${rupeesOf(out)} was paid. Settle it in Frappe.`;
    return {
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
    lines: [...(isStale ? [{ ...own, paise: 0 }] : []), { ...arrear, paise: due }],
    tell,
  };
}

export interface Worked {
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
  const line = { component: "Holiday pay", month, marker: `holiday-pay:${person.named}:${month}` } as const;
  const none = { lines: [] };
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
    return { lines: [{ ...line, paise }], tell: [] };
  }
  const paid = slip.earnings[line.component] ?? 0;
  if (paid === paise) return { ...none, tell: [] };
  const what = `It should be ${rupeesOf(paise)}, and it pays ${rupeesOf(paid)}. Settle it in Frappe.`;
  return { ...none, tell: [{ about: `${about}: its approved payslip has another sum`, what }] };
}
