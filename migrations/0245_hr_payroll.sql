-- Migration number: 0245
-- Each month's visit pay and holiday pay sent to Frappe HR's payroll (docs/hr/frappe-hr-design.md, "Visit pay and
-- holiday pay"): when it last went, who sent it, and what was held back for Finance to settle. A new table alone: the
-- Worker already deployed reads and writes none of it.

CREATE TABLE hr_payroll_sends (
  -- India's month the pay is for, YYYY-MM.
  month TEXT PRIMARY KEY,
  -- When it last went to Frappe.
  sent_at TEXT NOT NULL,
  -- The Access identity of whoever sent it, or "cron" for the send on the 1st.
  sent_by TEXT NOT NULL,
  -- How many lines Frappe took new or changed.
  lines_sent INTEGER NOT NULL CHECK (lines_sent >= 0),
  -- The technicians with visits at no rate in force, a JSON array of names: those visits' pay was held back.
  without_rate TEXT NOT NULL,
  -- The technicians with pay and no Frappe employee, a JSON array of names: their pay was held back.
  not_in_frappe TEXT NOT NULL
);
