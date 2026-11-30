# 0339. Frappe HR: people and leave kept in step with the console

- Status: accepted
- Date: 2026-11-30
- Topic: Field work

## Context

The owner chose Frappe HR (on Frappe Cloud) for staff records, leave and payroll, keeping Zoho Books and Zoho Expense
(docs/hr/frappe-hr-design.md, approved 29 November 2026). Technicians' leave is the console's: booking and dispatch keep
off the days a technician is away ([0062](0062-leave-on-the-dispatch-board.md)), technicians ask from their phones and
ops approve on Tasks. Frappe needs the same leave for balances and unpaid days, and holds who joins and leaves. Staging
and production share the one Frappe site.

## Decision

1. **mm-api talks to Frappe** through an HR provider (`src/providers/hr/`): `HR_PROVIDER` is `frappe`, `stub` or
   `none`, with the site, the console's own integration user's API key (HR Manager, HR User and Leave Approver, never
   System Manager) and a webhook secret as Worker secrets.
2. **Webhooks are hints.** Frappe signs each delivery (base64 HMAC-SHA256 of the body) and names a document only; the
   console fetches it from Frappe and applies it after answering. Frappe gives up after three quick tries, so an hourly
   pass reads what changed since its mark (`hr_sync_marks`) and applies it, and sends again what Frappe refused.
3. **Staging touches Test employees alone.** `FRAPPE_TEST_EMPLOYEES_ONLY` is required on staging and refused in
   production. The provider refuses to read or write any other employee before anything is written, so no caller can
   step around it; staging's webhooks fire for Test employees only.
4. **Joiners start in Frappe.** A Technician added there appears in the console, or is linked to the console
   technician with their number; name, number and branch follow. A relieving date switches them off the day after.
   What the console cannot settle (a number another technician holds, visits past someone's last day, someone with no
   weekly day off) is a task for Operations, once while it is open.
5. **Leave both ways, linked.** Leave recorded or approved in the console goes as an approved application of its kind:
   - part of a day counts as half a day once it covers ops' share of that day's working hours (`half_day_leave_hours`,
     4 until changed), and not at all below;
   - days past a balance go as unpaid leave, split where an allocation ends; where no allocation of the kind covers a
     day yet, the leave waits for one rather than going unpaid;
   - only the days no other approved leave in Frappe covers are sent, as Frappe holds one leave a day; once that other
     leave is cancelled, the leave beside it is sent again;
   - each application carries the console's leave and its first day (`mm_console_leave`), so a try that stopped part
     way is finished by the next, not repeated;
   - rejected applications are not leave.

   Leave entered in Frappe is recorded as ops record it (half a day keeps the whole day), and cancelled there it is
   taken back. `hr_leave_links` joins each leave to its applications, so neither side records anything twice; leave
   deleted in the console queues its applications to be cancelled in Frappe.

6. **Each person's weekly off** picks a field holiday list in Frappe ("Field: off <day>"), so a day off is never
   counted as leave.
7. **The kind of leave** is chosen where it is asked for or recorded, and ops may change it on approving; an ask without
   one, from a phone on the release before, is taken as casual.

## Consequences

- Production's `HR_PROVIDER` is `frappe` (owner, 30 November 2026), live with production's release; its webhooks are
  made once that release is serving (docs/go-live.md).
- Staging and production share the one integration user and key (owner, 30 November 2026). Staging is held to its Test
  employees by the console's own guard: every read and write checks the employee first, and a pay line is only ever
  found by its own employee (ADR 0341). Anyone with staging's secrets holds production's Frappe access, so the key is
  kept as production's.
- A second weekly day off stays in the console alone: Frappe holds one holiday list a person.
- Leave that ended before last month began is past payroll's reach and is not sent; its taking back still is.
- Leave approved in December for January waits, with a task for Operations after a day, until 2027's allocation is
  made on or after 1 January.
- Payroll's money (visit pay, attendance, expenses, Books, payslips) follows in the next PR, on the same provider.
- Tests: `test/worker/hr/`, `test/worker/platform/guard-vendors.test.ts`, `test/node/tooling/frappe-setup-plan.test.ts`,
  `e2e/tech/mine.e2e.ts`, `e2e/ops/tasks-decisions.e2e.ts`, `e2e/ops/messages.e2e.ts`.
