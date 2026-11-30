// The month's payroll in Zoho Books (docs/hr/frappe-hr-design.md, "Payroll to Books"): once the month's payslips are
// submitted, one journal books the wages less the reimbursements, the employer's contributions and the
// reimbursements owed (Zoho Expense booked the expense itself) against what is withheld for PF, ESI, LWF, TDS and PT,
// and the net pay owed. Gross pay is what is withheld and net pay together, so the journal balances to the paisa.

/** A submitted payslip's figures, in paise, by Frappe's salary component. */
export interface PayrollSlip {
  readonly employeeId: string;
  readonly grossPaise: number;
  readonly netPaise: number;
  readonly earnings: Readonly<Record<string, number>>;
  readonly deductions: Readonly<Record<string, number>>;
  readonly employerContributions: Readonly<Record<string, number>>;
}

/** The Books accounts a payroll journal names, by the console's name for each. */
export type PayrollAccount =
  | "wages"
  | "employer_contributions"
  | "reimbursements_owed"
  | "pf_payable"
  | "esi_payable"
  | "lwf_payable"
  | "tds_payable"
  | "pt_payable"
  | "salaries_payable";

export interface JournalLine {
  readonly account: PayrollAccount;
  readonly side: "debit" | "credit";
  readonly paise: number;
}

/** The earning Zoho Expense booked already, owed rather than spent here. */
const REIMBURSEMENT = "Expense reimbursement";

/** Where each deduction, and each of the employer's contributions, is owed (India Payroll's components). */
const PAYABLE: Readonly<Record<string, PayrollAccount>> = {
  "Provident Fund": "pf_payable",
  "Voluntary Provident Fund": "pf_payable",
  "Employer Provident Fund": "pf_payable",
  "Employer Pension Scheme": "pf_payable",
  "Employees Deposit Linked Insurance": "pf_payable",
  "EPF Admin Charges": "pf_payable",
  "Employee State Insurance": "esi_payable",
  "Employer State Insurance": "esi_payable",
  "Labour Welfare Fund": "lwf_payable",
  "Employer Labour Welfare Fund": "lwf_payable",
  "Income Tax": "tds_payable",
  "Professional Tax": "pt_payable",
};

/** The order the journal lists its accounts in: debits first, as the design's table has them. */
const ORDER: readonly (readonly [PayrollAccount, JournalLine["side"]])[] = [
  ["wages", "debit"],
  ["employer_contributions", "debit"],
  ["reimbursements_owed", "debit"],
  ["pf_payable", "credit"],
  ["esi_payable", "credit"],
  ["lwf_payable", "credit"],
  ["tds_payable", "credit"],
  ["pt_payable", "credit"],
  ["salaries_payable", "credit"],
];

const total = (figures: Readonly<Record<string, number>>): number =>
  Object.values(figures).reduce((sum, paise) => sum + paise, 0);

/**
 * The month's slips as one journal's lines, each account once and none at nothing; or, where a slip withholds or
 * contributes something the console does not know where to book, its names, and no lines; or, where its debits and
 * credits differ, by how much in paise.
 */
export function payrollJournal(
  slips: readonly PayrollSlip[],
): { lines: JournalLine[] } | { unmapped: string[] } | { unbalanced: number } {
  const owed = new Map<PayrollAccount, number>();
  const add = (account: PayrollAccount, paise: number) => owed.set(account, (owed.get(account) ?? 0) + paise);
  const unmapped = new Set<string>();
  for (const slip of slips) {
    const reimbursed = slip.earnings[REIMBURSEMENT] ?? 0;
    add("wages", slip.grossPaise - reimbursed);
    add("reimbursements_owed", reimbursed);
    add("employer_contributions", total(slip.employerContributions));
    add("salaries_payable", slip.netPaise);
    for (const [component, paise] of Object.entries({ ...slip.deductions, ...slip.employerContributions })) {
      if (paise === 0) continue;
      const account = PAYABLE[component];
      if (account === undefined) unmapped.add(component);
      else add(account, paise);
    }
  }
  if (unmapped.size > 0) return { unmapped: [...unmapped].sort() };
  const lines = ORDER.flatMap(([account, side]) => {
    const paise = owed.get(account) ?? 0;
    return paise === 0 ? [] : [{ account, side, paise }];
  });
  // Gross pay is what is withheld and net pay together; a slip that says otherwise is not booked.
  const sided = (side: JournalLine["side"]) =>
    lines.filter((line) => line.side === side).reduce((sum, line) => sum + line.paise, 0);
  const unbalanced = sided("debit") - sided("credit");
  return unbalanced === 0 ? { lines } : { unbalanced: Math.abs(unbalanced) };
}
