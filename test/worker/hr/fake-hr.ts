// A Frappe HR site in memory, for the sync's tests (src/domain/hr): employees and leave applications it holds, each
// call it was asked, balances and day counts it answers, and a failure it can be told to give.

import {
  HrRefused,
  type HrCheckin,
  type HrEmployee,
  type HrPayLine,
  type HrPayroll,
  type HrPayrollPayment,
  type HrPayslip,
  type HrLeave,
  type HrProvider,
  type NewHrLeave,
} from "../../../src/providers/hr/index.ts";

export interface FakeHr extends HrProvider {
  readonly employees: Map<string, HrEmployee>;
  readonly applications: Map<string, HrLeave & { readonly submitted: NewHrLeave; readonly draft?: boolean }>;
  readonly calls: { readonly method: string; readonly args: readonly unknown[] }[];
  /** What is left of each kind, per employee; 10 of each where not set. */
  readonly left: Map<string, number>;
  /** Each employee's allocations of a kind ("HR-EMP-00002:casual"), each holding `left`; one without end where unset. */
  readonly allocations: Map<string, readonly { readonly from: string; readonly to: string }[]>;
  /** Days that are weekly offs or holidays for everyone, which leave over them does not count. */
  readonly daysOff: Set<string>;
  /** Each employee's Zoho Expense user, as their Frappe record names it: a user ID or an e-mail. */
  readonly expenseUsers: Map<string, string>;
  /** The check-ins and check-outs it holds, by the console's marker. */
  readonly checkins: Map<string, HrCheckin>;
  /** The pay lines standing, by the console's marker. */
  readonly payLines: Map<string, HrPayLine>;
  /** Each employee's submitted payslips, the latest first. */
  readonly payslips: Map<string, HrPayslip[]>;
  /** Payroll Entries by name, each payslip's Payroll Entry, and the Bank Entries paying them. */
  readonly payrolls: Map<string, HrPayroll>;
  readonly slipEntries: Map<string, string>;
  readonly payments: Map<string, HrPayrollPayment>;
  /** Each employee's base salary, in rupees; none where not set. */
  readonly bases: Map<string, number>;
  /** "HR-EMP-00002:2026-11" for each slip submitted. */
  readonly submitted: MadeSlips;
  /** "HR-EMP-00002:2026-11" for each slip HR has drafted and not approved. */
  readonly drafted: MadeSlips;
  /** The next calls of this method fail so, in turn; null lets that call through. */
  failNext(method: keyof HrProvider, error: HrRefused | null): void;
  /** Runs `work` when this method is next called, before Frappe answers: something done meanwhile in the console. */
  during(method: keyof HrProvider, work: () => Promise<unknown>): void;
  /** An application HR entered and approved in Frappe itself; its name. */
  enter(leave: NewHrLeave): string;
}

export function anEmployee(overrides: Partial<HrEmployee> = {}): HrEmployee {
  return {
    id: "HR-EMP-00002",
    name: "Karan Tester",
    mobile: "9810000101",
    branch: "Gurgaon",
    role: "technician",
    technicianId: null,
    email: null,
    active: true,
    relievingDate: null,
    test: true,
    modified: "2026-09-21 12:00:00.000000",
    ...overrides,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY_MS) days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}

/** Payslips by "HR-EMP-00002:2026-11", each keeping what the month's lines came to as it was made. */
class MadeSlips extends Set<string> {
  readonly earnings = new Map<string, Record<string, number>>();
  readonly #lines: ReadonlyMap<string, HrPayLine>;

  constructor(lines: ReadonlyMap<string, HrPayLine>) {
    super();
    this.#lines = lines;
  }

  override add(slip: string): this {
    const made: Record<string, number> = {};
    for (const line of this.#lines.values()) {
      if (`${line.employeeId}:${line.payrollDate.slice(0, 7)}` !== slip) continue;
      made[line.component] = (made[line.component] ?? 0) + Math.round(line.amount * 100);
    }
    this.earnings.set(slip, made);
    return super.add(slip);
  }

  /** One that pays what is given, whatever the lines are. */
  approve(slip: string, earnings: Record<string, number>): void {
    this.earnings.set(slip, earnings);
    super.add(slip);
  }

  override delete(slip: string): boolean {
    this.earnings.delete(slip);
    return super.delete(slip);
  }
}

export function fakeHr(): FakeHr {
  const employees = new Map<string, HrEmployee>();
  const applications: FakeHr["applications"] = new Map();
  const calls: FakeHr["calls"] = [];
  const left = new Map<string, number>();
  const allocations: FakeHr["allocations"] = new Map();
  const daysOff = new Set<string>();
  const checkins = new Map<string, HrCheckin>();
  const expenseUsers = new Map<string, string>();
  const payLines = new Map<string, HrPayLine>();
  const bases = new Map<string, number>();
  const payrolls = new Map<string, HrPayroll>();
  const payslips = new Map<string, HrPayslip[]>();
  const slipEntries = new Map<string, string>();
  const payments = new Map<string, HrPayrollPayment>();
  const submitted = new MadeSlips(payLines);
  const drafted = new MadeSlips(payLines);
  const failures = new Map<string, (HrRefused | null)[]>();
  const meanwhile = new Map<string, (() => Promise<unknown>)[]>();
  let made = 0;

  /** Records the call, and throws the failure set for it; awaited, as Frappe's answer would be. */
  async function record(method: keyof HrProvider, args: unknown[]): Promise<void> {
    calls.push({ method, args });
    await meanwhile.get(method)?.shift()?.();
    const failure = failures.get(method)?.shift();
    await Promise.resolve();
    if (failure !== undefined && failure !== null) throw failure;
  }
  const countDays = (leave: NewHrLeave) =>
    daysBetween(leave.from, leave.to).filter((day) => !daysOff.has(day)).length - (leave.halfDayOn === null ? 0 : 0.5);

  return {
    employees,
    applications,
    calls,
    left,
    allocations,
    daysOff,
    checkins,
    expenseUsers,
    payLines,
    bases,
    payrolls,
    payslips,
    slipEntries,
    payments,
    submitted,
    drafted,
    failNext(method, error) {
      failures.set(method, [...(failures.get(method) ?? []), error]);
    },
    during(method, work) {
      meanwhile.set(method, [...(meanwhile.get(method) ?? []), work]);
    },
    enter(leave) {
      made += 1;
      const id = `HR-LAP-2026-${String(made).padStart(5, "0")}`;
      applications.set(id, {
        ...leave,
        id,
        cancelled: false,
        byIntegration: false,
        cancelledByUs: false,
        marker: null,
        modified: `2026-09-21 12:00:${String(made).padStart(2, "0")}.000000`,
        submitted: leave,
      });
      return id;
    },
    async employee(id) {
      await record("employee", [id]);
      return employees.get(id) ?? null;
    },
    async employeeByEmail(email) {
      await record("employeeByEmail", [email]);
      return [...employees.values()].find((e) => e.email === email) ?? null;
    },
    async employeeByExpenseUser(user) {
      await record("employeeByExpenseUser", [user]);
      return (
        [...employees.values()].find(
          (e) => expenseUsers.get(e.id) === user.id || (user.email !== null && expenseUsers.get(e.id) === user.email),
        ) ?? null
      );
    },
    async employeesChangedSince(since) {
      await record("employeesChangedSince", [since]);
      return [...employees.values()]
        .filter((e) => e.modified > since)
        .sort((a, b) => a.modified.localeCompare(b.modified));
    },
    async linkTechnician(employeeId, technicianId) {
      await record("linkTechnician", [employeeId, technicianId]);
      const employee = employees.get(employeeId);
      if (employee !== undefined) employees.set(employeeId, { ...employee, technicianId });
    },
    async leave(id) {
      await record("leave", [id]);
      return applications.get(id) ?? null;
    },
    async leaveOn(employeeId, from, to) {
      await record("leaveOn", [employeeId, from, to]);
      return [...applications.values()].filter(
        (l) => l.employeeId === employeeId && !l.cancelled && l.draft !== true && l.from <= to && l.to >= from,
      );
    },
    async leaveChangedSince(since) {
      await record("leaveChangedSince", [since]);
      return [...applications.values()]
        .filter((l) => l.modified > since)
        .sort((a, b) => a.modified.localeCompare(b.modified));
    },
    async balances(employeeId) {
      await record("balances", [employeeId]);
      const each = left.get(employeeId) ?? 10;
      return { casual: each, sick: each, privilege: each };
    },
    async leaveDays(leave) {
      await record("leaveDays", [leave]);
      return countDays(leave);
    },
    async available(employeeId, type, from, to) {
      await record("available", [employeeId, type, from, to]);
      if (type === "unpaid") return { days: Number.POSITIVE_INFINITY, until: to };
      const periods = allocations.get(`${employeeId}:${type}`) ?? [{ from: "2000-01-01", to: "2099-12-31" }];
      const period = periods.find((p) => p.from <= from && from <= p.to);
      if (period === undefined) return null;
      const taken = [...applications.values()]
        .filter((l) => l.employeeId === employeeId && l.type === type && !l.cancelled && l.draft !== true)
        .filter((l) => period.from <= l.from && l.from <= period.to)
        .reduce((sum, l) => sum + countDays(l.submitted), 0);
      return { days: (left.get(employeeId) ?? 10) - taken, until: period.to };
    },
    async submitLeave(leave) {
      await record("submitLeave", [leave]);
      const { marker, ...submitted } = leave;
      const earlier = [...applications.values()].find((l) => l.marker === marker && !l.cancelled);
      if (earlier !== undefined && earlier.draft !== true) return earlier.id;
      made += earlier === undefined ? 1 : 0;
      const id = earlier?.id ?? `HR-LAP-2026-${String(made).padStart(5, "0")}`;
      applications.set(id, {
        id,
        employeeId: leave.employeeId,
        type: leave.type,
        from: leave.from,
        to: leave.to,
        halfDayOn: leave.halfDayOn,
        cancelled: false,
        byIntegration: true,
        cancelledByUs: false,
        marker,
        modified: `2026-09-21 12:00:${String(made).padStart(2, "0")}.000000`,
        submitted,
      });
      return id;
    },
    async cancelLeave(applicationId) {
      await record("cancelLeave", [applicationId]);
      const held = applications.get(applicationId);
      if (held === undefined) return null;
      applications.set(applicationId, { ...held, cancelled: true, cancelledByUs: true });
      return held;
    },
    async logCheckin(checkin) {
      await record("logCheckin", [checkin]);
      if (checkins.has(checkin.marker)) return "already";
      checkins.set(checkin.marker, checkin);
      return "logged";
    },
    async baseSalary(employeeId, on) {
      await record("baseSalary", [employeeId, on]);
      return bases.get(employeeId) ?? null;
    },
    async slip(employeeId, month) {
      await record("slip", [employeeId, month]);
      const each = `${employeeId}:${month}`;
      const made = submitted.earnings.get(each) ?? drafted.earnings.get(each);
      return made === undefined ? null : { approved: submitted.has(each), earnings: made };
    },
    async payLine(employeeId, marker) {
      await record("payLine", [employeeId, marker]);
      // The employee's own line alone, as Frappe's lookup by marker and employee finds it.
      const line = payLines.get(marker);
      return line?.employeeId === employeeId ? line.amount : null;
    },
    async sendPayLine(line) {
      await record("sendPayLine", [line]);
      const standing = payLines.get(line.marker);
      if (standing !== undefined && standing.employeeId !== line.employeeId) return "elsewhere";
      if (standing?.amount === line.amount) return "same";
      payLines.set(line.marker, line);
      return "sent";
    },
    async lineElsewhere(employeeId, marker) {
      await record("lineElsewhere", [employeeId, marker]);
      const standing = payLines.get(marker);
      return standing !== undefined && standing.employeeId !== employeeId;
    },
    async withdrawPayLine(employeeId, marker) {
      await record("withdrawPayLine", [employeeId, marker]);
      if (payLines.get(marker)?.employeeId !== employeeId) return "none";
      payLines.delete(marker);
      return "withdrawn";
    },
    async payroll(entryId) {
      await record("payroll", [entryId]);
      return payrolls.get(entryId) ?? null;
    },
    async slipPayroll(slipName) {
      await record("slipPayroll", [slipName]);
      return slipEntries.get(slipName) ?? null;
    },
    async payslipsOf(employeeId) {
      await record("payslipsOf", [employeeId]);
      return payslips.get(employeeId) ?? [];
    },
    async payslipPdf(employeeId, slipId) {
      await record("payslipPdf", [employeeId, slipId]);
      const theirs = (payslips.get(employeeId) ?? []).some((slip) => slip.id === slipId);
      return theirs ? new TextEncoder().encode(`%PDF-1.4 ${slipId}`) : null;
    },
    async recentPayroll(since) {
      await record("recentPayroll", [since]);
      return { entries: [...payrolls.keys()], payments: [...payments.keys()] };
    },
    async payrollPayment(journalEntryId) {
      await record("payrollPayment", [journalEntryId]);
      return payments.get(journalEntryId) ?? null;
    },
    async assignHolidayList(employeeId, list, from) {
      await record("assignHolidayList", [employeeId, list, from]);
    },
  };
}
