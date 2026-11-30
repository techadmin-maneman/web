// Approved expense reports, paid with salary (docs/hr/frappe-hr-design.md, "Expense reimbursements"): Zoho Expense on
// Books' Zoho client where Books is Zoho's and Zoho Expense's organisation is set; the stand-in beside Books' stand-in;
// none otherwise.

import type { ZohoBooksSettings } from "../../config/settings.ts";
import { createZohoRequester, type ZohoRequesterDependencies } from "../zoho-http.ts";
import { createZohoExpense } from "./zoho.ts";
import type { ExpenseProvider } from "./types.ts";

export type { ExpenseProvider, ExpenseReport } from "./types.ts";

/** The stand-in: no reports, and nothing to mark. */
const STUB: ExpenseProvider = {
  approvedUnpaid: () => Promise.resolve([]),
  markReimbursed: () => Promise.resolve(),
};

export function createExpenseProvider(
  booksProvider: string | undefined,
  settings: ZohoBooksSettings | null,
  deps: ZohoRequesterDependencies,
): ExpenseProvider | null {
  if (booksProvider === "stub") return STUB;
  if (booksProvider !== "zoho" || settings?.expense === null || settings === null) return null;
  return createZohoExpense(settings.expense, createZohoRequester("books", settings, deps));
}
