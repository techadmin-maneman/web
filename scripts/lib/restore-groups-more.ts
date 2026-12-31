// The restore groups, continued from ./restore-groups.ts, whose list they end: one file would run past the size rule.

import type { RestoreGroup } from "./restore-groups.ts";

export const MORE_GROUPS: readonly RestoreGroup[] = [
  {
    what: "New people, leads, addresses and try-ons",
    tables: ["people", "leads", "addresses", "tryon_jobs", "crm_contact_updates"],
    leftAtT: "Bookings and leads made since are lost here; the CRM has the leads",
    putBackBy: "The rows since `<T>`",
  },
  {
    what: "Technicians, and the old catalogue table",
    tables: ["technicians", "technician_grades", "fsm_items"],
    leftAtT: "A technician added or changed since, or a grade given them, goes back",
    putBackBy: "The rows since `<T>`; ops can add one again on the Technicians page",
  },
  {
    what: "Recalls",
    tables: ["recalls", "recall_pieces"],
    leftAtT:
      "A recall raised since is gone though its lot stays blocked and its pieces stay due; one closed since is open again",
    putBackBy:
      "Raising the recall again on the Quality page names the same lot, already blocked, so it is refused: ask the engineer",
  },
  {
    what: "Cycle counts",
    tables: ["count_tasks", "count_lines"],
    leftAtT:
      "A count since is open again, though the ledger keeps what it took; a task raised since is raised again the next morning",
    putBackBy: "Counting the task again on the Counts page: the ledger takes a count that agrees with it as nought",
  },
  {
    what: "The demand forecast",
    tables: ["forecast_runs", "forecast_lines", "demand_events", "plan_lines", "forecast_accuracy"],
    leftAtT:
      "A forecast run since is gone and the last before stands until the next is due, an event ops added or took off since is gone or back, a plan line decided since is proposed again, though its transfer or order stands, and a period measured since is measured again from the movements",
    putBackBy: "Adding the events again on the Supply plan page; the next run is due within the planning period",
  },
  {
    what: "Learned drive times",
    tables: ["drive_factors"],
    leftAtT: "The drive times learned the night before `<T>` stand until the next night's run",
    putBackBy: "Nothing: each night's run learns them afresh from the drives done",
  },
  {
    what: "Worked out from other tables",
    tables: ["last_visits", "ops_settings_snapshot", "stock_balances", "stock_lot_balances"],
    leftAtT: "Nothing of their own: triggers keep each from the table it is worked out from",
    putBackBy: "Putting back that table",
  },
  {
    what: "Demand looked up",
    tables: ["pincode_demand"],
    leftAtT: "Lookups since are not counted, so a pincode looked up since ranks a little lower to open next",
    putBackBy: "Nothing: the counts rank, they decide nothing",
  },
  {
    what: "Launches scheduled",
    tables: ["pincode_launches", "pincode_launch_pincodes"],
    leftAtT:
      "A launch scheduled or cancelled since is gone or back, and one the cron served since is scheduled again, though its pincodes stay served and those waiting told",
    putBackBy: "Scheduling or cancelling it again in Areas; one served since, marking it live is the cron's next run",
  },
  {
    what: "India Post's pincodes",
    tables: ["pincode_directory"],
    leftAtT: "A quarter's refresh since is undone, so the console offers India Post's pincodes as they were",
    putBackBy: "Loading the file again: `node scripts/ops/load-pincode-directory.ts <environment>`",
  },
  {
    what: "The storage meter",
    tables: ["stored_objects", "storage_meter"],
    leftAtT: "Objects stored or deleted since are counted wrongly, as R2 is not restored",
    putBackBy: "The rows since `<T>`",
  },
  {
    what: "Housekeeping",
    tables: [
      "alerts",
      "vendor_breakers",
      "board_version",
      "cron_jobs",
      "cron_runs",
      "credit_expiry_cursor",
      "counters",
      "idempotency",
      "number_codes",
      "otp_challenges",
      "tryon_sessions",
      "events",
      "zoho_access_tokens",
      "hr_claims",
    ],
    leftAtT: "Nothing that lasts",
    putBackBy: "Nothing",
  },
  {
    what: "Leave kept in step with Frappe HR",
    tables: ["hr_leave_links", "hr_sync_marks"],
    leftAtT:
      "Leave linked to Frappe since is unlinked, and the hourly pass reads Frappe's changes again from where it was",
    putBackBy:
      "Nothing by hand: the next passes link each leave again to the application Frappe already holds for its days",
  },
  {
    what: "Pay sent to Frappe HR's payroll",
    tables: ["hr_payroll_sends", "hr_reimbursements", "hr_payroll_postings"],
    leftAtT:
      "A month sent since shows on Technician pay as not sent, and an expense report paid since may go in a later month",
    putBackBy: "Sending the month again from Technician pay, which replaces what Frappe holds for it",
  },
  {
    what: "The database's identity, and the restore's own switch",
    tables: ["deployment_identity", "maintenance"],
    leftAtT: "The identity is the same at every minute. Going back undoes the switch, so the steps turn it on again",
    putBackBy: "Nothing",
  },
  {
    what: "The words ops gave the messages",
    tables: ["message_wordings", "message_wording_texts"],
    leftAtT:
      "Words given a message since are lost, and one WhatsApp passed since goes in the words before; one sent to WhatsApp since is known by a name we no longer hold",
    putBackBy: "Giving the words and approving them again, which sends them to WhatsApp under a new name",
  },
  {
    what: "The messages and calls ops wrote for the flows",
    tables: ["flow_messages", "call_wordings"],
    leftAtT:
      "One written since is gone, and what was approved of a call since is as it was; a flow published since goes back with it",
    putBackBy: "Writing it and approving it again",
  },
  {
    what: "The kinds of call ops set up",
    tables: ["call_kinds", "call_kind_versions", "call_callers", "call_tries", "call_tallies"],
    leftAtT:
      "A kind added since is gone, as is each test call since, and one changed, approved or retired since is as it was; a week counts nothing of a call whose person was erased since",
    putBackBy: "Setting it up again on the console and approving it",
  },
  {
    what: "The rules for calls to us",
    tables: ["call_rules"],
    leftAtT: "A number or words changed since are as they were",
    putBackBy: "Setting them again on the console",
  },
  {
    what: "The calls being made to us",
    tables: ["calls_to_us"],
    leftAtT:
      "A call heard of since is not known, and one settled since waits to be read again: both are found in the provider's own list, one of somebody erased since among them",
    putBackBy: "The rows since `<T>`, before the switch is turned off",
  },
  {
    what: "What a call was told WhatsApp will confirm",
    tables: ["late_yeses"],
    leftAtT: "Somebody told so since, with nothing booked, is on nobody's list",
    putBackBy: "The rows since `<T>`, before the switch is turned off",
  },
  {
    what: "The call library",
    tables: ["library_items", "library_versions", "library_files"],
    leftAtT:
      "A file added or replaced since is as it was, and its original waits in the bucket under a name we no longer hold; our own item is made again by itself",
    putBackBy: "Adding or replacing the file again",
  },
  {
    what: "The agents of the kinds of call at the calling provider",
    tables: ["call_agents", "call_agent_edits"],
    leftAtT:
      "One made since is still at the provider, where it is found by its name; one updated since is looked at the next morning, and what was changed there since is not kept to read",
    putBackBy: "Nothing: the job brings each in step by itself",
  },
];
