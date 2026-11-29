# 0338. Frappe HR: people and leave kept in step with the console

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
5. **Leave both ways, linked.** Leave recorded or approved in the console goes as an approved application of its kind;
   part of a day counts as half a day from 4 hours of that day's working hours and not at all below; days past a
   balance go as unpaid leave; leave Frappe holds for the same days is linked, not sent again. Leave entered in Frappe is
   recorded as ops record it (half a day keeps the whole day), and cancelled there it is taken back. `hr_leave_links`
   joins each leave to its applications, so neither side records anything twice.
6. **Each person's weekly off** picks a field holiday list in Frappe ("Field: off <day>"), so a day off is never
   counted as leave.
7. **The kind of leave** is chosen where it is asked for or recorded, and ops may change it on approving; an ask without
   one, from a phone on the release before, is taken as casual.

## Consequences

- Production stays at `HR_PROVIDER` `none` until the owner's go (docs/go-live.md).
- A second weekly day off stays in the console alone: Frappe holds one holiday list a person.
- Leave that ended before last month began is past payroll's reach and is not sent.
- Payroll's money (visit pay, attendance, expenses, Books, payslips) follows in the next PR, on the same provider.
- Tests: `test/worker/hr/`, `test/worker/platform/guard-vendors.test.ts`, `test/node/tooling/frappe-setup-plan.test.ts`,
  `e2e/tech/mine.e2e.ts`, `e2e/ops/tasks-decisions.e2e.ts`, `e2e/ops/messages.e2e.ts`.
