// Payroll read from Frappe HR (src/providers/hr/frappe-payslips.ts): a Payroll Entry's payslips in paise by component,
// the Bank Entry paying it, and a technician's own payslip as a PDF, never another's or a draft. Frappe's API is
// answered here by a fake site (./fake-frappe-site.ts).

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { createFrappeHr } from "../../../src/providers/hr/frappe.ts";
import { SETTINGS, site, TEST_TECHNICIAN } from "./fake-frappe-site.ts";

const log = createLogger();
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("a month's payroll as Frappe ran it", () => {
  const entry = { name: "HR-PRUN-2026-00012", docstatus: 1, start_date: "2026-12-01", posting_date: "2027-01-04" };
  const payslip = (docstatus: number) => ({
    name: "SAL-0001",
    employee: "HR-EMP-00002",
    docstatus,
    payroll_entry: "HR-PRUN-2026-00012",
    gross_pay: 33500,
    net_pay: 30988,
    earnings: [
      { salary_component: "Basic", amount: 33000 },
      { salary_component: "Expense reimbursement", amount: 500 },
    ],
    deductions: [
      { salary_component: "Provident Fund", amount: 1800 },
      { salary_component: "Income Tax", amount: 678 },
      { salary_component: "Labour Welfare Fund", amount: 34 },
      // Shown on the slip, never counted in its totals: not withheld, so not booked.
      { salary_component: "Loan repayment shown", amount: 900, do_not_include_in_total: 1 },
      { salary_component: "Gratuity accrued", amount: 1200, statistical_component: 1 },
    ],
    employer_contributions: [{ salary_component: "Employer Provident Fund", amount: 1800 }],
  });
  const answers = (slipStatus: number) => ({
    "GET /api/resource/Payroll Entry/HR-PRUN-2026-00012": { status: 200, body: { data: entry } },
    "GET /api/resource/Salary Slip": { status: 200, body: { data: [{ name: "SAL-0001" }] } },
    "GET /api/resource/Salary Slip/SAL-0001": { status: 200, body: { data: payslip(slipStatus) } },
  });

  it("is its payslips in paise by component, and says whether every one is submitted", async () => {
    const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: answers(1) });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    expect(await hr.payroll("HR-PRUN-2026-00012")).toEqual({
      id: "HR-PRUN-2026-00012",
      month: "2026-12",
      postingDate: "2027-01-04",
      allSubmitted: true,
      slips: [
        {
          employeeId: "HR-EMP-00002",
          grossPaise: 3_350_000,
          netPaise: 3_098_800,
          earnings: { Basic: 3_300_000, "Expense reimbursement": 50_000 },
          deductions: { "Provident Fund": 180_000, "Income Tax": 67_800, "Labour Welfare Fund": 3_400 },
          employerContributions: { "Employer Provident Fund": 180_000 },
        },
      ],
    });
    const draft = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: answers(0) });
    expect(
      (await createFrappeHr(SETTINGS, { fetch: draft.fetch, log }).payroll("HR-PRUN-2026-00012"))?.allSubmitted,
    ).toBe(false);
    expect(await hr.slipPayroll("SAL-0001")).toBe("HR-PRUN-2026-00012");
  });

  it("names the Payroll Entry a Bank Entry pays, the day and the net pay paid", async () => {
    const bank = {
      name: "ACC-JV-2027-00003",
      docstatus: 1,
      voucher_type: "Bank Entry",
      posting_date: "2027-01-06",
      cheque_date: "2027-01-05",
      accounts: [
        {
          account: "Payroll Payable - MM",
          debit: 30988,
          credit: 0,
          reference_type: "Payroll Entry",
          reference_name: "HR-PRUN-2026-00012",
        },
        { account: "Kotak - MM", debit: 0, credit: 30988, reference_type: "", reference_name: null },
      ],
    };
    const fake = site({
      answers: { "GET /api/resource/Journal Entry/ACC-JV-2027-00003": { status: 200, body: { data: bank } } },
    });
    expect(await createFrappeHr(SETTINGS, { fetch: fake.fetch, log }).payrollPayment("ACC-JV-2027-00003")).toEqual({
      id: "ACC-JV-2027-00003",
      payrollEntry: "HR-PRUN-2026-00012",
      date: "2027-01-05",
      paise: 3_098_800,
    });
  });
});

describe("a technician's own payslip as a PDF", () => {
  const NAME = "Sal Slip/HR-EMP-00002/00001";
  const answers = (employee: string, docstatus: number) => ({
    [`GET /api/resource/Salary Slip/${NAME}`]: { status: 200, body: { data: { name: NAME, employee, docstatus } } },
    "GET /api/method/frappe.utils.print_format.download_pdf": { status: 200, body: "%PDF-1.4" },
  });
  const pdfAsked = (calls: readonly { path: string }[]) =>
    calls.some((call) => call.path.startsWith("/api/method/frappe.utils.print_format.download_pdf"));

  it("is Frappe's PDF of a submitted payslip of theirs", async () => {
    const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: answers("HR-EMP-00002", 1) });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    expect(await hr.payslipPdf("HR-EMP-00002", NAME)).not.toBeNull();
    expect(pdfAsked(fake.calls)).toBe(true);
  });

  it("is none for another employee's payslip or a draft, and Frappe is never asked for its PDF", async () => {
    for (const [employee, docstatus] of [
      ["HR-EMP-00009", 1],
      ["HR-EMP-00002", 0],
    ] as const) {
      const fake = site({ employees: { "HR-EMP-00002": TEST_TECHNICIAN }, answers: answers(employee, docstatus) });
      const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
      expect(await hr.payslipPdf("HR-EMP-00002", NAME)).toBeNull();
      expect(pdfAsked(fake.calls)).toBe(false);
    }
  });
});

describe("a technician's payslips and the last weeks' payroll", () => {
  it("lists the employee's submitted payslips, the latest first, each month's net in paise", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "GET /api/resource/Salary Slip": {
          status: 200,
          body: {
            data: [
              { name: "Sal Slip/HR-EMP-00002/00002", start_date: "2027-01-01", net_pay: 30988 },
              { name: "Sal Slip/HR-EMP-00002/00001", start_date: null, net_pay: null },
            ],
          },
        },
      },
    });
    expect(await createFrappeHr(SETTINGS, { fetch: fake.fetch, log }).payslipsOf("HR-EMP-00002")).toEqual([
      { id: "Sal Slip/HR-EMP-00002/00002", month: "2027-01", netPaise: 3_098_800 },
      { id: "Sal Slip/HR-EMP-00002/00001", month: "", netPaise: 0 },
    ]);
  });

  it("names the payroll entries submitted and the bank payments of payroll since a day", async () => {
    const fake = site({
      answers: {
        "GET /api/resource/Payroll Entry": { status: 200, body: { data: [{ name: "HR-PRUN-2026-00012" }] } },
        "GET /api/resource/Journal Entry": { status: 200, body: { data: [{ name: "ACC-JV-2027-00003" }] } },
      },
    });
    expect(await createFrappeHr(SETTINGS, { fetch: fake.fetch, log }).recentPayroll("2026-10-01")).toEqual({
      entries: ["HR-PRUN-2026-00012"],
      payments: ["ACC-JV-2027-00003"],
    });
  });
});

describe("what is no payroll to post", () => {
  it("is a Payroll Entry not submitted or not there, a payslip not there, and a payment not a bank entry for payroll", async () => {
    const fake = site({
      employees: { "HR-EMP-00002": TEST_TECHNICIAN },
      answers: {
        "GET /api/resource/Payroll Entry/HR-PRUN-2026-00013": { status: 200, body: { data: { docstatus: 0 } } },
        "GET /api/resource/Payroll Entry/HR-PRUN-2026-00014": { status: 404, body: { exc_type: "DoesNotExistError" } },
        "GET /api/resource/Salary Slip/SAL-0404": { status: 404, body: { exc_type: "DoesNotExistError" } },
        "GET /api/resource/Journal Entry/ACC-JV-2027-00004": {
          status: 200,
          body: { data: { docstatus: 1, voucher_type: "Journal Entry", accounts: [] } },
        },
        "GET /api/resource/Journal Entry/ACC-JV-2027-00005": {
          status: 200,
          body: { data: { docstatus: 1, voucher_type: "Bank Entry", accounts: [{ reference_type: "" }] } },
        },
      },
    });
    const hr = createFrappeHr(SETTINGS, { fetch: fake.fetch, log });
    expect(await hr.payroll("HR-PRUN-2026-00013")).toBeNull();
    expect(await hr.payroll("HR-PRUN-2026-00014")).toBeNull();
    expect(await hr.slipPayroll("SAL-0404")).toBeNull();
    expect(await hr.payrollPayment("ACC-JV-2027-00004")).toBeNull();
    expect(await hr.payrollPayment("ACC-JV-2027-00005")).toBeNull();
  });
});
