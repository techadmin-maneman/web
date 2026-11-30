// The fields the console adds to the Frappe HR site, and the webhooks that tell it of changes there
// (docs/hr/frappe-hr-design.md, "Integrations"), as scripts/ops/setup-frappe.ts writes them.

import type { Doc, DocStep } from "./frappe-setup-plan.ts";

export function customFields(): DocStep[] {
  const fieldOf = (dt: string, fieldname: string, insert_after: string, doc: Doc): DocStep => ({
    doctype: "Custom Field",
    name: `${dt}-${fieldname}`,
    doc: { dt, fieldname, insert_after, ...doc },
  });
  const field = (fieldname: string, insert_after: string, doc: Doc) =>
    fieldOf("Employee", fieldname, insert_after, doc);
  return [
    field("mm_console_role", "designation", {
      label: "Console role",
      fieldtype: "Select",
      options: "\nTechnician\nCare\nOffice",
      description: "What the console does with this person: a technician's work, or Care's rota.",
    }),
    field("mm_technician_id", "mm_console_role", {
      label: "Console technician ID",
      fieldtype: "Data",
      read_only: 1,
      unique: 1,
      no_copy: 1,
    }),
    field("mm_test_employee", "mm_technician_id", {
      label: "Test employee",
      fieldtype: "Check",
      description: "Staging's console reads and writes only test employees. Delete them after testing.",
    }),
    field("mm_zoho_expense_user", "mm_test_employee", { label: "Zoho Expense user", fieldtype: "Data" }),
    // The console leave and day an application was sent for, so a retry finds the one an earlier try made.
    fieldOf("Leave Application", "mm_console_leave", "description", {
      label: "Console leave",
      fieldtype: "Data",
      read_only: 1,
      no_copy: 1,
      search_index: 1,
    }),
    // The employee's Test tick, carried on each application: a webhook's condition sees the document alone.
    fieldOf("Leave Application", "mm_test_employee", "mm_console_leave", {
      label: "Test employee",
      fieldtype: "Check",
      fetch_from: "employee.mm_test_employee",
      read_only: 1,
    }),
    // The same on each payslip, which production's payroll webhook passes over.
    fieldOf("Salary Slip", "mm_test_employee", "employee", {
      label: "Test employee",
      fieldtype: "Check",
      fetch_from: "employee.mm_test_employee",
      read_only: 1,
    }),
    // What the console sent each line for ("visit-pay:<technician>:<month>"), so sending again replaces it.
    fieldOf("Additional Salary", "mm_console_ref", "amount", {
      label: "Console line",
      fieldtype: "Data",
      read_only: 1,
      no_copy: 1,
      search_index: 1,
    }),
  ];
}

/** Each event the console hears, for one console: staging hears only test employees, production everyone else. */
export function webhooks(console: "staging" | "production", url: string): DocStep[] {
  const testOnly = console === "staging" ? "== 1" : "!= 1";
  const events: readonly [string, string, string][] = [
    ["Employee", "after_insert", `doc.mm_test_employee ${testOnly}`],
    ["Employee", "on_update", `doc.mm_test_employee ${testOnly}`],
    ["Leave Application", "on_submit", `doc.mm_test_employee ${testOnly}`],
    ["Leave Application", "on_cancel", `doc.mm_test_employee ${testOnly}`],
    // Payroll reaches Books from production alone: each payslip submitted, and the bank payment of a Payroll Entry.
    ...(console === "production"
      ? ([
          ["Salary Slip", "on_submit", "doc.mm_test_employee != 1"],
          ["Journal Entry", "on_submit", 'doc.voucher_type == "Bank Entry"'],
        ] satisfies [string, string, string][])
      : []),
  ];
  return events.map(([doctype, event, condition]) => ({
    doctype: "Webhook",
    name: `Console (${console}): ${doctype} ${event}`,
    doc: {
      webhook_doctype: doctype,
      webhook_docevent: event,
      condition,
      request_url: url,
      request_method: "POST",
      request_structure: "JSON",
      enable_security: 1,
      timeout: 5,
      // The console fetches the document itself, so the body only names it.
      webhook_json: '{"doctype": "{{ doc.doctype }}", "name": "{{ doc.name }}", "modified": "{{ doc.modified }}"}',
      webhook_headers: [{ key: "Content-Type", value: "application/json" }],
    },
  }));
}
