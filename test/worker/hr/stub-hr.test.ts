// The HR stand-in (src/providers/hr/stub.ts), which staging and local runs use where Frappe is not switched on: it knows
// no one, holds the company's yearly balances, counts leave days with half a day off, and sends and posts nothing.

import { describe, expect, it } from "vitest";
import { createStubHr } from "../../../src/providers/hr/stub.ts";

describe("the HR stand-in", () => {
  it("counts a leave's days, half a day off where one is half", async () => {
    const hr = createStubHr();
    expect(
      await hr.leaveDays({ employeeId: "x", type: "casual", from: "2026-12-07", to: "2026-12-09", halfDayOn: null }),
    ).toBe(3);
    expect(
      await hr.leaveDays({
        employeeId: "x",
        type: "casual",
        from: "2026-12-07",
        to: "2026-12-09",
        halfDayOn: "2026-12-09",
      }),
    ).toBe(2.5);
  });

  it("holds the policy's balances, and unpaid leave without end", async () => {
    const hr = createStubHr();
    expect(await hr.balances("x", "2026-12-07")).toEqual({ casual: 10, sick: 7, privilege: 15 });
    expect(await hr.available("x", "casual", "2026-12-07", "2026-12-09")).toEqual({ days: 10, until: "2026-12-09" });
    expect((await hr.available("x", "unpaid", "2026-12-07", "2026-12-09"))?.days).toBe(Number.POSITIVE_INFINITY);
  });

  it("names each leave it takes anew, and knows no one and nothing of payroll", async () => {
    const hr = createStubHr();
    const leave = { employeeId: "x", type: "casual" as const, from: "2026-12-07", to: "2026-12-07", halfDayOn: null };
    expect(await hr.submitLeave({ ...leave, marker: "m1" })).toBe("STUB-LAP-1");
    expect(await hr.submitLeave({ ...leave, marker: "m2" })).toBe("STUB-LAP-2");
    expect(
      await Promise.all([
        hr.employee("x"),
        hr.employeeByEmail("a@b.c"),
        hr.employeeByExpenseUser({ id: "u", email: null }),
        hr.leave("l"),
        hr.cancelLeave("l"),
        hr.baseSalary("x", "2026-12-31"),
        hr.payLine("x", "m"),
        hr.payroll("p"),
        hr.slipPayroll("s"),
        hr.payrollPayment("j"),
        hr.payslipPdf("x", "s"),
      ]),
    ).toEqual(Array(11).fill(null));
    expect(
      await Promise.all([
        hr.employeesChangedSince(""),
        hr.leaveOn("x", "2026-12-07", "2026-12-09"),
        hr.leaveChangedSince(""),
        hr.payslipsOf("x"),
      ]),
    ).toEqual([[], [], [], []]);
    expect(await hr.recentPayroll("2026-10-01")).toEqual({ entries: [], payments: [] });
    expect(await hr.slipSubmitted("x", "2026-12")).toBe(false);
    const line = {
      employeeId: "x",
      component: "Visit pay" as const,
      amount: 1,
      payrollDate: "2026-12-31",
      marker: "m",
    };
    expect(await hr.sendPayLine(line)).toBe("sent");
    expect(await hr.withdrawPayLine("x", "m")).toBe("none");
    expect(await hr.logCheckin({ employeeId: "x", logType: "IN", at: "2026-12-07T04:00:00.000Z", marker: "m" })).toBe(
      "logged",
    );
    await expect(hr.linkTechnician("x", "t")).resolves.toBeUndefined();
    await expect(hr.assignHolidayList("x", "Field: off Sunday", "2026-12-01")).resolves.toBeUndefined();
  });
});
