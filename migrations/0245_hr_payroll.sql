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

-- Each Zoho Expense report paid with salary (docs/hr/frappe-hr-design.md, "Expense reimbursements"): the month whose
-- payroll it went in, so no report is sent twice, and when Zoho Expense was told it was paid.
CREATE TABLE hr_reimbursements (
  -- Zoho Expense's ID for the report.
  report_id TEXT PRIMARY KEY,
  -- Its number, e.g. ER-00012, as the person and Finance know it.
  report_number TEXT NOT NULL,
  -- The Frappe employee it is owed to.
  employee_id TEXT NOT NULL,
  -- India's month whose payroll it went in, YYYY-MM.
  month TEXT NOT NULL,
  -- What was owed, in paise.
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  -- When it was sent to payroll.
  sent_at TEXT NOT NULL,
  -- When Zoho Expense was told it was paid; NULL until the month's salaries are.
  reimbursed_at TEXT
);

-- A month's reports, which the payout marks reimbursed.
CREATE INDEX hr_reimbursements_by_month ON hr_reimbursements (month);

-- Each month's payroll posted to Zoho Books (docs/hr/frappe-hr-design.md, "Payroll to Books"): its journal, and the
-- salaries' payout, so neither is posted twice.
CREATE TABLE hr_payroll_postings (
  -- India's month the payroll pays, YYYY-MM.
  month TEXT PRIMARY KEY,
  -- Frappe's Payroll Entry for it.
  payroll_entry TEXT NOT NULL UNIQUE,
  -- Books' journal of the payroll, and when it was posted.
  journal_id TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  -- Books' journal of the salaries paid out, and India's date they were; NULL until then.
  payout_journal_id TEXT,
  paid_date TEXT
);
