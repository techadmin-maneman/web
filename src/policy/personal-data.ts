// Every table that holds rows about a client: the person themselves, and each table with a person_id, subject_id or
// referred_person_id column. For each, what their data export leaves out and why (every other column is in it), and
// what erasing them does to it. test/node/database/personal-data.test.ts runs the export and the erasure against the migrated
// schema and fails on a table or a column added without an answer here, or an answer the code does not keep.

import { MEASUREMENTS, RETIRED_CENTIMETRES, RETIRED_FIELDS } from "./hair-profile.ts";
import { AGREEMENTS } from "./personal-data-agreements.ts";
import { LEAD_TABLES } from "./personal-data-leads.ts";
import { MONEY_TABLES } from "./personal-data-money.ts";

export interface PersonalTable {
  /** The columns the client's data export leaves out. Every other column of the table is in it. */
  readonly leftOut: readonly string[];
  /** Why they are left out; empty when nothing is. */
  readonly whyLeftOut: string;
  readonly erasure: Erasure;
}

interface Erasure {
  /** The erasure deletes the person's rows, or some of them. */
  readonly deletes?: true;
  /** The columns it blanks in the rows it keeps. */
  readonly blanks?: readonly string[];
  /** What it does, and why anything stays. */
  readonly why: string;
}

/** Where an erasure goes after our own database, each with when it was done there and the tries it took. */
const ERASURE_REACHES = ["crm", "fsm", "books", "crm_contact"];

const OUR_KEYS = "Our own keys to the record, which say nothing about the client.";

/** That the record is no client's: whom staff marked as none, and one merged into another. */
const RECORD_MARKS = ["not_client_at", "not_client_by", "merged_into"];
/** How a chat stands for the team, and how the WhatsApp menu stands with its person. */
const CHAT_STANDING = ["state", "opened_at", "last_inbound_at", "closed_by", "updated_at"];
/** When Care's phones rang for a chat, and for which of its messages. */
const CHAT_RINGS = ["rang_at", "rang_for", "everyone_rang_at"];
/** Our keys to the client's record in the CRM, the FSM and Books. */
const OUTSIDE_KEYS = ["zoho_lead_id", "fsm_contact_id", "books_customer_id", "crm_contact_id"];
const CLIENT_CONTACT = ["name", "email", "mobile_e164", "contactable", "pincode", "said_city"];
/** How one of our messages was sent. */
const MESSAGE_SENDING = ["queued_at", "due_at", "sending_at", "provider_message_id", "attempts", "last_error"];
/** The version of a flow a run is on, what started it, what it is about, and what its waits count from. */
const RUN_START = [
  "version",
  "walked_version",
  "on_version",
  "subject_kind",
  "subject_id",
  "event",
  "counted_from",
  "moment_at",
];
const CHAT_MENU = ["language", "asked_for_person_at", "menu_sent", "menu_sent_at"];

const HAIR_PROFILE_FIELDS = [
  "norwood_stage",
  ...Object.keys(MEASUREMENTS),
  ...RETIRED_FIELDS,
  ...RETIRED_CENTIMETRES,
  "colour",
  "grey_percent",
  "density_percent",
  "product",
  "attachment",
  "remedies",
  "transplant_year",
  "skin_and_allergies",
];

export const PERSONAL_COLUMNS: Readonly<Record<string, PersonalTable>> = {
  people: {
    leftOut: [
      "id",
      ...OUTSIDE_KEYS,
      "erased_at",
      ...ERASURE_REACHES.flatMap((place) => [`${place}_erased_at`, `${place}_erasure_attempts`]),
      "crm_erasure_error",
      "files_erased_at",
      "books_checked_at",
      "books_details_changed_at",
      "client_since",
      "test_record",
      "package",
      "name_unproved",
      ...RECORD_MARKS,
    ],
    whyLeftOut:
      "Our keys to the client's record here and in the CRM and Books, how an erasure of it is going, and when they first had a visit or a payment, which decides how long the record is kept, whether staging made it for a test, the code of the package they are on, whose name the export gives, whether they gave their name with their number proved, whether staff marked them no client to be, and who, and which record of theirs this one was merged into.",
    erasure: {
      blanks: [...CLIENT_CONTACT, "birth_year", "service_every_days"],
      why: "The name, e-mail, number, pincode, city, birth year and their own days between service visits go. The row stays, marked erased, for the records that point at it.",
    },
  },
  second_numbers: {
    leftOut: ["person_id"],
    whyLeftOut: OUR_KEYS,
    erasure: { deletes: true, why: "Deleted, so each is free for whoever has it next." },
  },
  addresses: {
    leftOut: ["id", "person_id", "geocoded_at", "place_id", "geocode_source", "given_to_staff", "pin_approximate"],
    whyLeftOut:
      "Our keys, how and when we found the pin on the map and whether only roughly, and which member of staff took it down on the phone. The export says whether it was given on the phone.",
    erasure: {
      deletes: true,
      blanks: [
        "line1",
        "line2",
        "locality",
        "access_notes",
        "lat",
        "lng",
        "geocoded_at",
        "building",
        "flat",
        "floor",
        "tower",
        "landmark",
        "place_id",
        "geocode_source",
        "given_to_staff",
      ],
      why: "Deleted, unless a technician's check-in was measured against it: that one keeps its city and pincode, the evidence a no-show is ruled on.",
    },
  },
  appointments: {
    leftOut: [
      "id",
      "fsm_id",
      "fsm_work_order_id",
      "person_id",
      "technician_id",
      "fsm_invoice_id",
      "books_invoice_id",
      "synced_at",
      "deleted_at",
      "reconciled_at",
      "invoice_checked_at",
      "invoice_issued_at",
      "asked_checked_at",
      "asked_failed_at",
      "first_seen_at",
      "start_before_move",
      "nothing_owed_at",
      "fsm_note_written_at",
      "fsm_status",
      "fsm_modified_at",
      "checkin_waived_at",
      "checkin_waived_by",
      "checkin_waived_reason",
      "tier",
      "technician_draft",
    ],
    whyLeftOut:
      "Our and FSM's keys, when each visit was last checked against FSM and Books, and ops letting the technician " +
      "check in past the geofence, which is about their arrival. The technician is given by name, and the price " +
      "code by the hair system's name. Whether the technician was still a draft is our scheduling, not about them.",
    erasure: {
      blanks: ["client_note", "client_note_at"],
      why: "The visits stay, as the record of the service and its invoice; the client's notes to the technician go.",
    },
  },
  audit_log: {
    leftOut: ["id", "surface", "actor_kind", "action", "subject_kind", "subject_id", "request_id", "detail"],
    whyLeftOut:
      "The log of everything else done on the record, by ops, the client and the technician, kept for security. " +
      "Who opened the photographs, and when, is given.",
    erasure: { why: "Kept two years and never changed, as the record of who did what." },
  },
  crm_contact_updates: {
    leftOut: ["person_id", "owed_at", "changed_at", "invite_attached", "attempts", "tried_at"],
    whyLeftOut: "Whether a change of theirs is still to reach the CRM, which holds the change itself.",
    erasure: { deletes: true, why: "Deleted: nothing is sent to the CRM for an erased record but its erasure." },
  },
  care_owners: {
    leftOut: ["person_id", "email", "assigned_by"],
    whyLeftOut: "Our key; the Care person's work e-mail, as their first name names them; who gave or moved them.",
    erasure: { deletes: true, why: "Deleted: nobody looks after an erased record." },
  },
  ...LEAD_TABLES,
  channel_attributions: {
    leftOut: ["id", "channel_id", "referred_person_id", "first_fit_appointment_id", "commission", "updated_at"],
    whyLeftOut: "Our keys, and what the partner who recommended us earns for it.",
    erasure: { why: "Kept, as the record of the partner's commission; it holds nothing of theirs but a pincode." },
  },
  ...AGREEMENTS,
  usage_choices: {
    leftOut: ["id", "person_id"],
    whyLeftOut: OUR_KEYS,
    erasure: { why: "Kept, as the record of what they chose; it holds nothing of theirs but a yes or no." },
  },
  usage_keys: {
    leftOut: ["person_id", "facts_sent", "facts_sent_at", "forget_from"],
    whyLeftOut:
      "Our key to the record, what PostHog was last told of them and when to forget them: from rows given already.",
    erasure: { blanks: ["facts_sent"], why: "What PostHog was told goes; the key waits until it forgets them." },
  },
  usage_cohort_members: {
    leftOut: ["cohort_id", "person_id"],
    whyLeftOut: "Our keys; the export names each group instead.",
    erasure: { deletes: true, why: "Deleted, as when they turn measurement off: no group holds them." },
  },
  cohort_sends: {
    leftOut: ["id", "cohort_id", "lead_group", "person_id"],
    whyLeftOut: "Our keys; the export names each group instead.",
    erasure: { deletes: true, why: "Deleted, as their groups are; the messages keep their kind and date." },
  },
  usage_events: {
    leftOut: ["id", "subject_id", "person_id", "tries", "next_at", "error"],
    whyLeftOut: "Our keys, and how each send to PostHog went.",
    erasure: { deletes: true, why: "Deleted: nothing more of theirs goes to PostHog, which is told to forget them." },
  },
  conversions: {
    leftOut: [
      "event_id",
      "subject_id",
      "person_id",
      "value_paise",
      "meta_tries",
      "meta_next_at",
      "meta_error",
      "google_tries",
      "google_next_at",
      "google_error",
    ],
    whyLeftOut: "Our keys, how each send went, and a payment's worth as first kept: it is given before GST instead.",
    erasure: {
      why: "Kept, as the record of what Google and Meta were told, which named them only hashed; nothing more is sent of an erased client.",
    },
  },
  retarget_signals: {
    leftOut: [
      "event_id",
      "subject_id",
      "person_id",
      "meta_tries",
      "meta_next_at",
      "meta_error",
      "ga4_tries",
      "ga4_next_at",
      "ga4_error",
    ],
    whyLeftOut: "Our keys, and how each send to Meta and GA4 went.",
    erasure: {
      why: "Kept, as the record of what Meta and GA4 were told, which named them only hashed or by GA4's cookie; nothing more is sent of an erased client.",
    },
  },
  audience_members: {
    leftOut: ["person_id", "member_hash", "tries", "next_at", "error"],
    whyLeftOut:
      "Our key; their number as each list was given it, hashed, which reads as nothing; and how each call went.",
    erasure: {
      why: "Kept, as the record of which lists they were on: the next run takes them off both, and then blanks the hash each was given.",
    },
  },
  consultation_requests: {
    leftOut: ["id", "person_id"],
    whyLeftOut: OUR_KEYS,
    erasure: {
      why: "Kept, as the record of a booking asked for: a pincode, a day and a window, nothing that names them.",
    },
  },
  city_matters: {
    leftOut: ["id", "person_id", "conversation_id", "note", "raised_by"],
    whyLeftOut: "Our keys, and Care's note to the city team about them, which is staff's own to-do list.",
    erasure: { blanks: ["note"], why: "Care's words about them go; that a matter went to their city stays." },
  },
  conversations: {
    leftOut: [
      "id",
      "person_id",
      "mobile_e164",
      ...CHAT_STANDING,
      "archive_key",
      "archived_messages",
      "archived_through",
      ...CHAT_MENU,
      ...CHAT_RINGS,
    ],
    whyLeftOut:
      "Our keys and their own number; how the thread stands for the team, when their phones rang for it and who closed it; where a quiet thread's messages are kept; how the WhatsApp menu stands with them. What was said is in their chats, the archived messages with the rest.",
    erasure: {
      blanks: ["mobile_e164", "instagram_name", "language", "menu_sent", "asked_for_person_at"],
      why: "The words of every message go, with the buttons pressed and the language chosen, and the thread's number or Instagram account becomes nobody's; that a thread was kept stays.",
    },
  },
  credit_ledger: {
    leftOut: ["id", "person_id", "grant_id", "source_kind", "source_id"],
    whyLeftOut: "Which grant each entry draws on, and the record it came from, by our own keys.",
    erasure: { why: "Kept, as the record of credits given and spent." },
  },
  deletion_requests: {
    leftOut: ["id", "person_id", "decided_by", "alerted_at"],
    whyLeftOut: "Our key, which member of staff decided, and when ops were reminded.",
    erasure: { why: "Kept, as the record that the erasure was asked for and what was decided." },
  },
  discount_code_uses: {
    leftOut: ["id", "code_id", "person_id", "hold_id", "appointment_id", "given_by_id", "removed_by_id"],
    whyLeftOut: "Our keys, and which member of staff entered or took off a code. The code is given by its name.",
    erasure: { why: "Kept with the payments, as the record of what each booking cost." },
  },
  events: {
    leftOut: ["id", "created_at", "name", "subject_id", "payload_json"],
    whyLeftOut: "Counts and keys for our own analysis, with nothing that names anyone.",
    erasure: { why: "Kept: counts and keys, with nothing that names them." },
  },
  first_fit_requests: {
    leftOut: ["id", "person_id", "fitted_since"],
    whyLeftOut: "Our keys, and whether a fit has happened since, which the visits show.",
    erasure: { why: "Kept, as the record of a booking asked for: a window, nothing that names them." },
  },
  grievances: {
    leftOut: ["id", "person_id", "resolved_by"],
    whyLeftOut: "Our keys, and which member of staff answered.",
    erasure: { blanks: ["text", "response"], why: "The words go; that a concern was raised and answered stays." },
  },
  made_to_order_asks: {
    leftOut: ["id", "person_id", "settled_at"],
    whyLeftOut: "Our keys, and when ops closed the ask, which is theirs.",
    erasure: { why: "That a size was asked for stays, for the stock's demand; it holds no words (ADR 0253)." },
  },
  person_attribution: {
    leftOut: [
      "person_id",
      "first_touch_id",
      "last_touch_id",
      "heard_from_by",
      "sharing_stopped_by",
      "tagged_link_id",
      "tagged_by",
      "updated_at",
    ],
    whyLeftOut:
      "Our keys to their touches, which are given, and to the link we put them down to, whose campaign is given, and which member of staff wrote down what they said or put them down to it.",
    erasure: {
      blanks: ["heard_from_other", "lost_objection", "lost_try_on"],
      why: "Their own words go, of how they heard of us and why they held back, and the day to try them again; channels and reasons stay, naming nobody.",
    },
  },
  touches: {
    leftOut: ["id", "person_id", "link_id", "campaign_signal", "landing_key"],
    whyLeftOut: "Our keys, a flag the channel rule reads, and the page's own mark for a landing it may send twice.",
    erasure: {
      blanks: [
        "mobile_e164",
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_content",
        "utm_term",
        "gclid",
        "gbraid",
        "wbraid",
        "fbclid",
        "fbc",
        "fbp",
        "ctwa_clid",
        "ad_source_id",
        "ad_source_url",
        "referrer",
        "landing_path",
        "invite_code",
        "user_agent",
        "client_ip",
        "visitor_id",
      ],
      why: "What each visit, chat and call carried goes, with the address and browser; that it was made, and its channel, stays.",
    },
  },
  visit_ratings: {
    leftOut: ["appointment_id", "person_id", "technician_id", "low"],
    whyLeftOut: "Our keys: the visit and its technician are in the export already; whether it reached Care is ours.",
    erasure: { why: "The stars stay, for the technician's figure; they hold no words (ADR 0260)." },
  },
  client_reports: {
    leftOut: ["id", "person_id", "visit_id", "claim_visit_id", "conversation_id"],
    whyLeftOut: "Our keys: the visit, a claimed fit and the Care chat it is about are in the export already.",
    erasure: { blanks: ["text"], why: "The words go, and the photographs with them; that a report was made stays." },
  },
  client_app_alerts: {
    leftOut: [
      "id",
      "person_id",
      "kind",
      "subject_kind",
      "subject_id",
      "once_key",
      "written_at",
      "pushed_at",
      "read_at",
    ],
    whyLeftOut: "Each mirrors a message or a sign-off the export gives already, and when it was pushed and read.",
    erasure: { deletes: true, why: "Deleted: the inbox is the client's own, and nothing is kept from it." },
  },
  client_alerts: {
    leftOut: [
      "id",
      "person_id",
      "body",
      "staff",
      "technician_id",
      "appointment_id",
      "written_at",
      "taken_off_at",
      "taken_off_by",
    ],
    whyLeftOut: "Our own alerts on them for the technicians, as staff's notes are.",
    erasure: { deletes: true, why: "Deleted: alerts on an erased record go." },
  },
  handoff_notes: {
    leftOut: ["appointment_id", "person_id", "technician_id", "body", "written_at"],
    whyLeftOut: "A technician's note for the next, as staff's notes are.",
    erasure: { deletes: true, why: "Deleted: the notes left on an erased record go." },
  },
  hair_profiles: {
    leftOut: ["id", "person_id", "appointment_id", "event_id", "technician_id", "staff", ...RETIRED_CENTIMETRES],
    whyLeftOut:
      "Our keys, and who recorded each version; the export says whether a technician or ops did. The head's measurements in centimetres too, which it gives in inches.",
    erasure: {
      blanks: HAIR_PROFILE_FIELDS,
      why: "Every version's fit spec and history go; who recorded each, and when, stay.",
    },
  },
  last_visits: {
    leftOut: ["person_id", "visit_id", "visit_start", "consulted_start"],
    whyLeftOut: "Worked out from the visits, which are given.",
    erasure: { why: "Worked out from the visits, which stay." },
  },
  leads: {
    leftOut: [
      "id",
      "person_id",
      "touch_id",
      "sync_state",
      "sync_attempts",
      "last_sync_error",
      "synced_at",
      "request_id",
      "fsm_request_id",
      "fsm_queued_at",
      "fsm_request_tried_at",
      "pincode_served",
    ],
    whyLeftOut:
      "Our keys, the touch each lead was made by, which is given, how each lead reached the CRM, and whether we took new clients at the pincode then.",
    erasure: {
      blanks: [
        "loss_extent",
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_content",
        "gclid",
        "fbclid",
        "referrer",
        "landing_path",
        "pincode",
      ],
      why: "How they reached us, their pincode and how much hair they had lost go. The lead stays, as the record of a booking; the CRM's copy is erased.",
    },
  },
  no_show_disputes: {
    leftOut: ["id", "case_id", "person_id", "ruled_by", "ruling_id", "ruling_reason"],
    whyLeftOut: "Our keys, and which member of staff ruled and their own note on it.",
    erasure: { blanks: ["reason", "ruling_reason"], why: "Both reasons go; the ruling stays." },
  },
  number_change_requests: {
    leftOut: ["id", "person_id", "decided_by", "session_id", "was_second"],
    whyLeftOut:
      "Our keys, which member of staff decided, the sign-in that asked, whose key lets a phone in, and the mark by " +
      "which the issue log reads their chat.",
    erasure: { deletes: true, why: "Deleted, with their codes." },
  },
  otp_challenges: {
    leftOut: [
      "id",
      "created_at",
      "person_id",
      "purpose",
      "channel",
      "code_hash",
      "last_sent_at",
      "sends",
      "attempts",
      "expires_at",
      "verified_at",
      "voided_at",
      "number_change_id",
      "technician_login",
      "technician_id",
      "mobile_hash",
    ],
    whyLeftOut: "The one-time codes we sent, kept as one-way hashes for a day; the sign-ins say when they were used.",
    erasure: {
      deletes: true,
      blanks: ["code_hash"],
      why: "A number change's codes are deleted; every other code stops working at once.",
    },
  },
  flow_events: {
    leftOut: ["id", "person_id", "event", "at", "looked_at"],
    whyLeftOut: "That something of theirs changed, kept a minute or so: the export gives the thing itself.",
    erasure: { deletes: true, why: "Deleted with their runs, as no flow of theirs goes on." },
  },
  flow_runs: {
    leftOut: ["id", "flow_id", "person_id", ...RUN_START, "step", "step_since", "step_left", "on_step", "on_left"],
    whyLeftOut:
      "Our keys, what its waits count from and where it stands; the export names the flow, and gives each of its steps.",
    erasure: {
      deletes: true,
      why: "Deleted with its steps, as nothing more is sent; the messages keep their kind and dates.",
    },
  },
  outbound_messages: {
    leftOut: [
      "id",
      "person_id",
      "subject_kind",
      "subject_id",
      ...MESSAGE_SENDING,
      "buttons",
      "template_version",
      "flow_run_id",
      "flow_step",
    ],
    whyLeftOut:
      "Our and WhatsApp's keys, how each message was sent, and the words on its buttons, the same for everyone.",
    erasure: {
      blanks: ["text", "buttons"],
      why: "The words go, and those of a message that names them to whoever invited them; that each was sent stays, its kind and dates. Any not yet sent is cancelled.",
    },
  },
  ...MONEY_TABLES,
  pieces: {
    leftOut: [
      "id",
      "fsm_id",
      "person_id",
      "supplier_lot",
      "appointment_id",
      "synced_at",
      "deleted_at",
      "replacement_booked",
      "failure_code",
    ],
    whyLeftOut: "Our and FSM's keys, our supplier's batch, the failure list's code, and if a replacement is booked.",
    erasure: { why: "Kept, as the record of what was fitted." },
  },
  referral_attributions: {
    leftOut: [
      "id",
      "referred_person_id",
      "consultation_appointment_id",
      "first_fit_appointment_id",
      "fraud_signals",
      "review_reason",
      "reviewed_by",
      "reviewed_at",
      "attached_by",
      "attach_reason",
      "referrer_visits",
      "updated_at",
    ],
    whyLeftOut:
      "Our keys; our checks against misuse of invites; which member of staff reviewed or attached the invite, and their notes; and what the friend who invited them was given.",
    erasure: {
      blanks: ["friend_first_name", "review_reason", "attach_reason"],
      why: "Their first name, as their friend saw it, and ops' notes go; the invite's grant stays.",
    },
  },
  referral_codes: {
    leftOut: ["person_id", "card_version", "card_key", "updated_at"],
    whyLeftOut: "Our key, and where the card's picture is kept.",
    erasure: {
      why: "The code stays, for the invites already sent; its card goes back to our house card, and the personal card's file is deleted.",
    },
  },
  sessions: {
    leftOut: ["id", "subject_kind", "subject_id"],
    whyLeftOut: "Each sign-in's own key, which lets a phone in, and whose it is.",
    erasure: { why: "Every sign-in ends at once, and is deleted with the other ended ones." },
  },
  slot_holds: {
    leftOut: [
      "id",
      "person_id",
      "technician_id",
      "start_unit",
      "amount_ex_gst",
      "gst_percent",
      "razorpay_order_id",
      "appointment_id",
      "expires_at",
      "updated_at",
      "refunded_at",
      "moves_appointment_id",
      "queued_at",
      "booking_until",
      "fsm_tried_at",
      "fsm_work_order_id",
      "fsm_appointment_id",
      "late_fee_ex_gst",
      "late_fee_gst_percent",
      "grace_seconds",
      "fsm_held_at",
      "fsm_refusal",
      "payment_link_id",
      "payment_link_url",
      "consents_ip_hash",
      "reference_year",
      "reference_number",
      "payment_checked_at",
      "tier",
      "technician_chosen",
      "advance_link_id",
    ],
    whyLeftOut:
      "How each slot was held and placed, by our, Razorpay's and FSM's keys; its price before GST; when we last asked Razorpay about its payment; a one-way hash of the network address, which reads as nothing; the price code, which the hair system's name says; and whether ops chose the technician, which is our scheduling, not about them.",
    erasure: {
      blanks: ["consents_shown", "consents_ip_hash"],
      why: "What the pay step showed, and the hashed network address, go; the booking stays.",
    },
  },
  custom_orders: {
    leftOut: [
      "id",
      "person_id",
      "note",
      "supplier_id",
      "supplier_price",
      "razorpay_link_id",
      "razorpay_payment_id",
      "razorpay_refund_id",
      "consumable_code",
      "po_id",
      "raised_by",
      "refund_asked_at",
      "payment_checked_at",
      "invoiced_fit_id",
    ],
    whyLeftOut:
      "Our and Razorpay's keys, the supplier and what it charges us, the stock code and order it was bought on, ops' note and who raised it, and when we asked Razorpay of its refund and its payment, which are our own record.",
    erasure: {
      blanks: ["note", "short_url"],
      why: "Ops' note and the payment link's address go; the order stays with the payment it took.",
    },
  },
  remedies: {
    leftOut: ["id", "person_id", "note", "given_by", "decided_by"],
    whyLeftOut: "Our keys, and Care's note about them and who gave or decided it, which are staff's own record.",
    erasure: { blanks: ["note"], why: "Care's words about them go; the remedy stays with the credits it granted." },
  },
  staff_tasks: {
    leftOut: [
      "id",
      "department",
      "what",
      "person_id",
      "city",
      "due_at",
      "created_by",
      "created_at",
      "done_at",
      "done_by",
    ],
    whyLeftOut: "Ops' own to-do list, in their words, as staff's notes are.",
    erasure: { deletes: true, why: "Deleted: tasks written about an erased record go (ADR 0302)." },
  },
  staff_notes: {
    leftOut: ["id", "person_id", "body", "written_by", "written_at", "replaces", "taken_off_at", "taken_off_by"],
    whyLeftOut: "Staff's own notes on them, as Care's notes in a chat are.",
    erasure: { deletes: true, why: "Deleted: staff's notes on an erased record go." },
  },
  task_closures: {
    leftOut: ["id", "task_group", "subject_id", "reason", "closed_by", "closed_at"],
    whyLeftOut: "Ops' own to-do list.",
    erasure: { blanks: ["reason"], why: "Ops' reason for closing a task about their visit goes." },
  },
  task_owners: {
    leftOut: ["task_group", "subject_id", "episode", "owner", "assigned_by", "assigned_at"],
    whyLeftOut: "Ops' own to-do list.",
    erasure: { why: "Kept: which member of staff looks after a task, nothing about them." },
  },
  task_snoozes: {
    leftOut: ["task_group", "subject_id", "episode", "task_since", "until", "snoozed_by", "snoozed_at"],
    whyLeftOut: "Ops' own to-do list.",
    erasure: { why: "Kept: when a task comes back to the board, nothing about them." },
  },
  task_exits: {
    leftOut:
      "id task_group subject_id episode person_id subject city opened_at facts due how reason closed_by closed_at".split(
        " ",
      ),
    whyLeftOut: "Ops' own to-do list.",
    erasure: {
      blanks: ["subject", "reason", "facts"],
      why: "Kept: how a task about them left the board; its words go.",
    },
  },
  task_spans: {
    leftOut: ["id", "task_group", "subject_id", "episode", "person_id", "city", "opened_at", "closed_at"],
    whyLeftOut: "When ops' own tasks opened and closed, and whose, for the reporting figures.",
    erasure: { why: "Kept: when a task about them opened and closed, nothing about them." },
  },
  erasure_follow_ups: {
    leftOut: ["person_id", "erased_at"],
    whyLeftOut: "Our key, and when an erasure was made: nothing about the person, who is erased by then.",
    erasure: { why: "Written by the erasure itself, naming only who was erased and when, until Care finish the CRM." },
  },
  tryon_jobs: {
    leftOut: [
      "id",
      "upload_key",
      "uploaded_at",
      "parent_job_id",
      "endpoint",
      "provider_color",
      "color_route",
      "submit_started_at",
      "submit_attempts",
      "renders",
      "submitted_at",
      "provider_task_id",
      "provider_result_url",
      "provider_result_expires_at",
      "download_attempts",
      "download_attempted_at",
      "result_key",
      "failure_code",
      "failure_reason",
      "provider_error_detail",
      "render_key",
      "latency_ms",
      "person_id",
      "lead_id",
      "session_id",
      "claimed_at",
      "expires_at",
      "ip_hash",
      "request_id",
      "copy_key",
      "kept_look_key",
      "number_proved_at",
      "whatsapp_language",
    ],
    whyLeftOut:
      "How each look was made, by our and YouCam's keys; where the files are kept; and one-way hashes of the photograph and of the network address, which read as nothing.",
    erasure: {
      blanks: ["result_key", "copy_key", "kept_look_key", "render_key", "ga_client_id", "ga_session_id"],
      why: "The photograph and every look made from it are deleted, and Google Analytics' IDs for the browser blanked; the job stays, as a count, with its one-way hash of the network address and the gate's notice agreed to, as the record of what was agreed.",
    },
  },
  tryon_sessions: {
    leftOut: ["id", "person_id", "created_at", "expires_at"],
    whyLeftOut: "The try-on page's sign-in, which lasted minutes and is no longer made.",
    erasure: { deletes: true, why: "Deleted." },
  },
  visit_changes: {
    leftOut: [
      "id",
      "appointment_id",
      "person_id",
      "payment_id",
      "razorpay_refund_id",
      "hold_id",
      "cancelled_by",
      "cancel_reason",
      "refund_settled_at",
    ],
    whyLeftOut:
      "Our and Razorpay's keys, which member of staff cancelled and their own note on it, and when our refund job was done with it.",
    erasure: { blanks: ["cancel_reason"], why: "Ops' reason for a cancel goes; the change stays, with what it cost." },
  },
  visitors: {
    leftOut: ["id", "person_id"],
    whyLeftOut: "Our key, their browser's cookie, which says nothing without our records.",
    erasure: {
      blanks: ["person_id"],
      why: "Their browser is no longer theirs in our records, and goes once it has been unseen a year.",
    },
  },
  waitlist_entries: {
    leftOut: ["id", "person_id"],
    whyLeftOut: OUR_KEYS,
    erasure: { deletes: true, why: "Deleted: waiting needs the number." },
  },
};
