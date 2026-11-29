// What the expense provider speaks in (./index.ts): an expense report approved and owed to the person who spent, as the
// console reads it from Zoho Expense, and the calls payroll makes of it (docs/hr/frappe-hr-design.md, "Expense
// reimbursements").

/** A report approved in Zoho Expense and not yet reimbursed. */
export interface ExpenseReport {
  readonly id: string;
  /** Zoho's number for it, e.g. ER-00012, as the person and Finance know it. */
  readonly number: string;
  /** The Zoho Expense user who submitted it. */
  readonly submitterId: string;
  readonly submitterName: string;
  readonly submitterEmail: string | null;
  /** What is owed to them, in paise. */
  readonly paise: number;
  /** India's date it was approved; null where Zoho gives none. */
  readonly approvedDate: string | null;
}

export interface ExpenseProvider {
  /** Every report approved on or before the day and not yet reimbursed. */
  approvedUnpaid(approvedBy: string): Promise<ExpenseReport[]>;
  /** Marks the report reimbursed, paid with salary on the day, under the reference given. */
  markReimbursed(
    report: { readonly id: string; readonly paise: number },
    paid: { readonly date: string; readonly reference: string },
  ): Promise<void>;
}
