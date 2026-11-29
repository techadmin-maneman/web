// A Frappe HR site in memory, for the sync's tests (src/domain/hr): employees and leave applications it holds, each
// call it was asked, balances and day counts it answers, and a failure it can be told to give.

import {
  HrRefused,
  type HrEmployee,
  type HrLeave,
  type HrProvider,
  type NewHrLeave,
} from "../../../src/providers/hr/index.ts";

export interface FakeHr extends HrProvider {
  readonly employees: Map<string, HrEmployee>;
  readonly applications: Map<string, HrLeave & { readonly submitted: NewHrLeave }>;
  readonly calls: { readonly method: string; readonly args: readonly unknown[] }[];
  /** What is left of each kind, per employee; 10 of each where not set. */
  readonly left: Map<string, number>;
  /** Days that are weekly offs or holidays for everyone, which leave over them does not count. */
  readonly daysOff: Set<string>;
  /** The next calls of this method fail so. */
  failNext(method: keyof HrProvider, error: HrRefused): void;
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

export function fakeHr(): FakeHr {
  const employees = new Map<string, HrEmployee>();
  const applications: FakeHr["applications"] = new Map();
  const calls: FakeHr["calls"] = [];
  const left = new Map<string, number>();
  const daysOff = new Set<string>();
  const failures = new Map<string, HrRefused[]>();
  let made = 0;

  /** Records the call, and throws the failure set for it; awaited, as Frappe's answer would be. */
  async function record(method: keyof HrProvider, args: unknown[]): Promise<void> {
    calls.push({ method, args });
    const failure = failures.get(method)?.shift();
    await Promise.resolve();
    if (failure !== undefined) throw failure;
  }
  const countDays = (leave: NewHrLeave) =>
    daysBetween(leave.from, leave.to).filter((day) => !daysOff.has(day)).length - (leave.halfDayOn === null ? 0 : 0.5);

  return {
    employees,
    applications,
    calls,
    left,
    daysOff,
    failNext(method, error) {
      failures.set(method, [...(failures.get(method) ?? []), error]);
    },
    async employee(id) {
      await record("employee", [id]);
      return employees.get(id) ?? null;
    },
    async employeeByEmail(email) {
      await record("employeeByEmail", [email]);
      return [...employees.values()].find((e) => e.email === email) ?? null;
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
        (l) => l.employeeId === employeeId && !l.cancelled && l.from <= to && l.to >= from,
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
    async available(employeeId, type) {
      await record("available", [employeeId, type]);
      return type === "unpaid" ? Number.POSITIVE_INFINITY : (left.get(employeeId) ?? 10);
    },
    async submitLeave(leave) {
      await record("submitLeave", [leave]);
      made += 1;
      const id = `HR-LAP-2026-${String(made).padStart(5, "0")}`;
      applications.set(id, {
        id,
        employeeId: leave.employeeId,
        type: leave.type,
        from: leave.from,
        to: leave.to,
        halfDayOn: leave.halfDayOn,
        cancelled: false,
        byIntegration: true,
        modified: `2026-09-21 12:00:${String(made).padStart(2, "0")}.000000`,
        submitted: leave,
      });
      return id;
    },
    async cancelLeave(applicationId) {
      await record("cancelLeave", [applicationId]);
      const held = applications.get(applicationId);
      if (held !== undefined) applications.set(applicationId, { ...held, cancelled: true });
    },
    async assignHolidayList(employeeId, list, from) {
      await record("assignHolidayList", [employeeId, list, from]);
    },
  };
}
