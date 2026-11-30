# 0341. Payroll through Frappe HR: visit pay, expenses, Books and payslips

- Status: accepted
- Date: 2026-11-30
- Topic: Money and Books

## Context

Frappe HR runs payroll ([0339](0339-frappe-hr-sync.md); docs/hr/frappe-hr-design.md). The console knows what Frappe
does not: each technician's visit pay for the month, who worked a national holiday, and when each technician was at a
door. Zoho Expense holds the expense reports, which are paid with salary. Zoho Books stays the books, so the month's
payroll has to reach it. Technicians see their payslips in their app. Staging and production share the one Frappe site.

## Decision

1. **Visit pay goes as Additional Salary.** Technician pay's statement is the figure. Finance sends a month with **Send
   to payroll** (Finance manage, nationally, as grades are), and a cron sends the month before on the 1st at 06:42
   India time. Each technician's month is one "Visit pay" line, marked in `mm_console_ref`
   (`visit-pay:<technician>:<month>`), so sending again replaces it while the slip is a draft and never doubles it.
   - A rise after the slip is submitted goes with the next month as "Visit pay arrear".
   - A fall is a task for Finance, never a negative line.
   - Visits at no rate, and technicians Frappe does not know, are held back and named.
   - `hr_payroll_sends` records each send.
2. **Holiday pay.** A technician who checked in at a door on a national holiday (26 January, 15 August, 2 October), or a
   Care member neither off nor on leave that day, is paid a day's base pay (the month's base over its days) as
   "Holiday pay". None is sent once the month's slip is submitted.
3. **Attendance is for information.** Each night, every linked technician's day goes to Frappe as Employee Checkins: in
   at their first check-in at a door, and out when they closed their last visit. Each log carries the console's name
   for it, so a second run logs nothing again. Pay follows leave, not attendance. **No place goes with it:** where the
   phone stood is the client's door, which the console blanks on its own clock and on erasure
   ([0094](0094-where-a-consent-was-given.md)); Frappe would keep it for good.
4. **Expenses are paid with salary.** Each report Zoho Expense approved by the month's last day, and not yet reimbursed,
   is summed per person into one "Expense reimbursement" line on that month's payroll. A report goes in one month only
   (`hr_reimbursements`). Its submitter is matched to a Frappe employee by the Zoho Expense user on their record, or
   their company e-mail; one matched to no one is a task for Finance. Once the month's salaries are paid, each report is
   marked reimbursed in Zoho Expense. Zoho Expense is called on Books' Zoho client, one refresh token carrying both
   products' scopes. It is on where `ZOHO_EXPENSE_ORG_ID` and `ZOHO_EXPENSE_ACCOUNT_ID` are both set.
5. **Books hears payroll from Frappe, in production alone.** Once every payslip of a Payroll Entry is submitted, one
   journal, "Payroll YYYY-MM", books:
   - wages less reimbursements, the employer's contributions, and the reimbursements owed (Zoho Expense booked the
     expense itself);
   - against what is withheld for PF, ESI, LWF, TDS and PT, and the net pay owed to "Salaries payable".

   Gross pay is what is withheld and net pay together, so the journal balances to the paisa. A deduction with no known
   payable account holds the journal back and is named in a task for Finance. Once Frappe's Bank Entry pays the Payroll
   Entry, "Salaries YYYY-MM" moves net pay from Salaries payable to `BOOKS_BANK_ACCOUNT_ID`. Each journal is posted once
   (`hr_payroll_postings`), and accounts are found by name and made where Books lacks them. Frappe's webhooks on a
   Salary Slip's and a Bank Entry's submit say when; an hourly pass catches what a webhook missed. Staging's payroll
   stays on the HR site, the design's stand-in.

6. **Payslips are read, never kept.** `GET /api/tech/payslips` lists the technician's own submitted payslips (month and
   net pay, two years at most) from Frappe as Payslips opens. `GET /api/tech/payslips/pdf?slip=<name>` streams one's PDF
   (`private, no-store`), where it is theirs and submitted. The name is a query, not a path segment, because Frappe's
   names hold slashes. The tech app opens it as the client app opens an invoice (`packages/web-kit/documents.ts`).

## Consequences

- Production stays at `HR_PROVIDER` `none` until the owner's go (docs/go-live.md), and the shared Frappe key is settled
  first.
- The site's setup makes what payroll needs: `mm_console_ref` on Additional Salary, the "Visit pay arrear" component,
  the Test tick fetched onto Leave Application and Salary Slip, and production's Salary Slip and Journal Entry webhooks.
  Run it after this release is serving (docs/provisioning.md, step 16).
- Books' refresh token is made again with `ZohoBooks.accountants.CREATE` and Zoho Expense's two scopes; until then,
  Books refuses payroll's journals and the hourly pass tries again each hour.
- If India Payroll counts the Expense reimbursement line in PF wages, reimbursements move to a line of their own in the
  bank file; staging's first payroll run on a Test employee settles it.
- Tests: `test/worker/hr/` (attendance, payroll-inputs, payroll-route, reimbursements, payroll-books, payroll-post,
  tech-payslips), `test/worker/vendors/zoho-expense.test.ts`, `test/worker/vendors/books-journals.test.ts`,
  `test/node/tooling/frappe-setup-plan.test.ts`, `e2e/ops/technician-pay.e2e.ts`, `e2e/tech/mine.e2e.ts`.
