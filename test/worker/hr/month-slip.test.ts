// An employee's payslip for a month as the provider reads it (src/providers/hr/frappe-payslips.ts): what it was made with,
// whatever has become of the lines since, and never a guess where Frappe can't say.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { createFrappeHr } from "../../../src/providers/hr/frappe.ts";
import { PRODUCTION } from "./fake-frappe-site.ts";
import { frappePayrollSite } from "./frappe-payroll-site.ts";

const WHO = "HR-EMP-00002";
const MONTH = "2026-12";

let site: ReturnType<typeof frappePayrollSite>;
const slip = () => createFrappeHr(PRODUCTION, { fetch: site.fetch, log: createLogger() }).slip(WHO, MONTH);

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  site = frappePayrollSite();
  site.employee(WHO);
});

describe("an employee's payslip for a month", () => {
  it("is none until HR makes one, then a draft, then approved, paying what it was made with", async () => {
    expect(await slip()).toBeNull();
    const line = site.put("Additional Salary", {
      employee: WHO,
      salary_component: "Visit pay",
      amount: 800.5,
      payroll_date: "2026-12-31",
      docstatus: 1,
    });
    site.draftSlip(WHO, MONTH);
    line.docstatus = 2;
    expect(await slip()).toEqual({ approved: false, earnings: { Basic: 100_000, "Visit pay": 80_050 } });
    site.approveSlip(WHO, MONTH);
    expect(await slip()).toMatchObject({ approved: true });
    site.dropSlip(WHO, MONTH);
    expect(await slip()).toBeNull();
  });

  it("is refused, never none, where two stand, a sum can't be read, or Frappe does not answer", async () => {
    site.draftSlip(WHO, MONTH);
    const made = site.slipOf(WHO, MONTH);
    site.put("Salary Slip", { ...made, name: "a-second" });
    await expect(slip()).rejects.toThrow("two payslips");
    site.docs("Salary Slip").forEach((each) => (each.docstatus = each.name === "a-second" ? 2 : 0));
    Object.assign(made ?? {}, { earnings: [{ salary_component: "Visit pay", amount: "n/a" }] });
    await expect(slip()).rejects.toThrow("can't be read");
    site.fates(() => "lost");
    await expect(slip()).rejects.toThrow();
  });
});
