-- Migration number: 0244
-- The console kept in step with Frappe HR (docs/hr/frappe-hr-design.md): each technician's Frappe employee, each
-- leave's type and its sync, the Frappe leave applications each leave is, and how far each hourly pass has read.
-- Only new columns and tables: the Worker already deployed reads and writes none of them.

-- The Frappe employee a technician is, e.g. HR-EMP-00002; NULL until linked.
ALTER TABLE technicians ADD COLUMN hr_employee TEXT;
CREATE UNIQUE INDEX technicians_hr_employee ON technicians (hr_employee) WHERE hr_employee IS NOT NULL;
-- India's date Frappe says they leave on, their last day; they are switched off the day after. NULL for none.
ALTER TABLE technicians ADD COLUMN hr_relieving_date TEXT;

-- The kind of leave, as Frappe counts balances; NULL for leave recorded before types, sent as casual.
ALTER TABLE technician_leave ADD COLUMN leave_type TEXT CHECK (leave_type IN ('casual', 'sick', 'privilege', 'unpaid'));
-- When the leave, or its taking back, last reached Frappe; NULL while it waits.
ALTER TABLE technician_leave ADD COLUMN hr_synced_at TEXT;
-- When it began waiting to reach Frappe; NULL for leave from before the sync, which is never sent.
ALTER TABLE technician_leave ADD COLUMN hr_queued_at TEXT;
-- Why Frappe last refused it, in Frappe's words; NULL once it reached Frappe.
ALTER TABLE technician_leave ADD COLUMN hr_error TEXT;
-- When Frappe last refused it, so the hourly retries take the least lately tried first; NULL once it reached Frappe.
ALTER TABLE technician_leave ADD COLUMN hr_tried_at TEXT;

ALTER TABLE care_leave ADD COLUMN leave_type TEXT CHECK (leave_type IN ('casual', 'sick', 'privilege', 'unpaid'));
ALTER TABLE care_leave ADD COLUMN hr_synced_at TEXT;
ALTER TABLE care_leave ADD COLUMN hr_queued_at TEXT;
ALTER TABLE care_leave ADD COLUMN hr_error TEXT;
ALTER TABLE care_leave ADD COLUMN hr_tried_at TEXT;

-- The kind a technician asked for; NULL for an ask from before types.
ALTER TABLE leave_requests ADD COLUMN leave_type TEXT CHECK (leave_type IN ('casual', 'sick', 'privilege', 'unpaid'));

-- The leave just waiting to reach Frappe, which the five-minute pass reads.
CREATE INDEX technician_leave_hr_waiting ON technician_leave (hr_queued_at) WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL;
CREATE INDEX care_leave_hr_waiting ON care_leave (hr_queued_at) WHERE hr_synced_at IS NULL AND hr_queued_at IS NOT NULL;

-- Each Frappe leave application a leave in the console is: one for the days a balance covers, and one unpaid for the
-- rest. A leave entered in Frappe is linked here when the console records it, so it is never recorded twice.
CREATE TABLE hr_leave_links (
  -- Frappe's name for the application, e.g. HR-LAP-2026-00012.
  application TEXT PRIMARY KEY,
  leave_kind TEXT NOT NULL CHECK (leave_kind IN ('technician', 'care')),
  -- technician_leave.id or care_leave.id, as leave_kind says.
  leave_id TEXT NOT NULL,
  part TEXT NOT NULL CHECK (part IN ('typed', 'unpaid')),
  -- 1 for leave entered in Frappe and recorded here; 0 for leave recorded here and sent there.
  from_frappe INTEGER NOT NULL CHECK (from_frappe IN (0, 1)),
  linked_at TEXT NOT NULL,
  -- When the leave was deleted in the console, so its application waits to be cancelled in Frappe; NULL otherwise.
  cancel_queued_at TEXT,
  -- Why Frappe last refused that cancel, in Frappe's words; NULL until it does.
  cancel_error TEXT
);

CREATE INDEX hr_leave_links_by_leave ON hr_leave_links (leave_kind, leave_id);
-- The applications waiting to be cancelled, which the five-minute pass reads.
CREATE INDEX hr_leave_links_cancelling ON hr_leave_links (leave_kind, leave_id) WHERE cancel_queued_at IS NOT NULL;

-- How far the hourly pass has read Frappe's changes, by what it reads: employees, or leave.
CREATE TABLE hr_sync_marks (
  kind TEXT PRIMARY KEY CHECK (kind IN ('employees', 'leave')),
  -- The latest `modified` Frappe gave a document the pass applied, in Frappe's own form and its site's clock.
  seen_until TEXT NOT NULL
);
