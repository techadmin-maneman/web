# Frappe HR Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task
> (the owner's rule: one worktree, no agents but the reviewers). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Frappe HR set up on the owner's site, and the console kept in step with it: people and leave both ways in
PR 1, and payroll's money (visit pay, attendance, expenses, Books, payslips) in PR 2.

**Architecture:**

- mm-api talks to Frappe through a new HR provider (`src/providers/hr/`, Frappe and stand-in versions), as it talks to
  Books.
- Frappe tells mm-api of changes by signed webhook (`/api/hooks/frappe`). The route answers at once and applies the
  change in `waitUntil`.
- mm-api's writes to Frappe are marked pending in D1 and pushed straight away. A 5-minute job pushes whatever is still
  pending, and an hourly job reconciles anything a webhook missed.

**Tech Stack:** Cloudflare Workers (Hono, zod-openapi, D1), Preact apps, Frappe v16 REST API, Node scripts
(`node --env-file`).

**Spec:** `docs/hr/frappe-hr-design.md` (approved 29 November 2026).

**Split from the spec:** two PRs rather than one, so each review round stays small.

- **PR 1** is needed for December's testing.
- **PR 2** is needed before the first run, 1–7 January 2027.

**One change from the spec:** existing technicians are not created in Frappe by the setup script. HR adds every real
person in Frappe for December, and mm-api links a Frappe Technician to an unlinked console technician with the same
mobile number. Production's technicians link this way at its release.

## Global Constraints

- **Leave:**
  - Frappe's leave type names, exactly: `Casual Leave`, `Sick Leave`, `Privilege Leave`, `Leave Without Pay`. The
    console's codes are `casual`, `sick`, `privilege`, `unpaid`.
  - Leave figures: Privilege 15 a year (1.25 on the 1st of each month, at most 45 held, paid out on leaving); Casual 10;
    Sick 7 (neither carries over); Maternity 182; Paternity 5; Compensatory off lapses after 60 days.
  - The leave year is the calendar year.
  - Part-day leave counts as a half day when it covers at least 240 minutes of that day's working hours. Shorter
    part-day leave is never sent to Frappe.
- **Webhook signature:** the `X-Frappe-Webhook-Signature` header is base64(HMAC-SHA256(secret, raw body)), checked in
  constant time.
- **Staging** uses `HR_PROVIDER=frappe` with `FRAPPE_TEST_EMPLOYEES_ONLY=true`. No read is applied and no write is made
  for an employee without _Test employee_ ticked. **Production** keeps `HR_PROVIDER=none` until the owner's go.
- **Secrets:** `FRAPPE_URL`, `FRAPPE_API_KEY`, `FRAPPE_API_SECRET` and `FRAPPE_WEBHOOK_SECRET` are wrangler secrets.
  The setup script reads `.env.frappe` only, and no value is ever printed.
- **The console's leave note** is never sent to Frappe. Its description is `Recorded in the console`.
- **Migrations** add only new tables and columns, so the release before reads none of them (`docs/migrations.md`).
- **UI and copy:**
  - Every UI part comes from `packages/ui`.
  - Copy is tight and premium, with no system explanations.
  - Code comments carry no audit IDs or dates.
- **Before review:** `npm run lint`, `npm run check:dead`, `npm run typecheck` and the touched tests, then four
  reviewers per `.claude/rules/review-before-push.md`.

## Review Focus

1. **Leave over a weekly off or holiday:** Frappe counts fewer days than the console's span. The past-balance split
   must use Frappe's own count (`get_number_of_leave_days`), not the date span. Test in Task 6.
2. **The same leave arriving twice** (webhook and reconcile, or a retry after a timeout) records once: idempotent on the
   application name through `hr_leave_links`. Tests in Tasks 6 and 7.
3. **Leave pending sync for a technician switched off or deleted in the console:** the push marks an error and moves
   on, and never throws the batch. Test in Task 6.
4. **Frappe down or refusing** (5xx, or 417 ValidationError): the row stays pending with `hr_error` set. One staff task
   for operations once a row has been pending 24 hours. Test in Task 6.
5. **Staging touching a real employee:** the test-only guard sits in the provider, so no caller can skip it. Tests in
   Task 3, for every write and every apply.

---

## PR 1: people and leave (`feat/hr-leave-sync`, from origin/main)

### Task 1: Frappe setup script

**Files:**

- Create: `scripts/lib/frappe-client.ts`, `scripts/lib/frappe-setup-plan.ts`, `scripts/ops/setup-frappe.ts`,
  `.env.frappe.example`
- Modify: `docs/env-files.md` (a row for `.env.frappe`)
- Test: `test/node/tooling/frappe-setup-plan.test.ts`

**Interfaces:**

- Produces:
  - `frappeClient(env): { get(path), list(doctype, filters, fields), upsert(doctype, name, doc), submit(doctype, name), cancel(doctype, name), remove(doctype, name), call(method, args) }`
  - `frappeSetupPlan(input: { company: string; cities: readonly string[]; year: number }): readonly SetupStep[]`, where
    `SetupStep = { doctype: string; name: string; doc: Record<string, unknown>; submit?: true; removeIfUnused?: true }`

- [ ] **Step 1: Write the failing test.** `frappeSetupPlan` returns:
  - Leave Types with the figures above (Privilege `is_earned_leave: 1, earned_leave_frequency: "Monthly",
rounding: 0.25, is_carry_forward: 1, maximum_carry_forwarded_leaves: 45`; Casual `is_carry_forward: 0`).
  - A Leave Policy "Company leave policy" with those annual allocations.
  - Holiday Lists `Office 2026` (Sundays and 25 December 2026) and `Field: off <weekday>` for 0–6, each holding only its
    weekly off for 2026-12-01 to 2027-12-31.
  - A Salary Structure "Monthly salary": Basic `base * .5`, HRA `B * .4`, Special Allowance `base - B - HRA`.
  - Salary Components Visit pay, Holiday pay and Expense reimbursement. Expense reimbursement has
    `is_tax_applicable: 0`; Visit pay and Holiday pay have `depends_on_payment_days: 0`.
  - A Payroll Period FY 2026-27, and an Income Tax Slab from 2026-04-01 copying 2025's.
  - Custom Fields on Employee: `mm_console_role`, `mm_technician_id`, `mm_test_employee`, `mm_zoho_expense_user`.
  - A role `Payroll Approver`.
  - A Webhook pair per event in the spec's table. The staging one has condition `doc.mm_test_employee == 1`, or
    `frappe.db.get_value("Employee", doc.employee, "mm_test_employee") == 1` for a document that is not an Employee.
    Each has request structure JSON `{"doctype","name","modified"}` and security on.
- [ ] **Step 2: Run** `npx vitest run test/node/tooling/frappe-setup-plan.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the client and the plan.** The client uses `fetch` with `Authorization: token key:secret`
      from `process.env`, and never logs a header. `setup-frappe.ts --check` prints each step as `same`, `create`,
      `update` or `remove`; with no flag it applies them.
  - Also applied by the script, not the plan: departments, designations and employment types pared to the spec's
    lists, each removed only when no Employee names it; HR and Payroll Settings; India Payroll's toggles; System
    Settings (2FA for the roles, password strength 3, 5 attempts, sessions 8 h); Expense Claim and Employee Advance
    permissions taken from every role, and the Expenses workspace hidden.
  - The owner's "Corporate leave policy" is cancelled; nobody holds it.
  - The 2027 Gurgaon list is renamed `Office 2027`.
  - The Payroll Approver role gets submit on Payroll Entry and Salary Slip, and HR Manager loses it.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Run** `node --env-file=.env.frappe scripts/ops/setup-frappe.ts --check`, read the diff, then run it
      without `--check`. A second `--check` must print only `same`.
- [ ] **Step 6: Commit** `feat(hr): a re-runnable Frappe HR setup`.

### Task 2: Migration and settings

**Files:**

- Create: `migrations/0242_hr_sync.sql`
- Modify:
  - `src/config/environments.ts`: `HR_PROVIDER: ["frappe", "stub", "none"]`
  - `src/config/settings.ts`: `FrappeSettings`
  - `wrangler.jsonc`: local `stub`, staging `frappe`, production `none`, and `FRAPPE_TEST_EMPLOYEES_ONLY`
  - `.dev.vars.example`
  - `docs/schema.md`
- Test: `test/worker/hr/settings.test.ts`

**Interfaces:**

- Produces: `settings.frappe: { url: string; apiKey: string; apiSecret: string; webhookSecret: string | null; testOnly: boolean } | null`,
  present when `HR_PROVIDER` is `frappe`.
- Migration 0242:
  - `technicians.hr_employee TEXT`, unique where not null
  - `technician_leave`, `care_leave`: `leave_type TEXT CHECK (leave_type IN ('casual','sick','privilege','unpaid'))`,
    `hr_synced_at TEXT`, `hr_error TEXT`, `hr_pending_since TEXT`
  - `leave_requests.leave_type`, with the same check
  - `CREATE TABLE hr_leave_links (application TEXT PRIMARY KEY, leave_kind TEXT NOT NULL CHECK (leave_kind IN ('technician','care')), leave_id TEXT NOT NULL, part TEXT NOT NULL CHECK (part IN ('typed','unpaid')), from_frappe INTEGER NOT NULL, linked_at TEXT NOT NULL)`
  - `CREATE TABLE hr_sync_marks (kind TEXT PRIMARY KEY, seen_until TEXT NOT NULL)`

- [ ] **Step 1: Write the failing test.** `frappe` without `FRAPPE_URL` is a settings problem.
      `FRAPPE_TEST_EMPLOYEES_ONLY` must be `"true"` on staging and absent on production (the release check reads it).
- [ ] **Step 2: Run** `npx vitest run test/worker/hr/settings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, following `readRazorpay` in `settings.ts`.
- [ ] **Step 4: Run** the test and `npm run check:migrations`, if the script exists; otherwise
      `node scripts/ci/lint.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): HR provider settings and the sync's columns`.

### Task 3: The HR provider

**Files:**

- Create: `src/providers/hr/index.ts`, `src/providers/hr/frappe.ts`, `src/providers/hr/stub.ts`
- Modify: `src/dependencies.ts` (a lazy `hr`, beside `books`)
- Test: `test/worker/hr/frappe-provider.test.ts`

**Interfaces:**

- Produces (in `index.ts`):

```ts
export type HrLeaveType = "casual" | "sick" | "privilege" | "unpaid";
export interface HrEmployee {
  id: string; name: string; mobile: string | null; branch: string | null;
  role: "technician" | "care" | "office" | null; technicianId: string | null; email: string | null;
  active: boolean; relievingDate: string | null; test: boolean; modified: string;
}
export interface HrLeave {
  id: string; employeeId: string; type: HrLeaveType; from: string; to: string; halfDayOn: string | null;
  cancelled: boolean; byIntegration: boolean; modified: string;
}
export interface HrProvider {
  employee(id: string): Promise<HrEmployee | null>;
  employeesChangedSince(since: string): Promise<HrEmployee[]>;
  linkTechnician(employeeId: string, technicianId: string): Promise<void>;
  leave(id: string): Promise<HrLeave | null>;
  leaveChangedSince(since: string): Promise<HrLeave[]>;
  balances(employeeId: string, on: string): Promise<Record<Exclude<HrLeaveType, "unpaid">, number>>;
  leaveDays(employeeId: string, from: string, to: string, halfDayOn: string | null): Promise<number>;
  submitLeave(input: { employeeId: string; type: HrLeaveType; from: string; to: string; halfDayOn: string | null }): Promise<string>;
  cancelLeave(applicationId: string): Promise<void>;
  assignHolidayList(employeeId: string, list: string, from: string): Promise<void>;
}
export class HrRefused extends Error { constructor(readonly reason: "not_test" | "validation" | "unavailable", message: string) }
export function createHrProvider(kind: "frappe" | "stub" | "none", settings: FrappeSettings | null, deps: { fetch: typeof fetch; log: Log }): HrProvider;
export async function signedByFrappe(secret: string, body: string, signature: string): Promise<boolean>;
```

- [ ] **Step 1: Write the failing tests:**
  - `submitLeave` posts a Leave Application with `status: "Approved"`, `description: "Recorded in the console"`,
    `half_day: 1, half_day_date` when `halfDayOn` is set, then submits it.
  - With `testOnly`, every write and `employee()` for a non-test employee throws `HrRefused("not_test")`. Review Focus 5.
  - A 417 is `HrRefused("validation")` carrying Frappe's message; a 5xx is `"unavailable"`.
  - `signedByFrappe` accepts the base64 HMAC of a known body and refuses one altered byte.
- [ ] **Step 2: Run** `npx vitest run test/worker/hr/frappe-provider.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Frappe's API is read through `vendor-fetch.ts` with a 10 s timeout, as Books' is. Leave
      types map through one table to the Global Constraints names. The stub keeps employees and leave in memory, for local
      runs and the worker tests.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): the Frappe HR provider`.

### Task 4: Employees, from Frappe to the console

**Files:**

- Create: `src/domain/hr/employees.ts`
- Modify: `src/scheduled/cron.ts` (`Needs` gains `"hr"`, plus a job `hr_relieving`, slot `{ hour: 0 }`)
- Test: `test/worker/hr/employees.test.ts`

**Interfaces:**

- Consumes: `addTechnician`, `changeTechnician`, `deactivateTechnician` (`src/domain/dispatch/technician-roster.ts`);
  `writeStaffTask` (`src/domain/ops/staff-tasks.ts`); `HrProvider` (Task 3).
- Produces:
  - `applyEmployee(db, hr, employee: HrEmployee, now: Date): Promise<"linked" | "created" | "updated" | "task" | "ignored">`
  - `switchOffRelieved(db, today: string, now: Date): Promise<number>`

- [ ] **Step 1: Write the failing tests.** For a Technician:
  - not linked, with an unknown mobile: creates an active technician (city from branch, no zone, not trained) and calls
    `linkTechnician`
  - with the mobile of an unlinked technician: links it
  - with the mobile of a linked, different technician: one staff task for operations, nothing created
  - a branch change moves the city
  - a relieving date before today: `switchOffRelieved` switches them off through `deactivateTechnician`
  - a relieving date ahead with visits after it: one staff task naming the count
  - `role` null or `office`: `ignored`
- [ ] **Step 2: Run** `npx vitest run test/worker/hr/employees.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The audit actor is `frappe`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): joiners and leavers come from Frappe`.

### Task 5: The webhook

**Files:**

- Create: `src/routes/hooks/frappe.ts`
- Modify: `src/app.ts` (register it), `src/openapi.ts` if hooks are listed
- Test: `test/worker/hr/frappe-hook.test.ts`

**Interfaces:**

- Consumes: `signedByFrappe`, `applyEmployee`, `applyFrappeLeave` (Task 7); `webhookRefused` and `webhookTaken`
  (`src/domain/platform/hook-alerts.ts`).
- Produces: `POST /api/hooks/frappe`, taking `{ doctype, name, modified }`:
  - 404 with no `FRAPPE_WEBHOOK_SECRET`
  - 401 on a bad signature
  - 200 otherwise, with the work in `waitUntil`: fetch the document, then apply it

- [ ] **Step 1: Write the failing tests:**
  - an unsigned or altered body is 401, and raises the refused alert
  - a signed Employee event calls `applyEmployee` with the fetched employee
  - a signed Leave Application whose `byIntegration` is true is ignored
  - a body over 64 KB is refused as unsigned
- [ ] **Step 2: Run** `npx vitest run test/worker/hr/frappe-hook.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, on the shape of `src/routes/hooks/razorpay.ts` (capped body, constant-time check).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): Frappe's signed webhook`.

### Task 6: Leave, from the console to Frappe

**Files:**

- Create: `src/domain/hr/leave-push.ts`
- Modify:
  - `src/domain/dispatch/leave.ts` (`recordLeave` sets `hr_pending_since` and takes `leaveType`)
  - `src/domain/dispatch/leave-requests.ts` (the request's type carries to the leave)
  - `src/domain/care/cover.ts` (`addLeave` and `deleteLeave` the same)
  - the routes that call them, which push in `waitUntil`
  - `src/scheduled/cron.ts`: `hr_pending`, every 5 at 3
- Test: `test/worker/hr/leave-push.test.ts`

**Interfaces:**

- Produces:
  - `pushLeave(db, hr, kind: "technician" | "care", leaveId: string, now: Date): Promise<"sent" | "not_sent" | "error">`
  - `pushPending(db, hr, now: Date): Promise<number>`
  - `halfDayOf(period: { from_time: string | null; to_time: string | null }, hours: { starts: string; ends: string }): "whole" | "half" | "none"`

- [ ] **Step 1: Write the failing tests:**
  - whole days submit one application, typed, with a link row
  - part-day leave of 4 h of a 9:00–18:00 day is `half`; 3 h 59 m is `none`, marked synced with no application
  - 5 days asked with 3 left in balance, by Frappe's `leaveDays`: submits 3 typed days and the rest as
    `Leave Without Pay`, with two link rows. Review Focus 1.
  - a cancelled leave cancels every linked application
  - a second push of a synced leave submits nothing. Review Focus 2.
  - leave of a deleted technician, or one with no `hr_employee`: `error` with its reason, the batch carrying on. Review
    Focus 3.
  - `HrRefused("unavailable")` keeps it pending with `hr_error`; pending past 24 h writes one staff task, and not two.
    Review Focus 4.
- [ ] **Step 2: Run** `npx vitest run test/worker/hr/leave-push.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** A technician's working hours for a day come from `technician_hours`, or the city's
      hours for one with no rows (`src/domain/dispatch/technician-days.ts`). Leave with no type is sent as `casual`.
- [ ] **Step 4: Run** the test and `npx vitest run test/worker/dispatch/leave-requests.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): leave recorded in the console reaches Frappe`.

### Task 7: Leave, from Frappe to the console, and the hourly reconcile

**Files:**

- Create: `src/domain/hr/leave-pull.ts`, `src/domain/hr/reconcile.ts`
- Modify: `src/scheduled/cron.ts` (`hr_reconcile`, every 60 at 47)
- Test: `test/worker/hr/leave-pull.test.ts`, `test/worker/hr/reconcile.test.ts`

**Interfaces:**

- Produces:
  - `applyFrappeLeave(db, hr, leave: HrLeave, now: Date): Promise<"recorded" | "cancelled" | "ignored">`
  - `reconcile(db, hr, now: Date): Promise<{ employees: number; leave: number }>`

- [ ] **Step 1: Write the failing tests:**
  - an approved application for a linked technician records whole days through `recordLeave` (actor `frappe`), with a
    link row (`from_frappe: 1`); a half day records the whole day
  - for a Care member matched by email, it goes through `addLeave`
  - an application already linked is `ignored`. Review Focus 2.
  - a cancelled one takes the console's leave back
  - jobs on those days come back in the outcome, as ops' own recording does
  - `reconcile` reads from each mark, applies everything, then moves the mark to the latest `modified` seen
- [ ] **Step 2: Run** `npx vitest run test/worker/hr/leave-pull.test.ts test/worker/hr/reconcile.test.ts`. Expected:
      FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): leave entered in Frappe blocks the console's days`.

### Task 8: Weekly offs

**Files:**

- Create: `src/domain/hr/weekly-off.ts`
- Modify: the routes that set `technician_hours` and `care_weekly_off`, which assign in `waitUntil`; `reconcile` checks
  each linked person once a day
- Test: `test/worker/hr/weekly-off.test.ts`

**Interfaces:**

- Produces:
  - `fieldListFor(offDays: readonly number[]): string | null`. One day off gives `Field: off <Weekday>`. Several give
    the first, and the rest are recorded as the Care rota already does. None gives null.
  - `assignWeeklyOff(db, hr, kind, id, from: string): Promise<"assigned" | "no_day_off" | "not_linked">`

- [ ] **Step 1: Write the failing tests:** a technician off on Tuesdays gets `Field: off Tuesday` from the change's
      date; a technician working all seven days is `no_day_off`, with one staff task for operations; a Care member's off
      day follows the same rule.
- [ ] **Step 2: Run** `npx vitest run test/worker/hr/weekly-off.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): each person's weekly off reaches Frappe`.

### Task 9: Leave types and balances on screen

**Files:**

- Modify:
  - `src/routes/tech/leave.ts`: GET returns `balances`; POST takes `leave_type`
  - `apps/tech/src/me/LeaveScreen.tsx` and `apps/tech/src/content.ts`: a type choice and each balance
  - `apps/ops/src/tasks/LeaveDecision.tsx`: the type, changeable before approving
  - `apps/ops/src/care/CareTeam.tsx`: a type on Care leave
  - the technician's page in the console: whether they are linked to Frappe (`hr_employee`), shown only to people
    with Finance access
  - the API schemas (`npm run openapi` regenerates them)
- Test: `test/worker/dispatch/leave-requests.test.ts` (extend), `test/dom/` (the tech leave screen), and an
  `e2e/tech/` spec at 360 and 390 px with text at 130%

**Interfaces:**

- Consumes: `HrProvider.balances` (Task 3), with balances cached 10 minutes in KV per employee.

- [ ] **Step 1: Write the failing tests:**
  - GET `/api/tech/leave` carries `balances: { casual, sick, privilege }`, or `null` when HR is off or Frappe is down;
    the screen then shows no balances and still takes the ask
  - POST without `leave_type` is a 400
  - an ops approval with a changed type records that type
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**, with `packages/ui` parts only. Copy: `Casual`, `Sick`, `Privilege`, `Unpaid`, and
      `<n> days left`.
- [ ] **Step 4: Run** the tests, then `npm run build:ops -- --env local` and the e2e. Take the screenshots for
      ui-guard. Expected: PASS.
- [ ] **Step 5: Commit** `feat(hr): technicians choose a leave type and see what's left`.

### Task 10: Docs, staging, review, push

- [ ] **Docs:**
  - ADR 0339 (HR sync: webhooks as hints, the hourly reconcile, the test-only guard, the 4-hour half day)
  - `docs/provisioning.md`: the integration user, the webhook secret, wrangler secrets
  - `docs/go-live.md`: production's webhooks, `HR_PROVIDER=frappe`, linking by mobile
- [ ] **Staging secrets:** set them from the integration user's key, piped into `wrangler secret put` with no value
      printed.
- [ ] **Staging check, as a real user:**
  1. A test technician is added in Frappe and appears in the console.
  2. They ask for leave in the tech app, ops approve, and the application appears in Frappe.
  3. HR enters leave in Frappe, and the console blocks the day.
  4. The test people are deleted afterwards.
- [ ] **Checks and push:** `npm run lint`, `npm run check:dead`, `npm run typecheck`, then four reviewers in parallel;
      record the gates, push and open the PR.

## PR 2: payroll's money (`feat/hr-payroll`, after PR 1 merges)

### Task 11: Attendance from visit check-ins

- **Create:** `src/domain/hr/attendance.ts`.
  `sendAttendance(db, hr, day: string): Promise<number>` posts Employee Checkins: IN at the day's first `checkins` row
  (never its place, ADR 0094), and OUT at the last visit's outcome. Each is named so a rerun makes none twice.
- **Cron:** `hr_attendance`, slot `{ hour: 23 }`.
- **Tests:** a day with no visits sends nothing; a rerun sends nothing new.

### Task 12: Visit pay and holiday pay

- **Create:** `src/domain/hr/payroll-inputs.ts`.
  `sendPayrollInputs(db, hr, month: string, now): Promise<{ sent: number; withoutRate: string[] }>`
  - Visit pay is one Additional Salary per technician, from the month's statement (`src/domain/money/pay-statement.ts`).
  - Holiday pay is base ÷ days in the month for each national holiday worked.
  - Sending again replaces the month's figures while the slip is a draft; after the slip is submitted, the difference
    goes with the next month as Arrear.
- **Route:** `POST /api/technician-pay/send-to-payroll` (Finance).
- **Screen:** _Send to payroll_ and the month's state on `apps/ops/src/technician-pay/PayStatement.tsx`.
- **Cron:** slot `{ hour: 6 }`, on the 1st.
- **Tests:**
  - a line with no rate is withheld and named
  - a resend before submit replaces the figure
  - a change after submit goes as Arrear
  - the holiday-pay amount for a 31-day month

### Task 13: Zoho Expense reimbursements

- **Create:** `src/providers/expense/` (Zoho, on `zoho-http.ts`, plus a stand-in), and
  `src/domain/hr/reimbursements.ts`.
- **Collect:** `collectReimbursements(db, hr, expense, month)` takes reports approved by the month's end and not yet
  reimbursed, matches them to employees by the Zoho Expense user, then by email, and sends one line per person.
- **Mark:** `markReimbursed(expense, month)` runs on the payout webhook.
- **Tests:** an unmatched submitter becomes one finance staff task; a rerun sends no report twice.
- **First,** on a test employee's slip: whether India Payroll counts the reimbursement in PF wages. If it does, the
  reimbursement moves to its own bank-file line, and the test pins that.

### Task 14: Payroll and payout in Books

- **Modify:** `src/providers/books/` gains `createJournal({ date, reference, notes, lines })`. Its stand-in records
  what it was given.
- **Create:** `src/domain/hr/payroll-books.ts`:
  - `payrollJournal(slips)`: the spec's debit and credit lines, balanced to the paisa
  - `postPayroll(db, books, hr, payrollEntry)`, referenced `Payroll YYYY-MM`, once only
  - `postPayout(db, books, bankEntry)`, to account 4242595000001689024
- **Tests:** the journal balances; a second post of the same month makes no journal; reimbursements debit the owed
  account, not an expense.
- **Accounts:** read Books' accounts once and create any missing payable accounts under Other Current Liability.
  `scripts/release/check-books-setup.ts` checks them.

### Task 15: Payslips in the tech app

- **Route:** `GET /api/tech/payslips` lists the technician's submitted slips (month and net), read from Frappe.
  `GET /api/tech/payslips/pdf?slip=<name>` streams Frappe's PDF and stores nothing (Frappe's names hold slashes).
- **Screen:** a Pay section under Me in `apps/tech/src/me/`.
- **Tests:** a technician reads only their own slips (404 for another's); the screen at 360 and 390 px with text at
  130%.

### Task 16: Docs, owner tokens, review, push

- **PR 2's ADR (the next free number):** the payroll journal, expenses through payroll, payslips read on demand.
- **Provisioning:** the Zoho Expense token's scopes, and Books' token remade with `ZohoBooks.accountants.CREATE`.
- **Staging run:** a test employee's December payroll end to end, with Books and Zoho Expense on stand-ins.
- **Checks, four reviewers, push.**
