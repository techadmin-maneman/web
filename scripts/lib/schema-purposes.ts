// What each table is for, in a line, as docs/schema.md lists it (./schema-doc.ts writes the document).

/** What each table holds, in a line. */
export const PURPOSES: Readonly<Record<string, string>> = {
  addresses:
    "Each address a client has given, in the app or to ops on the phone, who then saved it for them (`given_to_staff`). The current one has `replaced_at` empty; earlier ones stay for the visits booked to them (ADR 0042, ADR 0054, ADR 0092).",
  alerts: "One row per alert while it is open, kept once it is resolved; raising it again counts it (ADR 0067).",
  appointments:
    "Each visit, mirrored from FSM or booked without it: when, with whom, of what type and in what state, and what we have learnt of each since, such as the window asked for and its invoice. `fsm_id` is FSM's ID for a visit FSM holds, otherwise the row's own (ADR 0032, ADR 0110).",
  audit_log:
    "Every ops action that reads or changes a client's data, and who took it. An entry is never changed (ADR 0031).",
  board_version:
    "One row: a number that triggers raise whenever a visit, a move, leave, a technician or the day's slot times change, so the open dispatch board reads itself again only then (ADR 0069).",
  checkins:
    'Each "I have arrived", passed or not, with the distance measured and the radius in force (ADR 0065); an erasure blanks where the phone was (ADR 0094).',
  checklist_items:
    "Each kind of visit's checklist as ops set it, an item they took off kept as retired; a kind with no rows takes the committed list (ADR 0087).",
  cities:
    "Our cities, each a row ops edit at Admin › Cities: its state for GST, its zone, whether it is served and offered. A lead, a pincode, a technician and a stock place name one, and a zone groups them for staff access (ADR 0109, ADR 0198).",
  consents:
    "What each person agreed to, under which notice's version, and where (ADR 0094). Rows are only ever added (ADR 0042, ADR 0049).",
  usage_choices:
    "Whether each client's use of the app is measured: on until they turn it off in Profile › Privacy, each change its own row, only ever added (docs/posthog/DESIGN.md).",
  usage_keys:
    "The key each person is measured under in PostHog, the reporting copy's key for them, kept once a page is given it, so a page that kept it can ask whether it may still be used (docs/posthog/DESIGN.md).",
  usage_cohorts:
    "The PostHog cohorts Growth marks for the console, with how many PostHog counts in each and when it last calculated them, from the hourly sync (ADR 0366).",
  usage_cohort_members:
    "Which clients are in each console cohort, from when and until when, found by the key they are measured under; the hourly sync adds and closes the rows, and a client's go when they turn measurement off (ADR 0366).",
  cohort_sends:
    "Growth's WhatsApp messages to a cohort's members, a PostHog cohort's or one of people who have not booked yet: a row for each member a send queued one for, with its template, so no one gets one twice within the gap (ADRs 0367 and 0391).",
  usage_events:
    "Each client's milestones PostHog hears of: a consultation and first fit booked and done, a payment, a refund, a visit missed, an issue raised, a cohort's message sent. Each is recorded beside the write that brings it about, once, and sent by the cron, or kept as skipped with why (docs/posthog/DESIGN.md).",
  consultation_requests: "A consultation asked for with self-serve booking off, for ops to fix the hour (ADR 0060).",
  consumable_usage:
    "What each service, a kind of visit at a tier of the price book, is expected to use of each consumable: where the technician's steppers start (ADR 0087).",
  hr_leave_links: "Each Frappe HR leave application a leave in the console is, and which side it began on (docs/hr).",
  hr_sync_marks: "How far the hourly Frappe HR pass has read each kind of change it applies (docs/hr).",
  hr_reimbursements:
    "Each Zoho Expense report paid with salary: the month it went in, and when it was marked paid (docs/hr).",
  hr_payroll_postings: "Each Payroll Entry posted to Zoho Books, and its payout (docs/hr).",
  hr_claims: "Payroll's sends and postings in flight, each claimed by the run doing it (docs/hr).",
  hr_payroll_sends: "Each month's visit and holiday pay sent to Frappe HR's payroll, and what was held back (docs/hr).",
  purchase_orders:
    "Each purchase order to a supplier: its state from drafted to closed or cancelled, who approved, sent or cancelled it, and when (ADR 0166).",
  po_lines:
    "Each line of a purchase order: the stock code, how many, the price it was ordered at, and how many have arrived (ADR 0166).",
  push_subscriptions:
    "The phone that takes a technician's pushes, one subscription a phone, by the push service's address; a phone signed out or revoked takes none (ADR 0250).",
  receipts:
    "Each receipt against a purchase order at the warehouse: who received it, the supplier's invoice, the rupee rate and the freight, duty and clearing (ADR 0167).",
  receipt_lines:
    "What a receipt brought of each order line: accepted, damaged, failed its check, its lot, and what one cost landed (ADR 0167).",
  custom_orders:
    "Each hair system made for one client to their exact spec: the spec, supplier and price, its payment link and payment, and the order it was bought on (ADR 0174).",
  count_lines:
    "Each item a count task counted: what the ledger held, which the counter never saw, the count, any recount, and whether the ledger took it (ADR 0185).",
  count_tasks:
    "Each cycle count of one class of items at one place: raised once its period comes round, counted blind, counted again where it differs, signed off where that stands (ADR 0185).",
  demand_events:
    "The calendar of uplifts ops keep, each an event in a city or every city, which lifts the forecast's baseline (ADR 0179).",
  drive_factors:
    "Each city's drive times learned from its technicians' drives, a row a weekday or the weekend and hour: the middle drive's time as a per cent of its estimate and how many drives stand behind it, written afresh each night (ADR 0294).",
  forecast_accuracy:
    "How right each forecast run was: its first period's expected use and high case of each stock code in each city beside what the kits used (ADR 0183).",
  forecast_lines:
    "Each forecast run's expected use of each stock code in each city and period, with what each of its four layers gave (ADR 0179).",
  forecast_runs:
    "Each demand forecast run, once a planning period: its period, horizon and the rates it learned (ADR 0179).",
  plan_lines:
    "Each move the supply plan proposes from a forecast run, a transfer or an order, with the figures behind it and what ops decided (ADR 0180).",
  recall_pieces: "Each fitted piece a recall made due for replacement, and the day it was due before (ADR 0187).",
  recalls: "Each lot recalled: why, who raised it and when, and when it was closed once dealt with (ADR 0187).",
  reschedule_requests:
    "A technician's ask that ops move a visit, with why, open until ops settle it or the visit moves, closes or is called off (ADR 0249).",
  stock_risks:
    "Each fit booked ahead found with no hair system in its city, or no profile to match one by, and when it was no longer at risk (ADR 0178).",
  supplier_claims:
    "Each claim on a supplier: what arrived damaged or failed its check, or a returned piece in warranty, and whether it was sent, credited, replaced, rejected or withdrawn (ADR 0169).",
  suppliers:
    "Each supplier we buy stock from: its terms, currency and warranty, retired rather than deleted (ADR 0165).",
  supplier_items:
    "What each supplier supplies of a stock code: their code, price of one SKU in their currency and its GST, pack, minimum order and lead time (ADR 0165, ADR 0372).",
  consumables:
    "The consumables ops keep: name, unit, SKU, what one costs, the reorder levels, the day it is retired from, and FSM's part for it (ADR 0087).",
  hair_systems:
    "Each hair system kept in stock: its product, base size, colour, grey and density, matched exactly to a client's profile; its stock code is a row of `consumables`, counted in pieces (ADR 0156).",
  consumable_shortfalls:
    "A job that used less than its service expects, or nothing where a visit always uses something, with the technician's reason; one row a visit, open until ops close its task (ADR 0222).",
  consumables_used:
    "The consumables a technician recorded at a job's third step, with what its service expected and what one cost that day (ADR 0038, ADR 0087).",
  counters: "Fixed-window counters for the rate limits and the daily ceilings (ADR 0011).",
  conversations:
    "The Care inbox: one thread for each number that writes to our WhatsApp number, each account that writes to us on Instagram, and each client we have written to, with what Care's phones last rang for it (ADR 0129, ADR 0388, ADR 0414).",
  chat_messages:
    "Every message in a Care inbox thread: what the client wrote, our replies, and notes only staff see (ADR 0129).",
  instagram_reads:
    "When our Instagram account was linked, before which no message is taken, and when its chats were last read (ADR 0414).",
  chat_photos:
    "The photographs in Care's chats, each an object in the client photos bucket: one a client sent on WhatsApp or Instagram, copied from there, and one staff sent with a reply (ADR 0410).",
  care_weekly_off: "Each Care team member's weekly days off, as a Customer Care manager sets them (ADR 0134).",
  care_leave: "Leave for a Care team member, from one date to another; their chats are covered meanwhile (ADR 0134).",
  client_reports:
    "Each issue a client reports from the app, numbered as MM-ISS-0032, with its category, their words, the Care chat it went into, and when Care closed it or the client marked it sorted or reopened it (ADR 0259).",
  client_report_photos:
    "Up to three photographs a client sends with a report, each an object in the client photos bucket (ADR 0259).",
  client_app_alerts:
    "A client's alerts in their app, over the last 30 days: one beside each message written to them but WhatsApp's own, and one each time a technician asks for their sign-off; when each was pushed and read (ADR 0255).",
  client_push_subscriptions:
    "The session that takes a client's pushes, one subscription a session, by the push service's address; a session signed out, revoked or ended takes none (ADR 0255).",
  care_names: "The first name each Care team member is known by to clients, as their Support card shows it (ADR 0136).",
  staff_push_subscriptions:
    "The phones that ring for the messages waiting on us, one subscription a phone, by the push service's address and the phone's own keys (ADR 0388).",
  lead_alert_pushes:
    "No longer written or read: each lead's wait once pushed to Care on shift, until a later release drops it (ADR 0388).",
  tech_alert_kinds_off: "The kinds of alert a technician turned off; every kind is on until then (ADR 0250).",
  tech_alerts:
    "A technician's alerts, the inbox the phone reads over the last seven days: time to leave, the day ahead, a job moved, called off or given to another, running over, and a kit or items sent or a request declined; when each was pushed and read (ADR 0250, ADR 0378).",
  technician_updates:
    "A technician's word to the client from the job card: on the way, at the gate, or running late, sent from our number (ADR 0145).",
  remedies:
    "Free service visits Customer Care gave a client, with why: given within the limit, or awaiting a manager (ADR 0143).",
  qc_points:
    "Each point a hair system is checked against as it arrives, which ops add, rename and switch off, and delete while no claim names it (ADR 0283).",
  quick_replies: "Saved answers Customer Care pick in a chat, kept by a Customer Care manager (ADR 0141).",
  city_matters:
    "A matter Customer Care sent from a chat to the client's city, on that city's Tasks until it is closed (ADR 0135).",
  care_owners:
    "Each client's named Care person, given at their first chat and moved by a Customer Care manager (ADR 0131).",
  lead_owners:
    "Each lead's owner in Growth, given as they reach us and moved by a Growth manager; none while they wait for one (ADR 0413).",
  lead_contacts:
    "Each contact with a lead as staff logged it: how, what came of it, their note, who and when (ADR 0413).",
  lead_follow_ups:
    "When a lead is contacted next, one row a person: set with a contact, or the day one lost is tried again (ADR 0413).",
  crm_contact_updates:
    "A client's contact change still owed to their CRM lead, which the sweeper sends again until the lead has it (ADR 0203).",
  erasure_follow_ups:
    "Each erasure Care still finish by hand in the CRM, which the Tasks board lists until they close it (ADR 0066).",
  terms_acceptances:
    "Each time a person agreed to the terms and the privacy policy as they booked: the versions, where and when. Rows are only ever added.",
  vendor_breakers: "Each vendor's failures in a row, and until when its work waits while it is held off (ADR 0203).",
  credit_ledger:
    "Service-visit credits, entry by entry, each drawing on the grant it spends; a balance is summed, never kept (ADR 0033).",
  credit_expiry_cursor:
    "One row: how far the pass that closes expired credits has got, so it reads only the grants that expired since.",
  cron_jobs: "Each job of the cron, and how many runs in a row it has failed (ADR 0067).",
  cron_runs:
    "One row: when the cron's latest run started and its last finished run ended, so a run cut short is told by the next.",
  deletion_requests: "A client's request to be erased, waiting for ops, and what ops decided (ADR 0042, ADR 0078).",
  discount_code_uses:
    "Each time a discount code was entered on a booking, its hold or its visit: by whom, and what it took off before GST once the price was known. Never deleted: one taken off is marked removed (ADR 0108).",
  discount_codes:
    "The discount codes ops make: a percentage with an optional cap or an amount, the kinds of visit each covers, its last day and limits, and whether it is switched off (ADR 0108).",
  deployment_identity: "Which environment's database this is, so a Worker refuses to serve on another's (ADR 0003).",
  dispatch_moves:
    "Every move ops make on the dispatch board: from where to where, by whom, why, what FSM said, and whether the client was told (ADR 0069).",
  events: "What happened, for analysis, with no personal data in its payload.",
  first_fit_requests:
    "A first fit asked for on the site's form with the consultation; a person's latest stands (ADR 0086). The form no longer asks for one (ADR 0105), and only the data export, erasure and an old consultation request's line still read it.",
  fsm_items:
    "FSM's catalogue, to read each appointment's visit type from its service item and to compare FSM's prices with the price book (ADR 0032, ADR 0073).",
  grievances: "A client's grievance, and the answer ops recorded (ADR 0049, ADR 0078).",
  client_alerts:
    "What every technician reads in red before they start on a client, raised by staff or by a technician at a close; one taken off is marked so, never deleted, until an erasure (ADR 0242).",
  hair_profiles:
    "Every version of a client's hair profile, the fit spec and the history: the technician's at a visit, once for each of the phone's events, ops' corrections, and the client's own answers before a visit (ADR 0385). Never changed, only blanked (ADR 0106).",
  idempotency: "The stored answer to each `Idempotency-Key`, so a request sent again gets its first answer (ADR 0011).",
  job_events:
    "The technician app's writes, each once by the ID the phone gave it, and whether it has reached FSM (ADR 0038, ADR 0065).",
  last_visits:
    "Each client's last first fit, service or replacement done, and last consultation done, kept from the view `last_visits_now` by each write that changes their visits (src/domain/visits/visit-upkeep.ts); the Tasks board's At-risk client and First fit to book read it (ADR 0086), the second along `last_visits_unfitted`, the clients not fitted since their consultation.",
  made_to_order_asks:
    "A client's ask for a hair system made to order, kept as the app tells them their size is, one a client, visit and package while open, a Tasks row until ops close it, having ordered it (ADR 0253).",
  visit_ratings:
    "A client's stars for a visit done, one a visit, kept with its technician for their figure on Me, and whether it was low when given, which opens a Tasks row for Care (ADR 0260).",
  fit_approvals:
    "A one visit's hair system the technician chose, for the client to approve and pay for in their app before the fit starts: one row a visit, asked, asked for another, paid, free by a code, or withdrawn, with Checkout's order and the payment that paid it (ADR 0358).",
  current_patches:
    "The hair patch a person wears that we did not supply, a row each time it is recorded, the last standing: its brand, its type, the month it was fitted and the month it is due to be replaced, which Growth's call comes two weeks before, when another place last serviced it, where it was recorded, and that they asked not to be called (ADR 0407, ADR 0425).",
  own_patch_acceptances:
    "That a client accepts we cannot guarantee a patch we did not supply: one row a client, once for every such service, with which wording and when, and the last ask for it from a visit (ADR 0406).",
  changed_demos: "A demo made a service of the client's own hair patch: its price, once agreed (ADR 0425).",
  fit_sign_offs:
    "The client's sign-off of a fit, one row a visit: asked, flagged with their words, signed in their app, or declined with the technician's why, which opens a Tasks row (ADR 0254).",
  kit_requests:
    "A technician's request of ops for items, with why, open until ops send or decline it or they take it back (ADR 0249, ADR 0378).",
  kit_templates: "What fills a technician's kit in one go, by name, such as one for each clipper (ADR 0378).",
  kit_template_lines: "Each tool and consumable a kit template holds, in SKUs (ADR 0378).",
  kit_deliveries:
    "Each sending to a technician: their kit, once, when they join, and items after; its items are stock_transfers rows (ADR 0378).",
  leave_requests:
    "A technician's ask for leave from their phone, which Operations approve or decline on Tasks; an approval records the leave and names it.",
  leads:
    "Each booking, waitlist sign-up and try-on claim as the CRM receives it, and whether it has reached the CRM and FSM (ADR 0011, ADR 0012).",
  maintenance:
    'One row while D1 is being restored: the cron and the queue consumers stand still until it is deleted (runbook, "Restoring D1").',
  move_proposals:
    "A move to another day ops asked a client to confirm: where the visit would go, until when, and whether it was accepted, taken back or made moot (ADR 0115).",
  no_show_cases:
    "The evidence a no-show is ruled on, the ruling, and what a charge cost the client (ADR 0065, ADR 0072, ADR 0096).",
  no_show_disputes:
    "A client's dispute of a no-show's charge, one a charge, and ops' ruling on it, refunded or upheld, with their reason (ADR 0096).",
  no_show_refunds:
    "What a no-show's ruling gives back of the visit's payment, kept as owed with the ruling until it is refunded or left to ops (ADR 0096).",
  second_numbers:
    "The numbers a client writes and calls from beside the one they sign in with, from records merged into theirs (ADR 0397).",
  number_change_requests:
    "A client's change of mobile number: the codes proven on both numbers, and what ops decided (ADR 0042, ADR 0078).",
  ops_settings:
    "The business inputs ops set in the console, a row each; a row that is not there means the committed default (ADR 0061).",
  ops_settings_snapshot:
    "One row holding every `ops_settings` value, kept by that table's triggers: the one row a request reads (ADR 0088).",
  number_codes:
    "Each WhatsApp code sent to prove a number typed into the site, with the number and the code only as hashes (ADR 0081, ADR 0104).",
  lost_reasons:
    "Why a client is not going ahead with a fit after their consultation, as ops set them, one they took off kept as retired; none means the committed list (ADR 0149).",
  failure_reasons:
    "Why a hair system failed, as ops set them, one they took off kept as retired; none means the committed list (ADR 0273).",
  not_fitted_reasons:
    "Why a hair system could not be fitted today, as ops set them, one they took off kept as retired; none means the committed list (ADR 0270).",
  otp_challenges: "Each one-time code sent, as a hash, with its sends and attempts (ADR 0030, ADR 0052).",
  partial_reasons:
    "The reasons a job may be left partly done, as ops set them, one they took off kept as retired; none means the committed list (ADR 0087).",
  outbound_messages:
    "Each WhatsApp message, from queued to sent, delivered and read, with its words and buttons as it went (ADR 0041, ADR 0388).",
  pay_links:
    "Each payment link sent on WhatsApp, under the random token maneman.in/pay/<token> sends on to Razorpay by while it is open: the link, its amount, what it pays for and until when (ADR 0300).",
  payment_links:
    "The Razorpay payment link a consultation and fit in one visit is paid by once the client is fitted: one a visit, the product and its price, when Razorpay made and texted it, and the payment that paid it (ADR 0105).",
  payments: "The mirror of Razorpay's payments, and where each stands in Books (ADR 0044).",
  people:
    "One row per person, keyed by mobile number. D1 owns the identity; the CRM's and Books' IDs are only references (ADR 0011, ADR 0110).",
  photo_sets: "A visit's set of photographs, before or after (ADR 0028).",
  photos: "One photograph of a set, by its angle, and where it and its thumbnail are kept in R2 (ADR 0028, ADR 0093).",
  pieces:
    "Each piece fitted, its base and lot, the day it was fitted and the day it falls due, and a failure with its reason. `fsm_id` is FSM's ID for a piece mirrored from FSM, otherwise the row's own (ADR 0032, ADR 0110).",
  pincode_demand:
    "How often each pincode we do not serve is looked up on the site, a count a day, with nobody's data; Areas ranks the next to open by it (ADR 0224).",
  pincode_directory:
    "India Post's pincodes across India, one row each: its district, state, post offices and a point, refreshed each quarter from data.gov.in; ops open a city from it, and it holds nobody's data (ADR 0220).",
  pincode_launch_pincodes: "The pincodes each launch serves, one row each (ADR 0221).",
  pincode_launches:
    "A launch ops schedule: pincodes of one city served from a later day, which the cron serves on the day; scheduled, then live or cancelled, never deleted (ADR 0221).",
  po_letterhead:
    "One row, once ops set it: the legal name, GSTIN and delivery address a printed purchase order carries (ADR 0166).",
  price_book:
    "Every price from its date, and the only source of prices; an old row stays for what was sold under it (ADR 0045, ADR 0061).",
  razorpay_events: "Each Razorpay webhook event, once, by its event ID (ADR 0044).",
  referral_attributions:
    "A person who came through an invite, to the first invite they used, what became of its grant, and who attached it and why where ops did (ADR 0048, ADR 0089).",
  referral_codes: "A client's invite code, the version of their card, and how often the invite was opened (ADR 0048).",
  razorpay_settlements: "Each payout Razorpay made to the bank, its fee, and its transfer and fee in Books (ADR 0261).",
  refunds: "The mirror of Razorpay's refunds, and where each stands in Books (ADR 0044).",
  serviceable_pincodes:
    "Every NCR pincode, its area and city, and whether and since when we serve it (ADR 0048, ADR 0061).",
  services:
    "What clients may book: each kind of visit's services, their names, the line clients read under each, lengths and order, when each is retired, and its item in FSM's catalogue and in Books; the price book prices each by its kind and tier (ADR 0085, ADR 0110).",
  packages:
    "Each package a client chooses and stays on: how often its service visit falls due and how many months its hair system is worn; its first fit, service visit and replacement are rows of `services` under its code, which its hair systems name as their product (ADR 0211).",
  sessions:
    "The client app's and the technician app's sessions: whose, from which device, and when each ends or was revoked (ADR 0029, ADR 0052).",
  slot_claims:
    "What a hold or a visit takes of a technician's day, a row per half-slot and window, so no time is taken twice (ADR 0034, ADR 0069).",
  slot_holds:
    "A slot held while a client pays, at Checkout or by a payment link ops sent, and what became of it (ADR 0045, ADR 0068).",
  slot_times: "Each change of the day's half-slot times ops set, from the day it applies; never changed (ADR 0102).",
  spend_entries:
    "Spend to win clients, by the day, for a city or national, by channel: typed on the console's Spend page, taken from an ad account's CSV, or a society activation's costs; one taken off kept, with who and when (ADR 0150, ADR 0288).",
  ad_days:
    "Each ad's cost, views and clicks by the day, read from Google's and Meta's ad accounts, and for Meta who reached our page, watched or started a chat (ADR 0400).",
  ads: "Each ad's name, ad group and campaign as an ad account last gave them, with our copy of Meta's picture of it (ADR 0400).",
  ad_weeks:
    "Meta's figures for an ad over seven days that single days do not add up to: how often each saw it, and its ratings (ADR 0400).",
  ad_places:
    "Where Meta showed each ad by the day, in Reels, Feed, Stories or elsewhere, and what it cost there (ADR 0400).",
  search_share_days:
    "How much of the searches it could have shown in each Google search campaign was shown in, by the day, and the shares lost to budget and to rank (ADR 0400).",
  site_session_days:
    "The site's visits as GA4 counts them, by the day and the visit's source, medium and campaign (ADR 0426).",
  visitors:
    "Each browser the site's visitor cookie names, with the reference its WhatsApp messages end with, and the person once a number names them (ADR 0288).",
  touches:
    "Everything that reached us carrying where it came from, a page of the site, a WhatsApp chat or a call, with its channel by the rule; a person's once their number names it (ADR 0288).",
  person_attribution:
    "Each person's first and last touch and their channels, what they told ops of how they heard of us, whether they asked us to stop sharing with Google and Meta (ADR 0288), and, of a lead, whether we may call (ADR 0413, 0416).",
  conversions:
    "Each lead, consultation booked and done, and payment, recorded once for Google and Meta, with the client's channels when it happened and each platform's send (ADR 0288).",
  retarget_signals:
    "Each try-on whose look reached the person's WhatsApp, recorded once for Meta and GA4 to retarget, never as a lead, and each platform's send (ADR 0362).",
  audience_members:
    "Each client whose first fit was paid, once a list: added to Google's and Meta's lists of our clients, so our ads for a first fitting skip them, and taken off when they are erased, ask us to stop, or their first fit's payment is refunded in full (ADR 0355).",
  campaign_links:
    "Growth's campaign links: a society activation's or an offer's short link, its tags, code and discount for the first fit, and when it was retired (ADR 0288).",
  standard_costs:
    "What each first fit and replacement product costs us, from its date, for the margin figures until stock lots carry what was paid; an old row stays for the visits under it (ADR 0152).",
  staff:
    "Each member of staff on the console's Staff list, by their Access e-mail, and whether they are let in (ADR 0109).",
  handoff_notes:
    "The note a technician leaves at a visit's close for whoever takes the client's next job, one a visit, shown as Handoff on that job (ADR 0242).",
  staff_access_mode: "One row: whether the console enforces the Staff list yet, and who last set it (ADRs 0109, 0342).",
  roles:
    "The business's own roles, each named, and who made and last changed it; the built-in ones are the release's (ADR 0335).",
  role_levels: "Each of the business's own roles' level in each area it reaches (ADR 0335).",
  staff_roles: "The roles each member of staff holds, each at a place: national, a zone or a city (ADR 0335).",
  staff_notes:
    "Staff's short notes on a client, at the top of their page: a change writes a new note in the place of the one before, and one taken off is marked so, never deleted, until an erasure.",
  staff_service_tokens:
    "The Access service tokens let in as every caller was before the Staff list, such as CI's (ADR 0109).",
  sos_alerts:
    "A technician's SOS, kept until ops mark it handled: whose, the visit, when, said safe, and where they were while it is open (ADR 0248).",
  step_send_backs:
    "A landed step of a visit ops sent back to its technician with why; it lands again even after the close, which clears it (ADR 0246).",
  stock_balances:
    "What each place holds of each consumable, and when it last counted it: the sum of its rows in `stock_movements`, kept by triggers as each is written (ADR 0087).",
  stock_places:
    "Where stock is kept, as a tree: the national warehouse, zone hubs, city stockrooms and a kit for each technician, which a trigger adds with them (ADR 0155).",
  stock_lots:
    "Each lot of a stock code a delivery brought: the supplier's lot, or the day it was received, and the day it expires (ADR 0157).",
  stock_lot_moves: "What each movement moved of each lot, soonest to expire first, at the movement's place (ADR 0157).",
  stock_lot_balances:
    "What each place holds of each lot: the sum of its rows in `stock_lot_moves`, kept by triggers as each is written (ADR 0157).",
  stock_transfers:
    "Each transfer sent to a warehouse, a hub or a stockroom: what left, from where, to where, and whether it arrived, in full or short, or was sent back (ADR 0158).",
  piece_returns:
    "Each piece that came off a client at a replacement, held in the technician's kit as returned until handed in (ADR 0163).",
  stock_units:
    "Each hair system piece labelled: its label, stock code and lot, and where it is now, held at a place, in transit, fitted or gone (ADR 0161).",
  stock_unit_events:
    "Each unit's history, only ever added to: the state it moved into, where, and by which movement (ADR 0161).",
  stock_movements:
    "Every movement of a consumable into or out of the central store or a technician's kit, never changed; what a place holds is the sum of its rows (ADR 0087).",
  stored_objects:
    "Each object client-photos and referral-cards hold, and its size, written as it is stored and deleted as it is, so the storage meter never counts one twice (ADR 0093).",
  storage_meter:
    "What the apps' two buckets, client-photos and referral-cards, hold together: one row, the sum of `stored_objects` kept beside it, and the last mark of the share ops were told of (ADR 0093); and the last mark of the database's own size they were told of.",
  targets:
    "Each month's target for a city, by measure, as set on the console's Targets page; set again, it is replaced (ADR 0154).",
  staff_tasks:
    "A task ops wrote themselves on Tasks: what needs doing, the department it is for, the client it is about if any, its city, when it is due, who wrote it and who marked it done (ADR 0302).",
  task_closures:
    "A task on the Tasks board ops closed without doing its thing, a visit left partly done alone, with why, who and when, by the task's group and its row's id (ADR 0092).",
  task_owners:
    "The member of staff a task on the Tasks board is theirs, by Access e-mail, by the task's group, its row's id and, where that row can be a new task again, its episode; a task with no row for it is nobody's (ADR 0092).",
  task_snoozes:
    "A task on the Tasks board snoozed until a moment, off the board and its counts until then, by the task's group, its row's id and its episode (ADR 0303).",
  task_spans:
    "Each task the Tasks board has held, by its group, row and episode: the client's city, when it opened and the night it was first found gone, from which the reporting copy counts Care cases (ADR 0147).",
  technician_devices: "The phones technicians work from, each bound to a session and revocable by ops (ADR 0052).",
  technician_hours:
    "A technician's own week: a row for each day they work, with its hours. One with no rows works their city's hours every day (ADR 0210).",
  technician_leave:
    "A technician's leave, in whole days or between two times of one day, which the clash check reads beside `slot_claims` (ADR 0062, ADR 0210).",
  technicians:
    "Each technician: name, initials, mobile number, zone and city, as ops keep them on the Technicians page. `fsm_id` is the ID FSM gave a technician it once held, otherwise one of ours. `city` places them for staff access (ADR 0032, ADR 0052, ADR 0109, ADR 0110).",
  tryon_jobs: "One try-on render: the photograph, the look, the provider's job and the result (ADR 0014, ADR 0015).",
  tryon_sessions:
    "The try-on gate's session, which showed a visitor their result (ADR 0014); written no more since the look goes to WhatsApp only (ADR 0104).",
  visit_blackouts: "Days on which no visit is offered.",
  site_word_publishes:
    "Each publish of the site's words from the Words page: the changed lines as they stood, which each build of the site lays over its copy (ADR 0127).",
  word_versions:
    "Every wording a line of the site or a WhatsApp message has had on the Words page; the newest is in force (ADR 0126).",
  referral_channels:
    "Partners who send us clients on their own code: the friend's reward and the partner's commission (ADR 0123).",
  channel_attributions:
    "A person who came through a partner's code, and what the friend and the partner earned once fitted (ADR 0123).",
  partner_payouts:
    "Each month's payment to a partner, as Finance made it from the payout tool, with its reference (ADR 0124).",
  pay_grades: "The seniority grades Finance names for technicians' pay per visit (ADR 0122).",
  visit_pay_rates:
    "What a visit pays a technician, beside their salary: per grade and kind of visit, for every city or one, from a date (ADR 0122).",
  technician_grades:
    "A technician's pay grade from a day on, so each visit is paid on the grade held on its day (ADR 0311).",
  city_blackouts: "Days on which no visit is offered in one city alone (ADR 0119).",
  city_prices: "A price a city sets apart from the book's, from a day, which comes first there (ADR 0198).",
  city_settings: "A rule a city sets apart from the national one: its check-in radius or reminder hour (ADR 0198).",
  visit_positions:
    "Where a technician is on a visit, the latest reading alone, from check-in to the close; deleted then, or by the sweep after 12 hours (ADR 0248).",
  gst_registrations:
    "A state's own GST registration, which supplies the visits in it, and its Books branch (ADR 0198).",
  visit_changes:
    "Each move or cancel a client made, and each cancel ops made, with its notice and what it cost (ADR 0046).",
  visit_outcomes:
    "What an appointment became once it closed, or ops closed it by hand: the outcome, its reason and its times " +
    "(ADR 0032, ADR 0074).",
  waitlist_entries:
    "Someone waiting for us to reach their pincode, or their city, and whether they were told it launched (ADR 0424).",
  zones: "A region made of cities, as NCR is, which a grant of staff access may name (ADR 0109).",
  zoho_access_tokens:
    "Each Zoho client's access token, the CRM's, FSM's and Books', and the lease one caller holds while it asks for a new one (ADR 0070, ADR 0110).",
};

/**
 * Where a migration's note on a column named a module that has since moved: the migrations are never edited, so the
 * document says where it is now. Each under src/, written without it, since the old paths are gone.
 */
export const PATHS_MOVED: Readonly<Record<string, string>> = Object.fromEntries(
  [
    ["domain/asked-windows.ts", "src/domain/booking/asked-windows.ts"],
    ["domain/client-notes.ts", "src/domain/clients/client-notes.ts"],
    ["domain/tasks.ts", "src/domain/ops/tasks.ts"],
    ["domain/audit.ts", "src/domain/platform/audit.ts"],
    ["domain/referral-grants.ts", "src/domain/referrals/referral-grants.ts"],
    ["domain/books-erasure.ts", "src/domain/books/books-erasure.ts"],
    ["routes/client-refer.ts", "src/routes/client/refer.ts"],
    ["config/ops-settings.ts", "src/policy/ops-settings.ts"],
    ["domain/fsm-mirror.ts", "docs/decisions/0110-field-work-without-fsm.md, which retired the FSM mirror"],
  ].map(([from = "", to = ""]) => [`src/${from}`, to]),
);

/** A column whose migration's note no longer says what it is today, in today's words. */
export const NOTES_NOW: Readonly<Record<string, string>> = {
  "supplier_claims.failed_points":
    "A JSON array of the IDs of the checks failed (src/domain/purchasing/qc-points.ts); null for any other claim, or one made before.",
  "stock_balances.place": "'central' for the central store; for a technician's kit, their ID.",
  "technicians.mobile_e164":
    "The technician's own number, as ops keep it on the Technicians page, which they sign in with by a one-time code, " +
    "the same flow as clients' but a separate role (src/routes/tech/auth.ts). NULL for a technician with no number, " +
    "who then cannot sign in.",
};
