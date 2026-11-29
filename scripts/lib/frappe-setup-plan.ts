// What the Frappe HR site must hold (docs/hr/frappe-hr-design.md, "Frappe setup"): structure, leave, holidays, salary,
// settings and webhooks, as data. scripts/ops/setup-frappe.ts compares the site with it and changes only what differs.

import { FIELD_LISTS, FIELD_LISTS_FROM, fieldListName } from "../../src/domain/hr/weekly-off.ts";
import { SETTINGS, type SettingsStep } from "./frappe-setup-settings.ts";

export type Doc = Readonly<Record<string, unknown>>;

/** A document the site must hold: found by its name, or by `match` for a doctype Frappe names itself. */
export interface DocStep {
  readonly doctype: string;
  readonly name?: string;
  readonly match?: Readonly<Record<string, string>>;
  readonly doc: Doc;
  /** Submitted once made; a submitted one that differs is reported, never changed. */
  readonly submit?: true;
}

/** The only role that may do `grant` on a doctype, taken from `takenFrom`. */
export interface ApproverOnly {
  readonly doctype: string;
  readonly grant: readonly ("read" | "write" | "create" | "submit" | "cancel")[];
  readonly takenFrom: readonly string[];
}

export interface SetupPlan {
  readonly docs: readonly DocStep[];
  readonly settings: readonly SettingsStep[];
  /** The company's departments, designations and employment types to keep; any other no employee names is removed. */
  readonly departments: readonly string[];
  readonly designations: readonly string[];
  readonly employmentTypes: readonly string[];
  readonly twoFactorRoles: readonly string[];
  /** Doctypes no role may use: expenses are claimed in Zoho Expense. */
  readonly closedToEveryone: readonly string[];
  readonly approverOnly: readonly ApproverOnly[];
}

export interface PlanInput {
  readonly company: string;
  /** The company's abbreviation, which Frappe appends to department names. */
  readonly abbr: string;
  /** The cities staff work from, one branch each. */
  readonly cities: readonly string[];
  /** Each console's webhook URL; null until its route is deployed. */
  readonly hooks: { readonly staging: string | null; readonly production: string | null } | null;
}

export const PAYROLL_APPROVER = "Payroll Approver";
/** The role profile holding it alone, given to the approver beside their own (scripts/ops/setup-frappe.ts). */
export const APPROVER_PROFILE = "Payroll approver";

/** The first day Frappe runs payroll, and the last day the field holiday lists cover. */
const FIRST_DAY = FIELD_LISTS_FROM;
const FIELD_LISTS_END = "2027-12-31";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

// The console names the lists the same way when it gives each person theirs.
export { FIELD_LISTS, fieldListName };

/** Every date between two dates, both included, that falls on the weekday (0 Sunday to 6 Saturday). */
export function weeklyOffDates(weekday: number, from: string, to: string): string[] {
  const dates: string[] = [];
  const day = new Date(`${from}T00:00:00Z`);
  const last = new Date(`${to}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + ((weekday - day.getUTCDay() + 7) % 7));
  while (day <= last) {
    dates.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 7);
  }
  return dates;
}

const weeklyOff = (date: string) => ({ holiday_date: date, weekly_off: 1, description: "Weekly off" });

function leaveTypes(): DocStep[] {
  const type = (name: string, doc: Doc): DocStep => ({
    doctype: "Leave Type",
    name,
    doc: { leave_type_name: name, allow_negative: 0, include_holiday: 0, ...doc },
  });
  return [
    type("Privilege Leave", {
      is_earned_leave: 1,
      earned_leave_frequency: "Monthly",
      allocate_on_day: "First Day",
      rounding: "0.25",
      is_carry_forward: 1,
      maximum_carry_forwarded_leaves: 45,
      max_leaves_allowed: 45,
      allow_encashment: 1,
    }),
    type("Casual Leave", { is_carry_forward: 0 }),
    type("Sick Leave", { is_carry_forward: 0 }),
    type("Leave Without Pay", { is_lwp: 1 }),
    // Allocated by HR when someone becomes eligible, so a balance never shows for someone it cannot apply to.
    type("Maternity leave", { include_holiday: 1, max_leaves_allowed: 182 }),
    type("Paternity leave", { max_leaves_allowed: 5 }),
    type("Compensatory Off", { is_compensatory: 1 }),
  ];
}

function leavePolicies(company: string): DocStep[] {
  const period = (from: string, to: string): DocStep => ({
    doctype: "Leave Period",
    match: { from_date: from, to_date: to, company },
    doc: { from_date: from, to_date: to, company, is_active: 1 },
  });
  const policy = (title: string, casual: number, sick: number): DocStep => ({
    doctype: "Leave Policy",
    match: { title },
    doc: {
      title,
      leave_policy_details: [
        { leave_type: "Casual Leave", annual_allocation: casual },
        { leave_type: "Sick Leave", annual_allocation: sick },
        // Earned monthly: a one-month period earns 1.25 of it.
        { leave_type: "Privilege Leave", annual_allocation: 15 },
      ],
    },
    submit: true,
  });
  return [
    period(FIRST_DAY, "2026-12-31"),
    period("2027-01-01", "2027-12-31"),
    // Frappe gives anyone who joined before a period its whole allocation, so December's is a month's share.
    policy("Company leave policy, December 2026", 1, 1),
    policy("Company leave policy", 10, 7),
  ];
}

function holidayLists(company: string): DocStep[] {
  const office: DocStep = {
    doctype: "Holiday List",
    name: "Office 2026",
    doc: {
      holiday_list_name: "Office 2026",
      from_date: FIRST_DAY,
      to_date: "2026-12-31",
      weekly_off: "Sunday",
      holidays: [
        ...weeklyOffDates(0, FIRST_DAY, "2026-12-31").map(weeklyOff),
        { holiday_date: "2026-12-25", weekly_off: 0, description: "Christmas" },
      ].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date)),
    },
  };
  const field = WEEKDAYS.map((weekday, day): DocStep => ({
    doctype: "Holiday List",
    name: fieldListName(day),
    doc: {
      holiday_list_name: fieldListName(day),
      from_date: FIRST_DAY,
      to_date: FIELD_LISTS_END,
      weekly_off: weekday,
      holidays: weeklyOffDates(day, FIRST_DAY, FIELD_LISTS_END).map(weeklyOff),
    },
  }));
  // The office's lists are the company's; field staff are each assigned their own (src/domain/hr/weekly-off.ts).
  const companyList = (list: string, from: string): DocStep => ({
    doctype: "Holiday List Assignment",
    match: { applicable_for: "Company", assigned_to: company, from_date: from },
    doc: { applicable_for: "Company", assigned_to: company, holiday_list: list, from_date: from },
    submit: true,
  });
  return [office, ...field, companyList("Office 2026", FIRST_DAY), companyList("Office 2027", "2027-01-01")];
}

function salaryComponents(): DocStep[] {
  const component = (name: string, doc: Doc): DocStep => ({
    doctype: "Salary Component",
    name,
    doc: { salary_component: name, ...doc },
  });
  return [
    component("Basic", { depends_on_payment_days: 1 }),
    component("House Rent Allowance", { depends_on_payment_days: 1 }),
    component("Special Allowance", {
      salary_component_abbr: "SA",
      type: "Earning",
      depends_on_payment_days: 1,
      is_tax_applicable: 1,
    }),
    // Sent by the console each month, whole: a month's visits are paid however many days the month paid.
    component("Visit pay", {
      salary_component_abbr: "VP",
      type: "Earning",
      depends_on_payment_days: 0,
      is_tax_applicable: 1,
    }),
    // A month's visit pay that rose after its payroll was submitted, paid with the next month's.
    component("Visit pay arrear", {
      salary_component_abbr: "VPA",
      type: "Earning",
      depends_on_payment_days: 0,
      is_tax_applicable: 1,
    }),
    component("Holiday pay", {
      salary_component_abbr: "HP",
      type: "Earning",
      depends_on_payment_days: 0,
      is_tax_applicable: 1,
    }),
    component("Expense reimbursement", {
      salary_component_abbr: "ER",
      type: "Earning",
      depends_on_payment_days: 0,
      is_tax_applicable: 0,
    }),
    component("Income Tax", { variable_based_on_taxable_salary: 1 }),
  ];
}

function salaryStructure(company: string): DocStep {
  const formula = (salary_component: string, abbr: string, expression: string) => ({
    salary_component,
    abbr,
    amount_based_on_formula: 1,
    formula: expression,
    depends_on_payment_days: 1,
  });
  return {
    doctype: "Salary Structure",
    name: "Monthly salary",
    doc: {
      company,
      currency: "INR",
      payroll_frequency: "Monthly",
      is_active: "Yes",
      earnings: [
        formula("Basic", "B", "base * 0.5"),
        formula("House Rent Allowance", "HRA", "base * 0.2"),
        formula("Special Allowance", "SA", "base * 0.3"),
      ],
      deductions: [{ salary_component: "Income Tax", abbr: "IT", variable_based_on_taxable_salary: 1 }],
    },
    submit: true,
  };
}

function incomeTax(company: string): DocStep[] {
  return [
    {
      doctype: "Payroll Period",
      name: "FY 2026-27",
      doc: { company, start_date: "2026-04-01", end_date: "2027-03-31" },
    },
    {
      // Budget 2026 kept 2025's slabs, standard deduction and rebate. Marginal relief ends where tax at the slabs
      // (60,000 plus 15% above 12 lakh) equals the income above 12 lakh: 12,70,588.
      doctype: "Income Tax Slab",
      name: "New Tax Regime: 2026-2027",
      doc: {
        effective_from: "2026-04-01",
        currency: "INR",
        standard_tax_exemption_amount: 75000,
        tax_relief_limit: 1200000,
        marginal_relief_limit: 1270588,
        slabs: [
          { from_amount: 0, to_amount: 400000, percent_deduction: 0 },
          { from_amount: 400001, to_amount: 800000, percent_deduction: 5 },
          { from_amount: 800001, to_amount: 1200000, percent_deduction: 10 },
          { from_amount: 1200001, to_amount: 1600000, percent_deduction: 15 },
          { from_amount: 1600001, to_amount: 2000000, percent_deduction: 20 },
          { from_amount: 2000001, to_amount: 2400000, percent_deduction: 25 },
          { from_amount: 2400001, to_amount: 0, percent_deduction: 30 },
        ],
        other_taxes_and_charges: [{ description: "Health & Education Cess", percent: 4 }],
        surcharge_slabs: [
          { description: "Surcharge 10%", percent: 10, min_taxable_income: 5000001, max_taxable_income: 10000000 },
          { description: "Surcharge 15%", percent: 15, min_taxable_income: 10000001, max_taxable_income: 20000000 },
          { description: "Surcharge 25%", percent: 25, min_taxable_income: 20000001, max_taxable_income: 0 },
        ],
      },
      submit: true,
    },
  ];
}

function customFields(): DocStep[] {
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
function webhooks(console: "staging" | "production", url: string): DocStep[] {
  const testOnly = console === "staging" ? "== 1" : "!= 1";
  const events: readonly [string, string, string][] = [
    ["Employee", "after_insert", `doc.mm_test_employee ${testOnly}`],
    ["Employee", "on_update", `doc.mm_test_employee ${testOnly}`],
    ["Leave Application", "on_submit", `doc.mm_test_employee ${testOnly}`],
    ["Leave Application", "on_cancel", `doc.mm_test_employee ${testOnly}`],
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

function structure(input: PlanInput): DocStep[] {
  return [
    ...input.cities.map((city): DocStep => ({ doctype: "Branch", name: city, doc: { branch: city } })),
    ...DEPARTMENTS.map((department): DocStep => ({
      doctype: "Department",
      name: `${department} - ${input.abbr}`,
      doc: { department_name: department, parent_department: "All Departments", company: input.company },
    })),
    ...DESIGNATIONS.map((designation): DocStep => ({
      doctype: "Designation",
      name: designation,
      doc: { designation_name: designation },
    })),
    ...EMPLOYMENT_TYPES.map((type): DocStep => ({
      doctype: "Employment Type",
      name: type,
      doc: { employee_type_name: type },
    })),
    {
      doctype: "Role",
      name: PAYROLL_APPROVER,
      doc: { role_name: PAYROLL_APPROVER, desk_access: 1, two_factor_auth: 1 },
    },
    {
      doctype: "Role Profile",
      name: APPROVER_PROFILE,
      doc: { role_profile: APPROVER_PROFILE, roles: [{ role: PAYROLL_APPROVER }] },
    },
  ];
}

export function frappeSetupPlan(input: PlanInput): SetupPlan {
  const hooks = input.hooks ?? { staging: null, production: null };
  return {
    docs: [
      ...structure(input),
      ...customFields(),
      ...leaveTypes(),
      ...leavePolicies(input.company),
      ...holidayLists(input.company),
      ...salaryComponents(),
      salaryStructure(input.company),
      ...incomeTax(input.company),
      ...(hooks.staging === null ? [] : webhooks("staging", hooks.staging)),
      ...(hooks.production === null ? [] : webhooks("production", hooks.production)),
    ],
    settings: SETTINGS,
    departments: DEPARTMENTS,
    designations: DESIGNATIONS,
    employmentTypes: EMPLOYMENT_TYPES,
    twoFactorRoles: ["System Manager", "HR Manager", "HR User", PAYROLL_APPROVER, "Accounts Manager", "Accounts User"],
    closedToEveryone: ["Expense Claim", "Employee Advance", "Expense Claim Type"],
    approverOnly: [
      // HR prepares the run; submitting its payslips commits the money, so it is the approver's alone.
      {
        doctype: "Salary Slip",
        grant: ["read", "write", "create", "submit", "cancel"],
        takenFrom: ["HR Manager", "HR User"],
      },
    ],
  };
}

const DEPARTMENTS: readonly string[] = [
  "Founder",
  "Management",
  "Operations",
  "Field",
  "Care",
  "Finance",
  "Growth",
  "Supply chain",
  "Human Resources",
];

const DESIGNATIONS: readonly string[] = [
  "Chief Executive Officer",
  "Chief Operating Officer",
  "Chief Financial Officer",
  "Technician",
  "Senior Technician",
  "Care Executive",
  "Care Lead",
  "Operations Executive",
  "City Manager",
  "Zone Manager",
  "HR Manager",
  "Accountant",
  "Finance Manager",
  "Marketing Manager",
];

const EMPLOYMENT_TYPES: readonly string[] = [
  "Full-time",
  "Part-time",
  "Fixed-term",
  "Probation",
  "Intern",
  "Apprentice",
];
