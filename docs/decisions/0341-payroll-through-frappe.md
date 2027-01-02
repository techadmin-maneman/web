# 0341. Payroll through Frappe HR: visit pay, expenses, Books and payslips

- Status: accepted
- Date: 2026-11-30
- Topic: Money and Books
- Amended by [0482](0482-pay-goes-by-the-payslip.md): points 1, 2 and 4, on what is read as paid, and which month a
  report belongs to.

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
   - A rise after the slip is submitted goes with the next month as "Visit pay arrear"; once the figure is back down,
     the arrear is taken back.
   - A fall is a task for Finance, never a negative line.
   - A figure come to nothing takes back the line sent before it.
   - A line changed after HR drafted the month's slip is a task for Finance: a draft keeps the lines it was made with,
     so it is deleted and made again from the Payroll Entry before it is approved.
   - An arrear whose next month's payroll is approved is left as paid; a change to it is a task for Finance.
   - A technician whose Frappe employee is gone is named with those not in Frappe, not refused on every send.
   - A line is only ever found by its marker and its own employee, whom staging's guard has checked: another
     employee's line under the same marker is never changed. A Care member's lines are keyed by their Frappe employee,
     never their e-mail, which a Test employee on the shared site may share. A line under the marker standing on another
     employee, as after a technician is linked to a new one, is a task for Finance, and a month paid to the employee
     before is never sent again as arrear.
   - Someone who left within the month has their lines dated their last day, since Frappe refuses a line dated after
     a relieving date; someone who left before it gets none, and Finance adds it to their full and final settlement.
   - Visits at no rate, and technicians Frappe does not know, are held back and named.
   - One send of a month runs at a time (`hr_claims`): a second press is refused while one is under way, and the 1st's
     run passes over a month Finance is sending.
   - `hr_payroll_sends` records each send, with how many people Frappe refused. Technician pay shows it, and the 1st's
     run makes a task for Finance.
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
   (`hr_reimbursements`), and one no longer approved and unpaid is taken out of it, its line taken back where the
   person is now owed nothing. Its submitter is matched to a Frappe employee by the Zoho Expense user on their record,
   or their company e-mail; one matched to no one is a task for Finance. Each person goes on their own, so one Frappe
   refuses holds up no other. Once a Payroll Entry's salaries are paid, its people's reports are marked reimbursed in
   Zoho Expense, paid through `ZOHO_EXPENSE_ACCOUNT_ID`; one Zoho Expense refuses is tried again each hour, and Finance
   is told. Zoho Expense is called on Books' Zoho client, one refresh token carrying both products' scopes, with the
   organisation as a header and a query parameter. It is on where `ZOHO_EXPENSE_ORG_ID` and `ZOHO_EXPENSE_ACCOUNT_ID`
   are both set.
5. **Books hears payroll from Frappe, in production alone.** Once every payslip of a Payroll Entry is submitted, one
   journal, "Payroll YYYY-MM <entry>", books:
   - wages less reimbursements, the employer's contributions, and the reimbursements paid with salary (Zoho Expense
     booked the expense itself);
   - against what is withheld for PF, ESI, LWF, TDS and PT, and the net pay owed to "Salaries payable".

   The reimbursements go to a clearing account, "Reimbursements paid with salary", which is also the account Zoho
   Expense's reimbursement is paid through (`ZOHO_EXPENSE_ACCOUNT_ID`). Where Zoho Expense tells Books of the
   reimbursement, the clearing account nets to nothing and Employee Reimbursements is cleared once. Where it does not,
   the clearing account shows a debit the size of Employee Reimbursements' credit, for Finance to clear. Nothing is
   cleared twice either way. A slip's rows kept out of its totals (statistical, or not included in the total) are not
   booked.

   Gross pay is what is withheld and net pay together, so the journal balances to the paisa. One that would not
   balance, or has a deduction with no known payable account, is held back and named in a task for Finance. Once
   Frappe's Bank Entry pays the Payroll Entry, "Salaries YYYY-MM <entry>" moves net pay from Salaries payable to
   `BOOKS_BANK_ACCOUNT_ID`.

   Each entry's journal and payout is posted once (`hr_payroll_postings`, by entry). The run posting it claims it
   (`hr_claims`), so the webhooks of a run's payslips, each fired at once, post one journal. A second entry in a month
   posts its own journal, with a task for Finance to reverse the first where it replaces it. Accounts are found by name
   and made where Books lacks them, but for "Salaries and Employee Wages", which `check-books-setup.ts` checks.
   Frappe's webhooks on a Salary Slip's and a Bank Entry's submit say when; an hourly pass catches what a webhook
   missed. A real payslip's webhook that meets a Test employee's slip in its run is a run production never books, and
   a task for Finance to take the Test employee out. The hourly pass takes each entry on its own: staging's Test
   entries on the shared site are passed over, one that fails
   holds up no other, and the run fails so the cron tells of it. Staging's payroll stays on the HR site, the design's
   stand-in.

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
- The Frappe link on a technician's page, which the design lists, follows in a PR of its own.
- HR's roles may make and submit an Additional Salary but not cancel or delete one, so the console's Frappe user also
  holds "Console integration", a role of its own that may (scripts/lib/frappe-setup-plan.ts); found on the live site,
  where a line could not be taken back. The role also reads every Journal Entry, which the hourly pass needs for the
  bank entries that paid a payroll and none of HR's roles may read (production answered 403, 1 December 2026).
- If India Payroll counts the Expense reimbursement line in PF wages, reimbursements move to a line of their own in the
  bank file; staging's first payroll run on a Test employee settles it.
- Tests: `test/worker/hr/` (attendance, payroll-inputs, payroll-route, reimbursements, payroll-books, payroll-post,
  tech-payslips), `test/worker/vendors/zoho-expense.test.ts`, `test/worker/vendors/books-journals.test.ts`,
  `test/node/tooling/frappe-setup-plan.test.ts`, `e2e/ops/technician-pay.e2e.ts`, `e2e/tech/mine.e2e.ts`.
