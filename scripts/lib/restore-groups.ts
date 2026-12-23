// What a restore of D1 to an earlier minute undoes, group of tables by group (docs/runbook.md, "Restoring D1"), as
// docs/schema.md lists it (./schema-doc.ts). Every table is in one group, and may be in more; the schema's test fails on
// a table in none.

import { MORE_GROUPS } from "./restore-groups-more.ts";

export interface RestoreGroup {
  readonly what: string;
  readonly tables: readonly string[];
  /** What it means when the tables are left as they were at <T>. */
  readonly leftAtT: string;
  readonly putBackBy: string;
}

/** What a restore to an earlier minute undoes, group by group. Every table is in one, and may be in more. */
export const RESTORE_GROUPS: readonly RestoreGroup[] = [
  {
    what: "Consents given and withdrawn",
    tables: ["consents"],
    leftAtT: "Someone who said stop is messaged again",
    putBackBy: "Adding the rows since `<T>`: they are only ever added",
  },
  {
    what: "Usage measurement turned off or on",
    tables: ["usage_choices"],
    leftAtT: "Someone who turned it off since `<T>` is measured again",
    putBackBy: "Adding the rows since `<T>`: they are only ever added",
  },
  {
    what: "The keys PostHog measures people under",
    tables: ["usage_keys"],
    leftAtT: "A key made since `<T>` is made again, the same, when next asked for",
    putBackBy: "Adding the rows since `<T>` from the copy",
  },
  {
    what: "The PostHog cohorts the console shows, and who is in each",
    tables: ["usage_cohorts", "usage_cohort_members"],
    leftAtT: "A cohort's members are as they stood at `<T>` until PostHog next calculates it",
    putBackBy: "Nothing: the hourly sync reads each cohort again once PostHog has calculated it again",
  },
  {
    what: "The milestones PostHog hears of",
    tables: ["usage_events"],
    leftAtT:
      "A visit booked or done, a payment, a refund, a visit missed, an issue raised or a cohort message sent since is never sent",
    putBackBy: "Adding the rows since `<T>` from the copy",
  },
  {
    what: "Terms agreed to",
    tables: ["terms_acceptances"],
    leftAtT: "A booking made since `<T>` has no record of the terms its client agreed to",
    putBackBy: "Adding the rows since `<T>`: they are only ever added",
  },
  {
    what: "That we cannot guarantee a patch we did not supply",
    tables: ["own_patch_acceptances"],
    leftAtT: "A client who accepted it since `<T>` is asked again on their Home, and at the visit",
    putBackBy: "Adding the rows accepted since `<T>`: the first acceptance stands",
  },
  {
    what: "Erasures still to finish in the CRM",
    tables: ["erasure_follow_ups"],
    leftAtT: "An erasure made since `<T>` is not on Tasks for Care to finish in Zoho, and one finished since is again",
    putBackBy: "Adding a row for each erasure since `<T>` from `people.erased_at`; close again any finished since",
  },
  {
    what: "Revoked sessions and phones",
    tables: ["sessions", "technician_devices"],
    leftAtT: "A lost phone, or a session that was ended, works again",
    putBackBy: "Revoking again: a phone in the console, a client's session with `sessions.revoked_at`",
  },
  {
    what: "Erasures",
    tables: [
      "people",
      "addresses",
      "waitlist_entries",
      "number_change_requests",
      "photos",
      "photo_sets",
      "hair_profiles",
      "grievances",
      "no_show_disputes",
      "task_closures",
      "staff_notes",
      "client_alerts",
      "current_patches",
      "lead_contacts",
      "handoff_notes",
      "step_send_backs",
    ],
    leftAtT: "Erased people come back in D1, with their own words. Their files stay gone, since R2 is not restored",
    putBackBy:
      "Erasing again (runbook, \"Erasure within the day\"). List them before restoring: `SELECT id FROM people WHERE erased_at >= '<T>';`",
  },
  {
    what: "A technician's position and their SOS",
    tables: ["visit_positions", "sos_alerts"],
    leftAtT:
      "A position the close or the sweep had deleted comes back; an SOS raised since is lost, and one handled since is open again with where the technician was",
    putBackBy:
      "The hourly housekeeping deletes old positions again; mark handled once more what was handled since `<T>`, and ask ops of any SOS raised since",
  },
  {
    what: "A fit's sign-off",
    tables: ["fit_sign_offs"],
    leftAtT:
      "A sign-off asked, flagged or signed since is lost, and a fit closed since reads as closed without one; one declined since is gone from the Tasks board",
    putBackBy:
      "Nothing to redo for a fit already closed: its job's outcome stands. Ask ops to note on the visit any sign-off since `<T>` the client remembers",
  },
  {
    what: "A client's ask for a hair system made to order",
    tables: ["made_to_order_asks"],
    leftAtT: "An ask made since is gone from the Tasks board, and one closed since is open on it again",
    putBackBy:
      "The client's next look at the made-to-order step asks again; close again any ask ordered since `<T>`, and ask Care to message any client who asked since",
  },
  {
    what: "A client's rating of a visit",
    tables: ["visit_ratings"],
    leftAtT:
      "A rating given since is lost: the visit asks for one again, and a low one since is gone from the Tasks board",
    putBackBy:
      "Nothing to redo: a client who rated since may rate again; ask Care to call any client whose low rating they saw since `<T>`",
  },
  {
    what: "A technician's asks of ops: items, and a visit to move",
    tables: ["kit_requests", "reschedule_requests"],
    leftAtT: "An ask made since is lost, and one ops settled since is open again on the Tasks board",
    putBackBy:
      "Closing again on the Tasks board what was settled since `<T>`; the technician asks again for anything lost",
  },
  {
    what: "Kit templates",
    tables: ["kit_templates", "kit_template_lines"],
    leftAtT: "A template added since is gone, and one changed or deleted since is as it was",
    putBackBy: "Making the changes again on the console's Kit templates page",
  },
  {
    what: "A client's alerts in their app, and the browsers that take theirs and Care's",
    tables: ["client_app_alerts", "client_push_subscriptions", "staff_push_subscriptions", "lead_alert_pushes"],
    leftAtT:
      "An alert written since is gone from the inbox, and one read since is new again; a browser that allowed pushes since takes none",
    putBackBy: "Nothing: the messages since stay in WhatsApp, and each app or console subscribes on opening",
  },
  {
    what: "A technician's alerts, the kinds they turned off, and the phones that take their pushes",
    tables: ["tech_alerts", "tech_alert_kinds_off", "push_subscriptions"],
    leftAtT:
      "An alert written since is gone from the inbox, and one read since is new again; a kind turned off since is on, and a phone that allowed pushes since takes none",
    putBackBy:
      "Nothing: the cron writes the day's alerts again as they fall due, a kind is turned off again in Alerts, and the phone subscribes again when the app next opens",
  },
  {
    what: "Number changes, deletion requests, grievances",
    tables: ["number_change_requests", "people", "deletion_requests", "grievances"],
    leftAtT: "A client's new number stops working; a request, or its answer, is lost",
    putBackBy: "Deciding each again in the console",
  },
  {
    what: "Two records of one client merged",
    tables: ["second_numbers", "people"],
    leftAtT:
      "A second number added since is nobody's, and one taken off since signs its client in again. Where two records were merged since `<T>`, `people` cannot be left: the file fails, and changes nothing",
    putBackBy:
      "The number from the client's page in the console. After a merge, carry `people` too, and put right what was damaged in it by hand",
  },
  {
    what: "Payments and refunds",
    tables: [
      "payments",
      "refunds",
      "razorpay_events",
      "payment_links",
      "advance_links",
      "fit_approvals",
      "changed_demos",
      "appointment_add_ons",
      "razorpay_settlements",
    ],
    leftAtT:
      "Money Razorpay took or gave back is unrecorded, and Razorpay does not send it again. A settlement since is read again from Razorpay within the week; one older is not. A payment link sent since has no row, though a payment on it still finds its visit; a hair system sent to a client to approve since is asked again by the technician, and one paid since is paid on the Payments tab though its fit waits; a demo changed into a service since has lost the price its client agreed to, and an add-on booked or added since is gone from its visit; an advance link sent since has no row, so a payment on it is not netted off the fit",
    putBackBy: "Adding the rows since `<T>`, checked against Razorpay's dashboard",
  },
  {
    what: "Discount codes",
    tables: ["discount_codes", "discount_code_uses"],
    leftAtT:
      "A code made or switched off since goes back, and a use since is forgotten, so a single-use code works again",
    putBackBy: "Making or switching off the code again in the console. `discount_code_uses` is only ever added to",
  },
  {
    what: "Bookings and moves",
    tables: [
      "appointments",
      "slot_holds",
      "slot_hold_add_ons",
      "slot_claims",
      "dispatch_moves",
      "move_proposals",
      "visit_changes",
      "consultation_requests",
      "first_fit_requests",
    ],
    leftAtT: "A visit booked, moved or cancelled since is lost, and its time can be booked again",
    putBackBy: "The rows since `<T>`, before the switch is turned off",
  },
  {
    what: "Messages",
    tables: [
      "outbound_messages",
      "flow_events",
      "flow_runs",
      "flow_steps_done",
      "calls",
      "call_stops",
      "pay_links",
      "cohort_sends",
      "message_template_versions",
      "message_template_texts",
    ],
    leftAtT:
      "The sweeper sends again what was sent since; a reminder or follow-up written since is written again; a payment link sent since opens the closed page until it is sent again; a cohort's member sent a template since may be sent it again; a template approved since waits again",
    putBackBy: "The rows since `<T>`, before the switch is turned off",
  },
  {
    what: "The Care inbox",
    tables: [
      "conversations",
      "chat_messages",
      "chat_photos",
      "instagram_reads",
      "client_reports",
      "client_report_photos",
      "care_owners",
      "lead_owners",
      "lead_follow_ups",
      "care_weekly_off",
      "care_leave",
      "care_names",
      "city_matters",
      "quick_replies",
      "remedies",
      "technician_updates",
    ],
    leftAtT: "A message written since, the client's or ours, is gone from its thread",
    putBackBy: "The rows since `<T>`; WhatsApp's own copy shows what was said",
  },
  {
    what: "Technicians' steps, pieces and photographs",
    tables: [
      "job_events",
      "checkins",
      "visit_outcomes",
      "consumables_used",
      "consumable_shortfalls",
      "no_show_cases",
      "no_show_disputes",
      "no_show_refunds",
      "pieces",
      "photos",
      "photo_sets",
    ],
    leftAtT:
      "Steps, check-ins, outcomes, pieces fitted, no-shows, disputes and the refunds they owe since are lost; a photograph's file is kept with no row",
    putBackBy: "The rows since `<T>`",
  },
  {
    what: "Hair profiles",
    tables: ["hair_profiles"],
    leftAtT: "A profile recorded since is lost, and one an erasure blanked since is whole again",
    putBackBy: "Adding the rows since `<T>`: they are only ever added. Erasing again blanks the rest",
  },
  {
    what: "Purchase orders",
    tables: ["purchase_orders", "po_lines", "receipts", "receipt_lines", "supplier_claims", "custom_orders"],
    leftAtT:
      "An order drafted since is gone, one approved, sent, received or cancelled since goes back to where it stood, a receipt since is lost with the stock it brought, and a claim or custom order since is gone or back at its earlier step",
    putBackBy:
      "Adding the rows since `<T>`, and each order's, claim's and custom order's state from the audit log and Razorpay",
  },
  {
    what: "Stock",
    tables: [
      "stock_movements",
      "stock_places",
      "stock_lots",
      "stock_lot_moves",
      "kit_deliveries",
      "stock_transfers",
      "stock_units",
      "stock_unit_events",
      "piece_returns",
    ],
    leftAtT:
      "A delivery, transfer, count or loss recorded since, or a job's use, is lost, so what each place holds is wrong; a hub or stockroom added or changed since goes back, and each piece is where it was",
    putBackBy: "Adding the rows since `<T>`, and setting each unit where its latest line of history puts it",
  },
  {
    what: "Where clients came from, and what Google and Meta were told",
    tables: ["visitors", "touches", "person_attribution", "conversions", "retarget_signals", "audience_members"],
    leftAtT:
      "A visit, chat or call since is not put down to its channel, what a client told ops is gone, a conversion or a look shared since is never sent, and a client fitted since joins no list of our clients",
    putBackBy:
      "Adding the touches, conversions, looks shared and list members since `<T>` from the copy, then bringing each person's attribution up to date from their touches",
  },
  {
    what: "Referrals and credits",
    tables: [
      "referral_codes",
      "referral_attributions",
      "credit_ledger",
      "waitlist_entries",
      "referral_channels",
      "channel_attributions",
      "partner_payouts",
      "spend_entries",
      "campaign_links",
      "ad_days",
      "ads",
      "ad_weeks",
      "ad_places",
      "search_share_days",
      "site_session_days",
    ],
    leftAtT:
      "A credit, a grant, a partner, a partner's payment, an entry of spend, a campaign link or a place on a waitlist disappears; an ad's or the site's figures for a day come back at the next read",
    putBackBy: "The rows since `<T>`. `credit_ledger` is only ever added to",
  },
  {
    what: "Ops' settings and what we sell",
    tables: [
      "ops_settings",
      "price_book",
      "po_letterhead",
      "standard_costs",
      "targets",
      "services",
      "add_ons",
      "add_on_visits",
      "add_on_minutes",
      "packages",
      "slot_times",
      "serviceable_pincodes",
      "technician_leave",
      "leave_requests",
      "technician_hours",
      "visit_blackouts",
      "city_blackouts",
      "cities",
      "city_prices",
      "city_settings",
      "gst_registrations",
      "zones",
      "consumables",
      "hair_systems",
      "consumable_usage",
      "suppliers",
      "supplier_items",
      "qc_points",
      "checklist_items",
      "partial_reasons",
      "lost_reasons",
      "not_fitted_reasons",
      "failure_reasons",
      "pay_grades",
      "visit_pay_rates",
      "word_versions",
      "flows",
      "flow_versions",
      "site_word_publishes",
    ],
    leftAtT:
      "A price, package, service, rule, area, day's times, day off, consumable, supplier, job-sheet list, pay rate, wording or flow set since goes back",
    putBackBy: "Setting it again in the console, which audits it",
  },
  {
    what: "Staff and access",
    tables: ["staff", "staff_service_tokens", "staff_access_mode", "roles", "role_levels", "staff_roles"],
    leftAtT: "Someone taken off the Staff list since, or a role taken back, is let in again",
    putBackBy: "Setting it again on the Staff page, before anything else",
  },
  {
    what: "Tasks",
    tables: ["task_owners", "task_closures", "task_spans", "task_exits", "stock_risks", "staff_tasks", "task_snoozes"],
    leftAtT:
      "A task closed since opens again, one given to someone since is nobody's, a task's span closed since closes again the next night, dated then, a fit's stock risk is found or cleared again within the hour, a task written by hand since is gone, one marked done since open again, and one snoozed since is back on the board",
    putBackBy: "Closing or giving it again on the Tasks board",
  },
  {
    what: "The audit log",
    tables: ["audit_log"],
    leftAtT: "Who did what since `<T>`",
    putBackBy: "Adding the rows since `<T>`: they are only ever added",
  },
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
  ...MORE_GROUPS,
];
