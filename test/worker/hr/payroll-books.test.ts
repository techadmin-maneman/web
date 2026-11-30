// The month's payroll as one Books journal (src/domain/hr/payroll-books.ts; docs/hr/frappe-hr-design.md, "Payroll to
// Books"): wages less reimbursements, the employer's contributions and the reimbursements owed on the debit side; what
// is withheld for PF, ESI, LWF, TDS and PT, and net pay, on the credit side; balanced to the paisa.

import { describe, expect, it } from "vitest";
import { payrollJournal, type PayrollSlip } from "../../../src/domain/hr/payroll-books.ts";

const slip = (overrides: Partial<PayrollSlip> = {}): PayrollSlip => ({
  employeeId: "HR-EMP-00002",
  grossPaise: 3_350_000,
  netPaise: 3_098_800,
  earnings: {
    Basic: 1_500_000,
    "House Rent Allowance": 600_000,
    "Special Allowance": 900_000,
    "Visit pay": 300_000,
    "Expense reimbursement": 50_000,
  },
  deductions: {
    "Provident Fund": 180_000,
    "Employee State Insurance": 0,
    "Labour Welfare Fund": 3_400,
    "Income Tax": 67_800,
  },
  employerContributions: {
    "Employer Provident Fund": 55_050,
    "Employer Pension Scheme": 124_950,
    "Employees Deposit Linked Insurance": 7_500,
    "EPF Admin Charges": 7_500,
  },
  ...overrides,
});

const sum = (lines: readonly { side: string; paise: number }[], side: string) =>
  lines.filter((line) => line.side === side).reduce((total, line) => total + line.paise, 0);

describe("the payroll journal", () => {
  it("books wages, the employer's share and reimbursements owed against what is withheld and net pay", () => {
    const journal = payrollJournal([slip()]);
    if (!("lines" in journal)) throw new Error(JSON.stringify(journal));
    expect(journal.lines).toEqual([
      { account: "wages", side: "debit", paise: 3_300_000 },
      { account: "employer_contributions", side: "debit", paise: 195_000 },
      { account: "reimbursements_owed", side: "debit", paise: 50_000 },
      { account: "pf_payable", side: "credit", paise: 375_000 },
      { account: "lwf_payable", side: "credit", paise: 3_400 },
      { account: "tds_payable", side: "credit", paise: 67_800 },
      { account: "salaries_payable", side: "credit", paise: 3_098_800 },
    ]);
    expect(sum(journal.lines, "debit")).toBe(sum(journal.lines, "credit"));
  });

  it("adds up every slip of the month, ESI with the employer's share", () => {
    const esi = slip({
      employeeId: "HR-EMP-00009",
      grossPaise: 2_000_000,
      netPaise: 1_985_000,
      earnings: { Basic: 2_000_000 },
      deductions: { "Employee State Insurance": 15_000 },
      employerContributions: { "Employer State Insurance": 65_000 },
    });
    const journal = payrollJournal([slip(), esi]);
    if (!("lines" in journal)) throw new Error(JSON.stringify(journal));
    expect(journal.lines.find((line) => line.account === "esi_payable")).toEqual({
      account: "esi_payable",
      side: "credit",
      paise: 80_000,
    });
    expect(sum(journal.lines, "debit")).toBe(sum(journal.lines, "credit"));
  });

  it("names a deduction or contribution it does not know how to book, and books nothing", () => {
    expect(payrollJournal([slip({ deductions: { "Provident Fund": 180_000, "Salary advance": 10_000 } })])).toEqual({
      unmapped: ["Salary advance"],
    });
  });

  it("books nothing where a slip's gross is not what it withholds and pays, and says by how much", () => {
    // Rs 10 withheld that gross pay never carried: the journal would not balance, so none is made.
    const off = slip({ deductions: { "Provident Fund": 180_000, "Labour Welfare Fund": 3_400, "Income Tax": 68_800 } });
    expect(payrollJournal([off])).toEqual({ unbalanced: 1_000 });
  });
});
