# Frappe HR: setup and console integration

Status: draft for the owner's approval, 29 November 2026.

## Why

Technicians are employees paid a salary plus a rate per visit (ADR 0122), and their leave lives in the console, where
booking refuses the days they are away (ADR 0062). Nothing holds HR records, leave balances, payroll or the statutory
deductions (PF, ESI, Labour Welfare Fund, TDS). The owner chose Frappe HR for HR and payroll, keeping Zoho Books as the
books of record and Zoho Expense for expenses.

Success is a monthly payroll nobody re-keys. The console's leave, visits and check-ins reach Frappe by themselves.
Frappe's approved payroll reaches Books, Zoho Expense and the technicians' phones by itself.

## Goals

- Frappe HR set up to Indian good practice for staff in Haryana, Delhi and Uttar Pradesh, with PF and ESI registered.
- Leave held once: whichever side records it, both agree on the days, and Frappe on the balance.
- Payroll inputs arrive on their own: visit pay, national-holiday pay and approved expense reports.
- Payroll outputs leave on their own:
  - the Books journal and the salary payout in Books
  - expense reports marked reimbursed in Zoho Expense
  - payslips and leave balances in the tech app

## Non-goals

- Travel pay by kilometre (owner: not now; fuel stays a Zoho Expense claim).
- Zoho Expense to Books: Expense already posts its reports to Books itself.
- Paying PF, ESI, LWF and TDS. Finance pays them from Books as today; Frappe produces the returns (PF's ECR file, the
  ESI and LWF registers).
- Recruitment, appraisals and onboarding checklists. Frappe has them; none are set up now.

## Anti-goals

- Leave approved on one side and missing on the other.
- A weekly day off counted as leave.
- A visit paid twice, or not at all.
- An expense reimbursed twice.
- Staging's test people in real payroll or in Books.
- Frappe's own ledger (ERPNext's, which payroll writes to) treated as the company's books.

## Constraints

- **Frappe Cloud, version 16** (Frappe 16.61, Frappe HR 16.60, India Payroll 16.2).
  - The site is on shared hosting, so it runs no custom code of ours. All the integration logic lives in mm-api and
    talks to Frappe through its REST API and signed webhooks.
  - Frappe signs a webhook as base64 HMAC-SHA256 of the body (`X-Frappe-Webhook-Signature`). It retries a failed
    delivery only three times within seconds, so an hourly pass reconciles anything missed.
- **One Frappe site for staging and production** (owner's ruling).
  - Staging touches only employees ticked _Test employee_, which are deleted after testing.
  - Staging's Books and Zoho Expense are stand-ins, so no test payroll reaches the real Books. There is one Books org.
- **No production release** until the owner says go.
- **Secrets** stay out of source control:
  - the setup script reads `private/frappe.env`
  - the Worker reads wrangler secrets
  - the Worker gets its own integration user and API key; the owner's own key is used only for setup.

## Approaches: where the integration lives

| Approach                             | For                                                                                                                                                                                                      | Against                                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. mm-api (chosen)**               | Leave, visits, check-ins and the Books token already live there. It reuses the provider, stand-in, queue, cron and signed-webhook patterns Books, CRM and Razorpay use. It is tested in CI and reviewed. | More code in the console than a no-code flow.                                                                                                                                    |
| B. n8n on the OMEN box               | Quick to draw.                                                                                                                                                                                           | Untested flows on a home server's uptime, secrets copied to a second place. The console still needs code for leave types and payslips, so the logic is split between two places. |
| C. Frappe server scripts on the site | Runs next to the data.                                                                                                                                                                                   | Books and Expense OAuth tokens would sit on shared hosting. The logic would be split across two codebases, and the console would still need its half.                            |

## The owner's decisions (29 November 2026)

1. **People and pay:**
   - Payroll runs in Frappe, not Zoho Payroll.
   - Technicians are employees.
   - PF and ESI are registered.
   - Staff work in Haryana, Delhi and Uttar Pradesh.
2. **Pay dates and sign-off:**
   - Salary is paid between the 1st and 7th of the next month, so a month's closed visits are paid with that month.
   - Salaries go by bank bulk upload.
   - Only the owner submits (approves) a payroll run's payslips.
3. **Leave:**
   - Ops approve leave in the console; Frappe gets it as approved leave. Leave entered in Frappe blocks the days in the
     console.
   - Technicians pick the leave type and see their balances in the tech app.
   - Leave for part of a day counts as half a day when it covers 4 hours or more of the working day. Shorter only blocks
     bookings.
4. **Staff records:**
   - Joiners start in Frappe and appear in the console.
   - A relieving date in Frappe switches a technician off on that day.
   - Everyone is in Frappe: technicians, Care, ops and office. Care's leave and weekly offs sync both ways.
5. **Holidays:** office staff get public holidays. Technicians and Care get their weekly off only, with extra pay for a
   national holiday they work.
6. **Attendance** comes from visit check-ins and is for information only. Pay is cut only for unpaid leave.
7. **Money in:** expense reports are reimbursed with salary. Payslips go to the tech app and by email.
8. **Proposals the owner asked for:** the leave policy and the salary split. Both are below, for approval.

## Frappe setup

One re-runnable script, `scripts/ops/setup-frappe.ts`, writes every setting below. Each record is created or updated by
name, so running it twice changes nothing. It is run by hand with the owner's key.

### Company and structure

- **Company "Mane Man":**
  - PAN, TAN, PF establishment code and ESIC number (owner to supply).
  - Fiscal year April to March.
  - Payroll year FY 2026-27 (none exists yet).
- **Branches** are the console's cities: Gurgaon, Delhi, Noida and Ghaziabad. An employee's branch is their city, and a
  technician's city in the console follows it.
- **Departments** are pared to the real ones: Management, Operations, Field, Care, Finance, Growth, Supply chain and HR.
  The template's departments nobody uses (Production, R&D, Quality Management and the like) are removed.
- **Designations:**
  - Added: Technician, Senior Technician, Care Executive, Care Lead, Operations Executive, City Manager and Zone Manager.
  - Unused template ones are removed. Chief Operating Officer and the others in use stay.
- **Employee fields** (custom):
  - _Console role_ (Technician, Care, Office): says what the console does with them.
  - _Console technician ID_: written by mm-api, read-only.
  - _Test employee_: staging touches only these.
  - _Zoho Expense user_.

### Security

- Two-factor sign-in (authenticator app) for every user with an HR, payroll or System Manager role, set up at their next
  sign-in.
- Password strength 3 of 4, lockout after 5 failed sign-ins, sessions of 8 hours.
- A **Payroll Approver** role, held by the owner alone, is the only one that can submit payslips. HR prepares
  the Payroll Entry; submitting its payslips commits the money and posts to Books.
- The Worker's integration user holds HR Manager and HR User, never System Manager.

### HR settings

- Retirement age 60.
- Leave:
  - nobody approves their own leave
  - office staff must name a leave approver
  - backdated leave only by HR Manager (the integration user is one, for sick leave recorded after the day)
  - leave notifications on
- Reminders kept as set: work anniversaries, and holidays weekly.
- Check-in from Frappe's mobile app kept for office staff.

### Leave

One company policy that meets or beats every state's minimum. It replaces "Corporate leave policy", which nobody holds
yet. The leave year is the calendar year, and joiners get a share for the part of the year left.

| Type               | Days a year    | How it builds                                               | Carries over                            | What it meets                                                                                                        |
| ------------------ | -------------- | ----------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Privilege (earned) | 15             | 1.25 on the 1st of each month from joining                  | Yes, up to 45 held; paid out on leaving | Delhi Act s.22: 15 a year, 45 held at most, paid on leaving. Haryana: about 1 per 20 days worked. UP: up to 45 held. |
| Casual             | 10             | All on 1 January; a share for joiners                       | No                                      | UP: at least 10. Haryana: 7. Delhi: 12 casual and sick together, never carried over.                                 |
| Sick               | 7              | All on 1 January; a share for joiners                       | No                                      | Haryana: 7. Delhi: met together with casual (17 against 12).                                                         |
| Maternity          | 182 (26 weeks) | On request, after 80 days worked in the last 12 months      | n/a                                     | The 26-week maternity benefit. The current policy's 180 days was 2 days short.                                       |
| Paternity          | 5              | On request                                                  | n/a                                     | Company policy, kept as set.                                                                                         |
| Compensatory off   | Earned         | A day for each holiday or weekly off an office person works | Within the leave year                   | n/a                                                                                                                  |
| Leave without pay  | No limit       | n/a                                                         | n/a                                     | Leave past a balance is booked as unpaid.                                                                            |

- A weekly off or holiday inside a leave is not counted as leave. Maternity leave counts every calendar day.
- A balance cannot go below zero.
- Casual leave stops carrying over: it was set to carry, against Delhi's rule.
- **Maternity and paternity** are not in the policy. HR allocates them when someone becomes eligible, so no balance
  shows for someone they cannot apply to.
- **December 2026** has its own period and a month's policy: 1 casual, 1 sick, and the month's 1.25 privilege days.
  Frappe gives anyone who joined before a period its whole allocation, so a year's policy on a one-month period would
  give a year's casual leave for a month.
- **2027's leave** is given by running `scripts/ops/setup-frappe.ts` again on or after 1 January 2027. The allocation
  then carries December's privilege days over.

### Holidays

Version 16 assigns a holiday list to each person from a date.

- **Office:**
  - The owner's "Mane Man Gurgaon holiday list" for 2027 (Sundays plus 14 holidays) is kept and renamed _Office 2027_.
  - _Office 2026_ covers December 2026 (Sundays plus 25 December).
- **Field (technicians and Care):**
  - One list per weekly-off pattern, for example _Field: off Tuesday_. It holds only the weekly off.
  - Each person gets the list that matches their week in the console: a technician's days without hours
    (`technician_hours`), and a Care member's weekly offs (`care_weekly_off`).
  - Anyone with no day off in the console is listed for ops to fix, since every state's shop law requires a weekly day
    off.
- **National holidays worked** (26 January, 15 August, 2 October) by field staff earn a day's extra pay (_Holiday pay_).

### Payroll

- **Payroll Settings:**
  - Kept as set: pay based on leave; unmarked days count as present; a half day is half a day's pay.
  - Holidays count in working days, so a day's unpaid leave costs a calendar day's pay (monthly pay ÷ days in the
    month).
  - Leave balances are shown on the payslip.
  - Emailed payslips are locked with a password (date of birth).
  - The payroll accounting entry is made per employee.
- **India Payroll:**
  - EPF on, with the establishment code.
  - ESIC on, with the registration number.
  - Labour Welfare Fund on.
  - Professional Tax on. None of the three states charges it, and it applies itself by state if one ever does.
- **Income tax:**
  - A new-regime slab from 1 April 2026, the same as 2025's: Budget 2026 left the slabs, the Rs 75,000 standard deduction
    and the Rs 12 lakh rebate as they were. It adds the marginal relief 2025's lacked, up to Rs 12,70,588, where tax at
    the slabs equals the income above Rs 12 lakh.
  - New regime by default; a person may declare the old one.
- **One salary structure, "Monthly salary".** Each person's _base_ is their monthly gross. Employer PF, ESI and LWF come
  on top.

| Component                | Kind                    | Amount                               | Taxed                          |
| ------------------------ | ----------------------- | ------------------------------------ | ------------------------------ |
| Basic                    | Earning                 | 50% of base                          | Yes                            |
| House Rent Allowance     | Earning                 | 20% of base (40% of Basic)           | Yes, less any HRA exemption    |
| Special Allowance        | Earning                 | The rest of base (30%)               | Yes                            |
| Visit pay                | Earning, sent by mm-api | The month's statement                | Yes                            |
| Holiday pay              | Earning, sent by mm-api | Base ÷ days in month, per day worked | Yes                            |
| Expense reimbursement    | Earning, sent by mm-api | Approved Zoho Expense reports        | No, and kept out of PF and ESI |
| PF, ESI, LWF, Income Tax | Deductions              | India Payroll and Frappe's tax       | n/a                            |

Basic at half of base keeps wages (basic, DA and retaining allowance) at the half of pay the labour codes require, in
force since 21 November 2025.

**Worked payslip**, for illustration only: base Rs 24,000, a month's visits paid Rs 3,000, one expense report of Rs 800,
no leave, working in Gurgaon.

| Earnings              |         Rs | Deductions                                       |        Rs |
| --------------------- | ---------: | ------------------------------------------------ | --------: |
| Basic                 |     12,000 | Provident Fund (12% of the Rs 15,000 ceiling)    |     1,800 |
| House Rent Allowance  |      4,800 | ESI (0.75% of Rs 12,000)                         |        90 |
| Special Allowance     |      7,200 | Labour Welfare Fund, Haryana                     |        34 |
| Visit pay             |      3,000 | Income tax (yearly pay well under Rs 12.75 lakh) |         0 |
| Expense reimbursement |        800 |                                                  |           |
| **Gross**             | **27,800** | **Deductions**                                   | **1,924** |
| **Net pay**           | **25,876** |                                                  |           |

The employer adds Rs 2,408 on top: PF and pension 1,800, EDLI 75, PF admin 75, ESI 390, LWF 68. Questions 1, 2 and 4 for
the CA, below, may change the ESI and LWF lines.

### Expenses off in Frappe

- Expense Claim, Employee Advance and Expense Claim Type are taken from every role. System Manager alone keeps
  reading them: Frappe keeps one rule a doctype at least, and nobody can make one.
- The Expenses workspace is hidden.
- The Expense Approver role is switched off.

Claims are made only in Zoho Expense.

### Webhooks

Each event has two webhooks, signed with one secret and sending JSON:

- the **staging** one fires only for Test employees, and goes to staging's mm-api
- the **production** one fires for everyone else, and is added at the production release

The events:

| Doctype           | Events                                          | mm-api does                                  |
| ----------------- | ----------------------------------------------- | -------------------------------------------- |
| Employee          | insert, update                                  | joins, changes, relieving dates              |
| Leave Application | submit, cancel                                  | leave entered in Frappe                      |
| Payroll Entry     | submit                                          | the Books journal                            |
| Journal Entry     | submit (a Bank Entry made from a Payroll Entry) | the payout in Books; Zoho Expense reimbursed |
| Salary Slip       | submit                                          | the payslip shows in the tech app            |

## Integrations

Every write mm-api makes to Frappe:

- is queued and retried on failure
- carries the console's ID, so a retry finds what an earlier try made rather than making it twice
- is ignored when it comes back as a webhook (mm-api skips documents its own integration user wrote)

An hourly pass reads what changed in Frappe since the last pass, to catch a missed webhook.

### 1. Employees (Frappe to console)

- **A Technician is added in Frappe.** mm-api creates the technician in the console:
  - name and sign-in number (mobile) from Frappe
  - city from the branch
  - no zone, not trained to fit
  - the Console technician ID is written back to Frappe

  Ops then set the zone, hours and training, as for any new technician.

- **A number another active technician already uses** is not created. It becomes a Task for ops.
- **A change in Frappe** (name, mobile, branch) updates the console. A relieving date switches the technician off at the
  start of the next day, using the console's own switch-off, which moves their later visits to the tray.
- **A relieving date set ahead, with visits booked after it,** puts a Task on the board straight away.
- **Care and office staff** are matched to console staff by company email. Care's leave and weekly offs follow them.
- **Existing technicians** are created in Frappe once, by the setup script, linked to their console ID. HR then fills
  in PAN, UAN, bank details, date of birth, joining date and salary.

### 2. Leave (both ways)

**Console to Frappe.** Leave recorded or approved in the console becomes an approved, submitted Leave Application:

- It carries the type, the dates, and the half day where part-day leave covers 4 hours or more of that day's working
  hours (Settings · Visits, "Half-day leave").
- Part-day leave under 4 hours stays in the console.
- Days past the person's balance go as a second, unpaid application, split again where an allocation ends. A day no
  allocation of the kind covers yet waits for one; it is not sent as unpaid.
- Only days no other approved leave covers are sent: Frappe holds one leave a day. Where Frappe already holds the same
  days for the person, the two are linked, not duplicated. When the leave that covered the days is cancelled, the
  other leave goes again.
- A rejected application is not leave.
- Leave taken back in the console cancels its applications.
- The console's note is not sent: it may be personal. Frappe's description reads "Recorded in the console".

**Frappe to console.** A Leave Application submitted in Frappe for a linked technician or Care member becomes leave in
the console:

- For technicians it is recorded as if ops had recorded it, so jobs already booked wait on Tasks to be moved
  (ADR 0074).
- A half day from Frappe blocks the whole day, because Frappe does not say which half.
- Cancelling it in Frappe takes it back in the console.

**The tech app** asks for the leave type (Casual, Sick, Privilege or Unpaid) and shows the balance left of each, read
from Frappe through mm-api. Ops can change the type when they approve on Tasks. Care team leave recorded in the console
takes a type the same way.

**Weekly offs.** A change to a technician's week, or to a Care member's days off, reassigns their field holiday list
from the day it takes effect.

### 3. Attendance (console to Frappe, for information)

Each night, each linked technician with visit check-ins that day gets two Employee Checkins:

- in, at the first check-in
- out, at the last visit's end

Neither carries a place: where the phone stood is the client's door, which the console blanks on its own clock and on
erasure (ADR 0094), and Frappe would keep it for good.

Days without visits get nothing, and nothing is deducted for them.

### 4. Visit pay and holiday pay (console to Frappe)

- **When:** on the 1st of each month, and whenever Finance presses _Send to payroll_ on the Technician pay page.
- **Visit pay:** mm-api sends each technician's total from the month's statement as one Visit pay Additional Salary.
  Sending again replaces the month's figure until the month's payroll is submitted. After every line the console asks
  whether the payslip carries it, and tells Finance where it does not.
- **Holiday pay:** a day's pay for each national holiday the person worked. Worked means a check-in that day for
  technicians, and a working day not off or on leave for Care. The amount is the person's base from Frappe ÷ days in the
  month.
- **Lines with no rate in force** are not sent. The page names them for Finance to set.
- **A statement that changes after the payroll is submitted** sends the difference with the next month, as Arrear. The
  difference is from what the payslip pays, whatever its lines say since.

### 5. Expense reimbursements (Zoho Expense to Frappe, then back)

1. **Collected** at the same times as visit pay. These go in:
   - reports approved in Zoho Expense by the last day of the month and not yet reimbursed
   - each matched to an employee by the Zoho Expense user on their Frappe record, or by email
   - summed per person into one Expense reimbursement line, with the report numbers in its remarks
2. **One month each.** A report is held to a month before its line is sent, and goes in another only once Frappe answers
   that the first does not hold it.
3. **Unmatched submitters** become a Task for Finance.
4. **Marked reimbursed:** once the salary payout is recorded, each report that the paid payslips carried is marked
   reimbursed in Zoho Expense, against that month's payroll.
5. **In Books:** Zoho Expense has already posted each report as an expense owed to the employee, so the payroll journal
   clears what is owed rather than booking the expense a second time.

### 6. Payroll to Books

**When the owner submits the month's payslips** (Submit Salary Slip, on the Payroll Entry), mm-api reads its submitted payslips and posts one journal to
Books, referenced "Payroll YYYY-MM". The reference is what stops the same month being posted twice.

| Debit                                                        | Credit                                              |
| ------------------------------------------------------------ | --------------------------------------------------- |
| Salaries and Employee Wages (gross pay, less reimbursements) | PF payable (employee's, employer's, EDLI and admin) |
| Employer's PF, ESI and LWF (expense)                         | ESI payable (0.75% and 3.25%)                       |
| Employee reimbursements owed (the reports paid)              | LWF payable (employee's and employer's)             |
|                                                              | TDS on salaries payable                             |
|                                                              | Salaries payable (net pay)                          |

**When the bank payment is submitted in Frappe** (its Bank Entry from the Payroll Entry), mm-api posts the payout:
Salaries payable to the company's bank account (4242595000001689024), on the payment date. Frappe produces the bank's
bulk-payment file from the same run.

### 7. Payslips in the tech app

The tech app gains a Pay section, with each month's slip (month and net pay) and its PDF. These are read from Frappe
through mm-api when opened, never stored, as Books invoices are for clients. Email copies go as Frappe sends them.

## Console changes (one PR)

- **Migration:**
  - Technicians: their Frappe employee.
  - Technician leave and Care leave:
    - the leave type
    - their Frappe applications
    - the last sync and its error, if any
  - Leave requests: the type asked for.
  - A small table of each sync's last-seen point.
- **Provider** `src/providers/hr/`:
  - Frappe and stand-in versions, chosen by `HR_PROVIDER`.
  - Secrets: `FRAPPE_URL`, `FRAPPE_API_KEY`, `FRAPPE_API_SECRET`, `FRAPPE_WEBHOOK_SECRET`.
  - A Zoho Expense client on the existing Zoho requester, with its own refresh token and org ID.
- **Webhook route** `/api/hooks/frappe`:
  - checks the signature in constant time
  - ignores the integration user's own writes
  - is idempotent on each document's version
- **Queue messages** for leave pushes and cancels, and for employee links.
- **Scheduled jobs:**
  - hourly reconcile
  - nightly attendance and relieving dates
  - the 1st-of-month payroll inputs
- **Books provider:** journals. The Worker's Books token needs `ZohoBooks.accountants.CREATE` added.
- **Tech app:** leave type and balances on the leave screen; the Pay section.
- **Console:**
  - the leave type on Tasks approvals and on Care team leave
  - _Send to payroll_ and the month's status on Technician pay
  - the Frappe link on a technician's page
- **Docs:** ADRs for the sync and the payroll journal; provisioning steps; go-live items.

## Owner actions

1. **Company IDs:** PAN, TAN, PF establishment code and ESIC registration number, into Frappe or sent to me.
2. **The integration user** for the Worker. I'll give the steps, and its key goes straight into wrangler, never into a
   file in the repository.
3. **Two Zoho tokens**, from codes made in the Self Client (I'll give the scopes):
   - a new one for Zoho Expense
   - the Books one remade with journals added
4. **Each person's HR details in Frappe:** joining date, date of birth, PAN, UAN, bank account and base salary. HR enters
   them, or I import a sheet.
5. **Two-factor sign-in** set up at the next sign-in.

## Settled with the owner after the first draft

1. **First month:** December 2026, run and paid by 7 January 2027. Setup and testing on test employees happen in
   December.
2. **Bank:** Kotak. Frappe makes Kotak's bulk-payment file.
3. **Headcount:** under 10. No statutory bonus. ESI is registered regardless, so it is deducted as planned.

## Open: for the CA and counsel (not blocking the setup)

1. **Visit pay.** Is it wages (piece rate) for PF and ESI? India Payroll leaves one-off additions out of ESI wages. Delhi
   pays leave at the last three months' average daily wage (s.23), which would include visit pay.
2. **ESI wage basis.** India Payroll counts Basic alone, and PF on every earning up to the ceiling. Under the labour
   codes, an allowance such as Special may count as wages, which moves ESI coverage near Rs 21,000.
3. **Gratuity.** Accrue it monthly in Books (4.81% of Basic) or book it when paid?
4. **Haryana LWF.** The state set Rs 35 and Rs 70 from 1 January 2026. India Payroll's table still has Rs 34 and Rs 68.
5. **Leave laws:**
   - UP's sick-leave minimum: not found in the Act's text; some summaries say 15 days against this policy's 7.
   - Haryana's shop law after its November 2025 amendment.
6. **Technician hours.** A shift of 9:00 to 20:00 spreads over 11 hours, against the states' daily-hours and
   spread-over limits.

## Left to the builder

- **Books accounts.** The exact Books account IDs. Any missing payable accounts (PF, ESI, LWF, salaries payable) are
  created under Other Current Liability and listed in the PR note.
- **India Payroll and reimbursements.** Whether India Payroll counts the reimbursement line in PF wages. To be tested on
  a test employee's slip. If it does, reimbursements are paid as their own line in the bank file instead of on the
  slip.
- **Mechanics:**
  - retry back-off
  - how long balances are cached for the tech app
  - the bank file's format, once the bank is known
