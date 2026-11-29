// The Frappe HR site's settings pages (docs/hr/frappe-hr-design.md, "HR settings", "Payroll" and "Security"), as
// scripts/ops/setup-frappe.ts writes them.

import type { Doc } from "./frappe-setup-plan.ts";

/** A settings page's values. */
export interface SettingsStep {
  readonly doctype: string;
  readonly doc: Doc;
}

export const SETTINGS: readonly SettingsStep[] = [
  {
    doctype: "HR Settings",
    doc: {
      retirement_age: "60",
      standard_working_hours: 9,
      leave_approver_mandatory_in_leave_application: 1,
      prevent_self_leave_approval: 1,
      show_leaves_of_all_department_members_in_calendar: 1,
      send_leave_notification: 1,
      // Sick leave is often recorded after the day; the console's integration user is an HR Manager.
      restrict_backdated_leave_application: 1,
      role_allowed_to_create_backdated_leave_application: "HR Manager",
      auto_leave_encashment: 0,
    },
  },
  {
    doctype: "Payroll Settings",
    doc: {
      payroll_based_on: "Leave",
      consider_unmarked_attendance_as: "Present",
      // A day's unpaid leave costs a calendar day's pay: monthly pay over the days in the month.
      include_holidays_in_total_working_days: 1,
      daily_wages_fraction_for_half_day: 0.5,
      show_leave_balances_in_salary_slip: 1,
      email_salary_slip_to_employee: 1,
      encrypt_salary_slips_in_emails: 1,
      // The whole date of birth, as the design says: a first name and a year are a colleague's guess.
      password_policy: "{date_of_birth}",
      process_payroll_accounting_entry_based_on_employee: 1,
      enable_epf: 1,
      enable_esic: 1,
      enable_lwf: 1,
      // None of Haryana, Delhi or Uttar Pradesh levies it; India Payroll applies it by state if one ever does.
      enable_professional_tax: 1,
    },
  },
  {
    doctype: "System Settings",
    doc: {
      enable_two_factor_auth: 1,
      two_factor_method: "OTP App",
      otp_issuer_name: "Mane Man HR",
      allow_consecutive_login_attempts: 5,
      allow_login_after_fail: 300,
      session_expiry: "08:00",
      enable_password_policy: 1,
      minimum_password_score: "3",
      logout_on_password_reset: 1,
    },
  },
];
