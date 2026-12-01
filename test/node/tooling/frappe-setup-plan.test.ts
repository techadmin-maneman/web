// What the Frappe HR setup asks the site to hold (scripts/lib/frappe-setup-plan.ts): the leave policy, holidays, salary
// structure and webhooks docs/hr/frappe-hr-design.md sets out.

import { describe, expect, it } from "vitest";
import { INTEGRATION_ROLES } from "../../../scripts/lib/frappe-integration-user.ts";
import {
  CONSOLE_ROLE,
  FIELD_LISTS,
  fieldListName,
  frappeSetupPlan,
  weeklyOffDates,
  type DocStep,
} from "../../../scripts/lib/frappe-setup-plan.ts";

const plan = frappeSetupPlan({
  company: "Mane Man",
  abbr: "MM",
  cities: ["Gurgaon", "Delhi", "Noida", "Ghaziabad"],
  hooks: null,
});

function step(doctype: string, name: string): DocStep {
  const found = plan.docs.find((s) => s.doctype === doctype && (s.name === name || s.doc.title === name));
  if (found === undefined) throw new Error(`no ${doctype} ${name} in the plan`);
  return found;
}

describe("weekly off dates", () => {
  it("lists every Tuesday between two dates, both ends included", () => {
    expect(weeklyOffDates(2, "2026-12-01", "2026-12-31")).toEqual([
      "2026-12-01",
      "2026-12-08",
      "2026-12-15",
      "2026-12-22",
      "2026-12-29",
    ]);
  });

  it("lists nothing when the day never falls in the range", () => {
    expect(weeklyOffDates(0, "2026-12-01", "2026-12-05")).toEqual([]);
  });
});

describe("leave types", () => {
  it("earns privilege leave monthly, 15 a year, carrying over to 45 held", () => {
    expect(step("Leave Type", "Privilege Leave").doc).toMatchObject({
      is_earned_leave: 1,
      earned_leave_frequency: "Monthly",
      allocate_on_day: "First Day",
      rounding: "0.25",
      is_carry_forward: 1,
      maximum_carry_forwarded_leaves: 45,
      max_leaves_allowed: 45,
      allow_encashment: 1,
      include_holiday: 0,
      allow_negative: 0,
    });
  });

  it("never carries casual or sick leave over", () => {
    expect(step("Leave Type", "Casual Leave").doc).toMatchObject({ is_carry_forward: 0, include_holiday: 0 });
    expect(step("Leave Type", "Sick Leave").doc).toMatchObject({ is_carry_forward: 0, include_holiday: 0 });
  });
});

describe("leave policies", () => {
  it("gives 10 casual, 7 sick and 15 privilege a year from 2027", () => {
    const policy = step("Leave Policy", "Company leave policy");
    expect(policy.submit).toBe(true);
    expect(policy.doc.leave_policy_details).toEqual([
      { leave_type: "Casual Leave", annual_allocation: 10 },
      { leave_type: "Sick Leave", annual_allocation: 7 },
      { leave_type: "Privilege Leave", annual_allocation: 15 },
    ]);
  });

  it("gives December 2026 its month's share, not a year's", () => {
    expect(step("Leave Policy", "Company leave policy, December 2026").doc.leave_policy_details).toEqual([
      { leave_type: "Casual Leave", annual_allocation: 1 },
      { leave_type: "Sick Leave", annual_allocation: 1 },
      { leave_type: "Privilege Leave", annual_allocation: 15 },
    ]);
  });

  it("allocates maternity and paternity on request, not to everyone", () => {
    const named = plan.docs
      .filter((s) => s.doctype === "Leave Policy")
      .flatMap((s) => (s.doc.leave_policy_details as { leave_type: string }[]).map((d) => d.leave_type));
    expect(named).not.toContain("Maternity leave");
    expect(named).not.toContain("Paternity leave");
  });
});

describe("holiday lists", () => {
  it("gives the office December's Sundays and Christmas", () => {
    const office = step("Holiday List", "Office 2026").doc;
    const holidays = office.holidays as { holiday_date: string; weekly_off: number }[];
    expect(holidays.map((h) => h.holiday_date)).toEqual([
      "2026-12-06",
      "2026-12-13",
      "2026-12-20",
      "2026-12-25",
      "2026-12-27",
    ]);
    expect(holidays.find((h) => h.holiday_date === "2026-12-25")?.weekly_off).toBe(0);
  });

  it("gives field staff a list for each weekday, holding only that weekly off", () => {
    expect(FIELD_LISTS).toHaveLength(7);
    const tuesday = step("Holiday List", fieldListName(2)).doc;
    expect(fieldListName(2)).toBe("Field: off Tuesday");
    expect(tuesday).toMatchObject({ from_date: "2026-12-01", to_date: "2027-12-31", weekly_off: "Tuesday" });
    const holidays = tuesday.holidays as { holiday_date: string; weekly_off: number }[];
    expect(holidays.every((h) => h.weekly_off === 1)).toBe(true);
    expect(holidays).toHaveLength(weeklyOffDates(2, "2026-12-01", "2027-12-31").length);
  });
});

describe("salary", () => {
  it("splits base 50% to Basic, 20% to HRA and 30% to Special Allowance, each prorated once", () => {
    const earnings = step("Salary Structure", "Monthly salary").doc.earnings as {
      salary_component: string;
      formula: string;
    }[];
    expect(earnings.map((e) => [e.salary_component, e.formula])).toEqual([
      ["Basic", "base * 0.5"],
      ["House Rent Allowance", "base * 0.2"],
      ["Special Allowance", "base * 0.3"],
    ]);
  });

  it("takes income tax on the taxable salary", () => {
    expect(step("Salary Component", "Income Tax").doc).toMatchObject({ variable_based_on_taxable_salary: 1 });
  });

  it("pays visit and holiday pay whole, whatever days were paid, and reimbursements untaxed", () => {
    expect(step("Salary Component", "Visit pay").doc).toMatchObject({
      depends_on_payment_days: 0,
      is_tax_applicable: 1,
    });
    expect(step("Salary Component", "Holiday pay").doc).toMatchObject({ depends_on_payment_days: 0 });
    expect(step("Salary Component", "Visit pay arrear").doc).toMatchObject({
      type: "Earning",
      depends_on_payment_days: 0,
      is_tax_applicable: 1,
    });
    expect(step("Salary Component", "Expense reimbursement").doc).toMatchObject({
      depends_on_payment_days: 0,
      is_tax_applicable: 0,
    });
  });

  it("carries 2025's new-regime slabs into FY 2026-27, with marginal relief", () => {
    const slab = step("Income Tax Slab", "New Tax Regime: 2026-2027");
    expect(slab.submit).toBe(true);
    expect(slab.doc).toMatchObject({
      effective_from: "2026-04-01",
      standard_tax_exemption_amount: 75000,
      tax_relief_limit: 1200000,
      marginal_relief_limit: 1270588,
    });
    expect((slab.doc.slabs as unknown[]).length).toBe(7);
    expect(step("Payroll Period", "FY 2026-27").doc).toMatchObject({
      start_date: "2026-04-01",
      end_date: "2027-03-31",
    });
  });
});

describe("settings", () => {
  it("counts holidays in a month's working days and shows balances on the payslip", () => {
    const payroll = plan.settings.find((s) => s.doctype === "Payroll Settings")?.doc;
    expect(payroll).toMatchObject({
      payroll_based_on: "Leave",
      include_holidays_in_total_working_days: 1,
      show_leave_balances_in_salary_slip: 1,
      encrypt_salary_slips_in_emails: 1,
      enable_epf: 1,
      enable_esic: 1,
      enable_lwf: 1,
      enable_professional_tax: 1,
    });
  });

  it("asks a second factor of everyone who handles pay, and locks out after 5 failures", () => {
    expect(plan.settings.find((s) => s.doctype === "System Settings")?.doc).toMatchObject({
      enable_two_factor_auth: 1,
      two_factor_method: "OTP App",
      allow_consecutive_login_attempts: 5,
      minimum_password_score: "3",
    });
    expect(plan.twoFactorRoles).toEqual(
      expect.arrayContaining(["System Manager", "HR Manager", "HR User", "Payroll Approver"]),
    );
  });

  it("closes Frappe's expense claims to every role", () => {
    expect(plan.closedToEveryone).toEqual(["Expense Claim", "Employee Advance", "Expense Claim Type"]);
  });

  it("leaves submitting payslips to the Payroll Approver alone", () => {
    expect(plan.approverOnly).toEqual([
      {
        doctype: "Salary Slip",
        grant: ["read", "write", "create", "submit", "cancel"],
        takenFrom: ["HR Manager", "HR User"],
      },
    ]);
  });
});

describe("custom fields", () => {
  it("marks each employee's console role, technician ID and whether they are a test employee", () => {
    const fields = plan.docs.filter((s) => s.doctype === "Custom Field").map((s) => s.doc.fieldname);
    expect(fields).toEqual([
      "mm_console_role",
      "mm_technician_id",
      "mm_test_employee",
      "mm_zoho_expense_user",
      "mm_console_leave",
      "mm_test_employee",
      "mm_test_employee",
      "mm_console_ref",
    ]);
    expect(step("Custom Field", "Employee-mm_technician_id").doc).toMatchObject({
      read_only: 1,
      unique: 1,
      no_copy: 1,
    });
  });

  it("gives each leave application its employee's Test tick, so a webhook's condition can read it", () => {
    expect(step("Custom Field", "Leave Application-mm_test_employee").doc).toMatchObject({
      dt: "Leave Application",
      fieldtype: "Check",
      fetch_from: "employee.mm_test_employee",
      read_only: 1,
    });
  });

  it("marks each payroll line the console sent with what it is for, found again by an index", () => {
    expect(step("Custom Field", "Additional Salary-mm_console_ref").doc).toMatchObject({
      dt: "Additional Salary",
      read_only: 1,
      no_copy: 1,
      search_index: 1,
    });
  });

  it("marks each leave application the console sent with its leave and day, found again by an index", () => {
    expect(step("Custom Field", "Leave Application-mm_console_leave").doc).toMatchObject({
      dt: "Leave Application",
      read_only: 1,
      no_copy: 1,
      search_index: 1,
    });
  });
});

describe("webhooks", () => {
  it("are left out until the console has a URL for them", () => {
    expect(plan.docs.filter((s) => s.doctype === "Webhook")).toEqual([]);
  });

  it("send staging only test employees' events, signed, as JSON", () => {
    const withHooks = frappeSetupPlan({
      company: "Mane Man",
      abbr: "MM",
      cities: ["Gurgaon"],
      hooks: { staging: "https://staging.example/api/hooks/frappe", production: null },
    });
    const hooks = withHooks.docs.filter((s) => s.doctype === "Webhook");
    expect(hooks.map((h) => h.name)).toEqual([
      "Console (staging): Employee after_insert",
      "Console (staging): Employee on_update",
      "Console (staging): Leave Application on_submit",
      "Console (staging): Leave Application on_cancel",
    ]);
    expect(hooks[0]?.doc).toMatchObject({
      condition: "doc.mm_test_employee == 1",
      request_structure: "JSON",
      enable_security: 1,
      webhook_json: '{"doctype": "{{ doc.doctype }}", "name": "{{ doc.name }}", "modified": "{{ doc.modified }}"}',
    });
    // Frappe's conditions see the document alone: the application carries its employee's Test tick, fetched.
    expect(hooks[2]?.doc.condition).toBe("doc.mm_test_employee == 1");
    expect(hooks[3]?.doc.condition).toBe("doc.mm_test_employee == 1");
  });

  it("send production alone each payslip submitted and each bank payment, so payroll reaches Books from there", () => {
    const both = frappeSetupPlan({
      company: "Mane Man",
      abbr: "MM",
      cities: ["Gurgaon"],
      hooks: {
        staging: "https://staging.example/api/hooks/frappe",
        production: "https://maneman.example/api/hooks/frappe",
      },
    });
    const names = both.docs.filter((s) => s.doctype === "Webhook").map((h) => h.name);
    expect(
      names.filter((name) => name?.includes("Salary Slip") === true || name?.includes("Journal Entry") === true),
    ).toEqual(["Console (production): Salary Slip on_submit", "Console (production): Journal Entry on_submit"]);
    const slip = both.docs.find((s) => s.name === "Console (production): Salary Slip on_submit");
    expect(slip?.doc.condition).toBe("doc.mm_test_employee != 1");
    const bank = both.docs.find((s) => s.name === "Console (production): Journal Entry on_submit");
    expect(bank?.doc.condition).toBe('doc.voucher_type == "Bank Entry"');
    expect(step("Custom Field", "Salary Slip-mm_test_employee").doc).toMatchObject({
      fetch_from: "employee.mm_test_employee",
      read_only: 1,
    });
  });
});

describe("the console's own Frappe user", () => {
  // HR's roles may make and submit an Additional Salary but not cancel or delete one, and the console takes back a line
  // it sent where a figure falls to nothing or changes after it went.
  it("holds a role of its own that may take back a line of pay it sent", () => {
    // Only what its own user made: one key serves staging and production, and HR's own lines stay out of reach.
    expect(plan.consoleGrants).toEqual([
      {
        doctype: "Additional Salary",
        grant: ["read", "write", "create", "submit", "cancel", "delete"],
        onlyIfCreator: true,
      },
    ]);
    // The hourly pass reads the bank entries that paid a payroll, which Accounts make: read alone, nothing to change.
    expect(plan.consoleReads).toEqual([{ doctype: "Journal Entry" }]);
    expect(step("Role", CONSOLE_ROLE).doc).toMatchObject({ role_name: CONSOLE_ROLE, desk_access: 0 });
    expect(INTEGRATION_ROLES).toEqual(["HR Manager", "HR User", "Leave Approver", CONSOLE_ROLE]);
  });
});
