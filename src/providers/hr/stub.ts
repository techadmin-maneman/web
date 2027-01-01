// The HR stand-in, for local runs and tests (HR_PROVIDER "stub"): it reaches nothing. It holds no employees, so the
// console links and reads no one, and each leave it is sent is taken and given a name of its own.

import type { HrProvider } from "./types.ts";

/** Each kind's yearly days in the company's policy (docs/hr/frappe-hr-design.md), shown as what is left. */
const BALANCES = { casual: 10, sick: 7, privilege: 15 };

const DAY_MS = 24 * 60 * 60 * 1000;

export function createStubHr(): HrProvider {
  let made = 0;
  return {
    employee: () => Promise.resolve(null),
    employeeByEmail: () => Promise.resolve(null),
    employeeByExpenseUser: () => Promise.resolve(null),
    employeesChangedSince: () => Promise.resolve([]),
    linkTechnician: () => Promise.resolve(),
    leave: () => Promise.resolve(null),
    leaveOn: () => Promise.resolve([]),
    leaveChangedSince: () => Promise.resolve([]),
    balances: () => Promise.resolve({ ...BALANCES }),
    leaveDays: ({ from, to, halfDayOn }) => {
      const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
      return Promise.resolve(halfDayOn === null ? days : days - 0.5);
    },
    available: (_employee, type, _from, to) =>
      Promise.resolve({ days: type === "unpaid" ? Number.POSITIVE_INFINITY : BALANCES[type], until: to }),
    submitLeave: () => Promise.resolve(`STUB-LAP-${String((made += 1))}`),
    cancelLeave: () => Promise.resolve(null),
    logCheckin: () => Promise.resolve("logged"),
    baseSalary: () => Promise.resolve(null),
    slip: () => Promise.resolve(null),
    slipSubmitted: () => Promise.resolve(false),
    slipDrafted: () => Promise.resolve(false),
    lineElsewhere: () => Promise.resolve(false),
    payLine: () => Promise.resolve(null),
    sendPayLine: () => Promise.resolve("sent"),
    payroll: () => Promise.resolve(null),
    slipPayroll: () => Promise.resolve(null),
    payrollPayment: () => Promise.resolve(null),
    recentPayroll: () => Promise.resolve({ entries: [], payments: [] }),
    payslipsOf: () => Promise.resolve([]),
    payslipPdf: () => Promise.resolve(null),
    withdrawPayLine: () => Promise.resolve("none"),
    assignHolidayList: () => Promise.resolve(),
  };
}
