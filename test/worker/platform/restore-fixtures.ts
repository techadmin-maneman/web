// A row in every table, as the database held them at <T>, and what was written since: for test/worker/platform/restore-carry.test.ts.
// The rows at <T> fire every trigger, so the carry-back meets each table that refuses a delete and each one a trigger
// writes to; the visits' upkeep follows them, as the domain writes it. A new table needs a row here; the test names any
// table left empty.

import { EVERY_VISIT_UPKEEP } from "../../../scripts/lib/every-visit-upkeep.ts";

const AT = "2026-09-21T06:30:00.000Z";
const SINCE = "2026-10-02T06:30:00.000Z";
const LATER = "2026-12-31T06:30:00.000Z";

/** Every table's rows at <T>, beside what the migrations themselves put in. */
export const ROWS_AT_T: readonly string[] = [
  // A fitted client, whose name has an apostrophe, and a friend they invited, who has a consultation booked.
  `INSERT INTO people (id, created_at, mobile_e164, name, contactable)
     VALUES ('p1', '${AT}', '+919810000001', 'Arjun D''Souza', 1)`,
  // Beside the friend, another record of the client who comes after <T>, merged into theirs then; and two records of one
  // client, merged since (MERGED_SINCE_T), the one kept having no number, no customer in Books and an open invite.
  `INSERT INTO people (id, created_at, mobile_e164, name)
     VALUES ('p2', '${AT}', '+919810000002', 'Rohit Malhotra'), ('p4', '${AT}', '+919810000004', 'Meera O'),
       ('p6', '${AT}', 'released:p6', 'Kunal Sethi'), ('p7', '${AT}', '+919810000007', 'Kunal S')`,
  `UPDATE people SET books_customer_id = 'bc7' WHERE id = 'p7'`,
  `INSERT INTO second_numbers (mobile_e164, person_id, added_at)
     VALUES ('+919810000021', 'p1', '${AT}'), ('+919810000022', 'p1', '${AT}')`,
  `INSERT INTO leads (id, person_id, created_at, source, city, request_id) VALUES ('l1', 'p2', '${AT}', 'form', 'Gurgaon', 'r1')`,
  `INSERT INTO visit_blackouts (date, reason) VALUES ('2026-10-02', 'Gandhi Jayanti')`,
  `INSERT INTO city_blackouts (date, city, reason) VALUES ('2026-10-03', 'Gurgaon', 'Local holiday')`,
  `INSERT INTO city_prices (item, tier, city, amount_ex_gst, gst_percent, valid_from)
     VALUES ('service', 'standard', 'Mumbai', 400000, 18, '2026-10-01')`,
  `INSERT INTO city_settings (city, key, value, updated_by, updated_at)
     VALUES ('Mumbai', 'checkin_radius_m', '400', 'ops@localhost', '2026-09-20T06:00:00.000Z')`,
  `INSERT INTO gst_registrations (state_code, gstin, books_branch_id, added_by, added_at)
     VALUES ('MH', '27AAACM1234A1Z1', NULL, 'ops@localhost', '2026-09-20T06:00:00.000Z')`,
  `INSERT INTO counters (scope, key, window_start, count) VALUES ('otp_send', 'a-hash', '${AT}', 1)`,
  `INSERT INTO idempotency (key, route, request_hash, created_at) VALUES ('k1', 'POST /api/holds', 'h-hash', '${AT}')`,
  `INSERT INTO zoho_access_tokens (client, access_token, expires_at) VALUES ('crm', 'a-token', '${LATER}')`,
  `INSERT INTO events (id, created_at, name) VALUES ('e1', '${AT}', 'lead_created')`,
  `INSERT INTO tryon_jobs (id, created_at, upload_key, state, person_id, lead_id, photo_consent_version, photo_consent_at,
     ip_hash, request_id)
     VALUES ('j1', '${AT}', 'uploads/j1', 'ready', 'p2', 'l1', 'photo-v1', '${AT}', 'a-hash', 'r1'),
       ('j2', '${AT}', 'uploads/j2', 'ready', 'p2', 'l1', 'photo-v1', '${AT}', 'a-hash', 'r2')`,
  `UPDATE tryon_jobs SET kept_at = '${AT}' WHERE id = 'j2'`,
  `INSERT INTO tryon_sessions (id, person_id, created_at, expires_at) VALUES ('ts1', 'p2', '${AT}', '${LATER}')`,
  `INSERT INTO retarget_signals (event_id, signal, subject_id, person_id, occurred_at, meta_state, ga4_state, created_at)
     VALUES ('tryon_look_shared.j1', 'tryon_look_shared', 'j1', 'p2', '${AT}', 'sent', 'skipped', '${AT}')`,
  `INSERT INTO audit_log (id, at, surface, actor_kind, actor, action, subject_kind, subject_id)
     VALUES (1, '${AT}', 'ops', 'staff', 'ops@example.com', 'ops.call', 'person', 'p1')`,
  `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state)
     VALUES ('m1', '${AT}', 'p1', 'visit_reminder', 'appointment', 'ap1', 'queued')`,
  `INSERT INTO pay_links (id, person_id, subject_kind, subject_id, url, amount, what, open_until, made_at)
     VALUES ('pl1', 'p1', 'hold', 'h1', 'https://rzp.io/rzp/pl1', 200000, 'service visit', '${LATER}', '${AT}')`,
  `INSERT INTO advance_links (id, person_id, tier, price, share_percent, amount, amount_ex_gst, gst_percent, closes_at,
       sent_by, created_at, updated_at)
     VALUES ('al1', 'p1', 'natural', 3000000, 20, 600000, 508475, 18, '${LATER}', 'ops@example.com', '${AT}', '${AT}')`,
  `INSERT INTO staff_tasks (id, department, what, person_id, city, due_at, created_by, created_at)
     VALUES ('st1', 'customer_care', 'Call back about the evening slot', 'p1', NULL, '${LATER}', 'ops@example.com', '${AT}')`,
  `INSERT INTO task_snoozes (task_group, subject_id, episode, task_since, until, snoozed_by, snoozed_at)
     VALUES ('staff_task_customer_care', 'st1', '', '${AT}', '${LATER}', 'ops@example.com', '${AT}')`,
  `INSERT INTO otp_challenges (id, created_at, person_id, purpose, channel, last_sent_at, expires_at)
     VALUES ('o1', '${AT}', 'p1', 'login', 'whatsapp', '${AT}', '${LATER}')`,
  `INSERT INTO number_codes (id, created_at, mobile_hash, code_hash, expires_at)
     VALUES ('nc-code1', '${AT}', 'a-hash', 'c-hash', '${LATER}')`,
  `INSERT INTO sessions (id, subject_kind, subject_id, created_at, last_seen_at, expires_at)
     VALUES ('s1', 'technician', 't1', '${AT}', '${AT}', '${LATER}')`,
  `INSERT INTO sessions (id, subject_kind, subject_id, created_at, last_seen_at, expires_at)
     VALUES ('s2', 'client', 'p1', '${AT}', '${AT}', '${LATER}')`,
  `INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode)
     VALUES ('a1', 'p1', '${AT}', '1 A Road', 'DLF Phase 1', 'Gurgaon', '122002')`,
  `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state)
     VALUES ('nc1', 'p1', '${AT}', '+919810000009', 'verifying')`,
  `INSERT INTO deletion_requests (id, person_id, created_at, state) VALUES ('dr1', 'p2', '${AT}', 'requested')`,
  `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at)
     VALUES ('c1', 'p1', 'contact', 'contact-v1', 1, '${AT}'), ('c4', 'p4', 'contact', 'contact-v1', 1, '${AT}')`,
  `INSERT INTO terms_acceptances (id, person_id, terms_version, privacy_version, source, created_at)
     VALUES ('ta1', 'p1', '1.00', '1.00', 'site_booking', '${AT}'),
       ('ta4', 'p4', '1.00', '1.00', 'site_booking', '${AT}')`,
  // The client turned measurement off; the friend proved their number, and was given the key PostHog measures them under.
  `INSERT INTO usage_choices (id, person_id, measured, source, created_at) VALUES ('uc1', 'p1', 0, 'app_profile', '${AT}'),
     ('uc4', 'p4', 1, 'app_profile', '${AT}')`,
  `INSERT INTO usage_keys (person_id, usage_key, created_at) VALUES ('p2', '0123456789abcdef0123456789abcdef', '${AT}')`,
  // The friend is in a cohort Growth shows in the console, and was sent its message.
  `INSERT INTO usage_cohorts (posthog_id, name, posthog_count, calculated_at, synced_at)
     VALUES (41, 'Booked, never paid', 1, '${AT}', '${AT}')`,
  `INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (41, 'p2', '${AT}')`,
  `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
     VALUES ('cs1', 41, 'p2', 'cohort_app_v1', '${AT}')`,
  `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at, step, started_at)
     VALUES ('fr1', 'after', 1, 'p1', 'appointment', 'a1', 'demo_done', '${AT}', '${AT}', 'two_days', '${AT}')`,
  `INSERT INTO flow_steps_done (run_id, step, kind, state, result, made_id, at)
     VALUES ('fr1', 'follow_up', 'message', 'done', 'sent', 'm1', '${AT}')`,
  // New words for a flow's message, approved, and with WhatsApp in one language.
  `INSERT INTO message_wordings (id, message, version, name, category, image_header, revision, approved_by, approved_at, created_at)
     VALUES ('mw1', 'fit_nudge_v1', 1, 'fit_nudge_v1_w1_0a1b2c3d4e5f', 'marketing', 0, 'r1', 'ops@example.com', '${AT}', '${AT}')`,
  `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, set_by, set_at, status, asked_at)
     VALUES ('mw1', 'en', 'Hi {{1}}.', '[1]', '[]', 'ops@example.com', '${AT}', 'with_whatsapp', '${AT}'),
            ('mw1', 'hi', 'Namaste {{1}}.', '[1]', '[]', NULL, NULL, 'approved', NULL)`,
  // A message ops wrote themselves, and the words of a call, approved with us alone.
  `INSERT INTO flow_messages (id, name, kind, about_visit, revision, made_by, made_at)
     VALUES ('own_0a1b2c3d4e5f0a1b2c3d4e5f', 'A thank you', 'visit', 1, 'r1', 'ops@example.com', '${AT}')`,
  `INSERT INTO call_wordings (id, flow_id, step, version, words, revision, set_by, set_at, approved_by, approved_at)
     VALUES ('cw1', 'after', 'call', 1, '{}', 'r1', 'ops@example.com', '${AT}', 'ops@example.com', '${AT}')`,
  `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, result, seconds, created_at, ended_at)
     VALUES ('ca1', 'p1', 'fr1', 'after', 'call', 1, 'ended', 1, 2, '${AT}', 'done', 48, '${AT}', '${AT}')`,
  `INSERT INTO call_reviews (id, call_id, person_id, nth, what, by, at)
   VALUES ('cr1', 'k1', 'p1', 1, 'agreed', 'neha.kapoor@example.com', '${AT}')`,
  `INSERT INTO call_callers (id, kind_id, name, part, goes_well, kept_by, kept_at)
   VALUES ('cc1', 'service_due', 'Has to ask at home', 'You have two minutes.', 'It agrees to call again', 'neha.kapoor@example.com', '${AT}')`,
  `INSERT INTO call_tries (id, kind_id, caller_id, staff, language, shape, said, sent_hash, provider, state, placed_at)
   VALUES ('cy1', 'service_due', 'cc1', 'neha.kapoor@example.com', 'hi', '{}', 's1', 'h1', 'bolna', 'placing', '${AT}')`,
  `INSERT INTO call_tallies (id, kind_id, kind_version, placed_on, answered, broken, lines)
   VALUES ('ct1', 'service_due', 1, '2026-01-01', 1, 0, '{}')`,
  `INSERT INTO calls_to_us (id, provider, provider_call_id, heard_at, settled_at) VALUES ('ctu1', 'bolna', 'theirs', '${AT}', '${AT}')`,
  `INSERT INTO late_yeses (call_id, what, starts_at, asked_at) VALUES ('ctu1', 'demo', '${AT}', '${AT}')`,
  `INSERT INTO call_rules (key, value, set_by, set_at) VALUES ('away_en', 'Care are away.', 'neha.kapoor@example.com', '${AT}')`,
  `INSERT INTO call_stops (id, person_id, source, at) VALUES ('cs1', 'p1', 'on_call', '${AT}')`,
  `INSERT INTO call_asks (id, call_id, person_id, flow_id, flow_step, asked_at, outcome, ended_at, decided_by)
     VALUES ('ck1', 'ca1', 'p1', 'after', 'call', '${AT}', 'call', '${AT}', 'growth@example.com')`,
  // The issue the client raised, which PostHog hears nothing of, as they turned measurement off.
  `INSERT INTO usage_events (id, event, subject_id, person_id, occurred_at, state, error, created_at)
     VALUES ('ue1', 'issue_raised', 'r1', 'p1', '${AT}', 'skipped', 'not_measured', '${AT}')`,
  `INSERT INTO erasure_follow_ups (person_id, erased_at) VALUES ('p2', '${AT}')`,
  // A society activation's link, a visitor it brought, and their touch and attribution (ADR 0288).
  `INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign, pincode, held_date,
       created_by, created_at)
     VALUES ('cl1', 'society', 'green-valley', 'GV2345', 'Green Valley', 'society', 'offline',
       'green-valley-20260926', '122002', '2026-09-26', 'growth@maneman.in', '${AT}')`,
  `INSERT INTO visitors (id, ref, person_id, created_at, seen_at) VALUES ('v1', 'AAAAA', 'p1', '${AT}', '${AT}')`,
  `INSERT INTO touches (id, at, via, visitor_id, person_id, link_id, code_kind, channel, campaign_signal)
     VALUES ('to1', '${AT}', 'site', 'v1', 'p1', 'cl1', 'society', 'society', 1)`,
  `INSERT INTO person_attribution (person_id, first_touch_id, last_touch_id, attributed_channel, last_touch_channel,
       updated_at)
     VALUES ('p1', 'to1', 'to1', 'society', 'society', '${AT}')`,
  `INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at)
     VALUES ('t1', 't1', 'A Technician', 'AT', 1, '${AT}')`,
  `INSERT INTO fsm_items (fsm_id, name, type, updated_at) VALUES ('i1', 'Bond strip', 'Part', '${AT}')`,
  // A partner, and the friend who came through its code (docs/decisions/0123-partner-referral-channels.md).
  `INSERT INTO referral_channels (id, name, code, friend_visits, valid_days, commission, created_by, created_at)
     VALUES ('rc1', 'Looks Salon', 'LSK7P2QX', 2, 180, 150000, 'growth@maneman.in', '${AT}')`,
  `INSERT INTO channel_attributions (id, channel_id, referred_person_id, first_touch_at, via, created_at, updated_at)
     VALUES ('ca1', 'rc1', 'p1', '${AT}', 'consultation', '${AT}', '${AT}')`,
  `INSERT INTO partner_payouts (id, channel_id, month, amount, paid_on, reference, recorded_by, recorded_at)
     VALUES ('pp1', 'rc1', '2026-08', 150000, '2026-09-05', 'UTR0905', 'finance@maneman.in', '${AT}')`,
  `INSERT INTO spend_entries (id, month, city, channel, amount, entered_by, entered_at)
     VALUES ('se1', '2026-08', 'Gurgaon', 'partner', 2500000, 'growth@maneman.in', '${AT}')`,
  // An ad's day, its name, its week, a place it ran, a campaign's search share and the site's visits from GA4
  // (docs/decisions/0426-the-marketing-page.md).
  `INSERT INTO ad_days (channel, spent_date, ad_id, account_campaign_id, amount, impressions, clicks, read_at)
     VALUES ('meta_ads', '2026-09-20', 'ad1', 'camp1', 50000, 4000, 60, '${AT}')`,
  `INSERT INTO ads (channel, ad_id, account_campaign_id, name, read_at)
     VALUES ('meta_ads', 'ad1', 'camp1', 'Before and after', '${AT}')`,
  `INSERT INTO ad_weeks (ad_id, last_date, read_at) VALUES ('ad1', '2026-09-20', '${AT}')`,
  `INSERT INTO ad_places (spent_date, ad_id, place, amount, impressions, clicks, read_at)
     VALUES ('2026-09-20', 'ad1', 'reels', 30000, 2500, 40, '${AT}')`,
  `INSERT INTO search_share_days (spent_date, account_campaign_id, impressions, read_at)
     VALUES ('2026-09-20', 'camp2', 1200, '${AT}')`,
  `INSERT INTO site_session_days (session_date, source, medium, campaign, sessions, engaged_sessions, read_at)
     VALUES ('2026-09-20', 'google', 'cpc', 'gurgaon-search', 90, 60, '${AT}')`,
  // A pay grade and its rate for a service visit (docs/decisions/0122-technician-pay-per-visit.md).
  `INSERT INTO pay_grades (id, name, created_by, created_at) VALUES ('pg1', 'Senior', 'finance@maneman.in', '${AT}')`,
  `INSERT INTO visit_pay_rates (id, grade_id, city, visit_kind, amount, effective_from, set_by, set_at)
     VALUES ('vr1', 'pg1', NULL, 'service', 30000, '2026-09-01', 'finance@maneman.in', '${AT}')`,
  // A technician's grade from a day (docs/decisions/0311-dated-technician-grades.md).
  `INSERT INTO technician_grades (technician_id, grade_id, effective_from, set_by, set_at)
     VALUES ('t1', 'pg1', '2026-09-01', 'finance@maneman.in', '${AT}')`,
  // A line of the site given new words on the Words page (docs/decisions/0126-the-words-page.md).
  `INSERT INTO word_versions (id, key, text, set_by, set_at)
     VALUES ('wv1', 'site:home/hero.title', 'Hair, fitted at home.', 'growth@maneman.in', '${AT}')`,
  // A client's thread in the Care inbox, and what they wrote (docs/decisions/0129-the-care-inbox.md).
  `INSERT INTO conversations (id, person_id, mobile_e164, opened_at, last_message_at, last_inbound_at, created_at,
     updated_at)
     VALUES ('cv1', 'p1', '+919810000001', '${AT}', '${AT}', '${AT}', '${AT}', '${AT}')`,
  `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
     VALUES ('cm1', 'cv1', 'in', 'client', 'Hello', '${AT}', '${AT}')`,
  // The photograph that came with it (docs/decisions/0410-photos-in-the-chat.md).
  `INSERT INTO chat_photos (id, conversation_id, message_id, state, object_key, content_type, created_at)
     VALUES ('ph1', 'cv1', 'cm1', 'kept', 'chats/cv1/ph1.jpg', 'image/jpeg', '${AT}')`,
  // When our Instagram account was linked and last read (docs/decisions/0414-instagram-in-the-inbox.md).
  `INSERT INTO instagram_reads (account_id, linked_at, read_at) VALUES ('17841400000000001', '${AT}', '${AT}')`,
  // Their Care person (docs/decisions/0131-care-people.md).
  `INSERT INTO care_owners (person_id, email, since, assigned_by) VALUES ('p1', 'care@maneman.in', '${AT}', 'system')`,
  // Growth's, as they follow a lead up (docs/decisions/0413-leads-for-growth.md).
  `INSERT INTO lead_owners (person_id, email, since, assigned_by) VALUES ('p1', 'growth@maneman.in', '${AT}', 'system')
     ON CONFLICT (person_id) DO UPDATE SET email = excluded.email`,
  `INSERT INTO lead_contacts (id, person_id, way, outcome, note, logged_by, at)
     VALUES ('lc1', 'p1', 'call', 'later', 'Free after six.', 'growth@maneman.in', '${AT}')`,
  `INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at)
     VALUES ('p1', '${AT}', 'contact', 'growth@maneman.in', '${AT}')`,
  `INSERT INTO staff_notes (id, person_id, body, written_by, written_at)
     VALUES ('sn1', 'p1', 'Prefers mornings.', 'ops@maneman.in', '${AT}')`,
  `INSERT INTO crm_contact_updates (person_id, owed_at, changed_at) VALUES ('p1', '${AT}', '${AT}')`,
  // An alert for their technicians, and a note left for the next (docs/decisions/0242-client-record.md).
  `INSERT INTO client_alerts (id, person_id, body, staff, written_at)
     VALUES ('al1', 'p1', 'Allergic to latex.', 'ops@maneman.in', '${AT}')`,
  `INSERT INTO vendor_breakers (vendor, failures) VALUES ('crm', 1)`,
  // A matter sent to their city (docs/decisions/0135-city-matters.md).
  `INSERT INTO city_matters (id, person_id, conversation_id, city, note, raised_by, raised_at)
     VALUES ('cm-city-1', 'p1', 'cv1', 'Gurgaon', 'Needs a re-fit.', 'care@maneman.in', '${AT}')`,
  // A free visit Care gave them (docs/decisions/0143-remedies.md).
  `INSERT INTO remedies (id, person_id, visits, reason, note, given_by, given_at, state)
     VALUES ('rm1', 'p1', 1, 'fit_problem', 'Edge lifting.', 'care@maneman.in', '${AT}', 'given')`,
  // A saved answer (docs/decisions/0141-quick-replies.md).
  `INSERT INTO quick_replies (id, title, text, created_by, created_at)
     VALUES ('qr1', 'Booked', 'You are booked for {next_visit}.', 'lead@maneman.in', '${AT}')`,
  // The name clients know them by (docs/decisions/0136-care-names.md).
  `INSERT INTO care_names (email, name, set_by, set_at) VALUES ('care@maneman.in', 'Asha', 'lead@maneman.in', '${AT}')`,
  // Their days off (docs/decisions/0134-care-cover.md).
  `INSERT INTO care_weekly_off (email, weekday, set_by, set_at) VALUES ('care@maneman.in', 0, 'lead@maneman.in', '${AT}')`,
  `INSERT INTO care_leave (id, email, from_date, to_date, set_by, set_at)
     VALUES ('cl1', 'care@maneman.in', '2026-10-20', '2026-10-22', 'lead@maneman.in', '${AT}')`,
  `INSERT INTO site_word_publishes (id, words, lines, published_by, published_at)
     VALUES ('sp1', '{}', 0, 'growth@maneman.in', '${AT}')`,
  // Their first fit, done: last_visits follows it.
  `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, technician_id, status, synced_at)
     VALUES ('ap1', 'ap1', 'p1', 'first_fit', '2026-09-22T03:30:00.000Z', '2026-09-22T06:30:00.000Z', 't1',
             'completed', '${AT}')`,
  `INSERT INTO handoff_notes (appointment_id, person_id, technician_id, body, written_at)
     VALUES ('ap1', 'p1', 't1', 'Use the softer tape.', '${AT}')`,
  // Their technician's word from the job card (docs/decisions/0145-technician-presets.md).
  `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
     VALUES ('tu1', 'ap1', 't1', 'on_the_way', 20, '${AT}', '${AT}')`,
  // The friend's consultation: their request reads as booked.
  `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, technician_id, status, synced_at)
     VALUES ('ap2', 'ap2', 'p2', 'consultation', '2026-10-05T03:30:00.000Z', '2026-10-05T04:30:00.000Z', 't1',
             'scheduled', '${AT}')`,
  // Their replacement, booked after their piece falls due: the piece reads as booked, and their partial fit as followed up.
  `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, technician_id, status, synced_at)
     VALUES ('ap3', 'ap3', 'p1', 'replacement', '2026-12-01T03:30:00.000Z', '2026-12-01T06:30:00.000Z', 't1',
             'scheduled', '${AT}')`,
  `INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES ('ps1', 'ap1', 'after', '${AT}')`,
  `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
     VALUES ('ph1', 'ps1', 'front', 'visits/ap1/after-front.jpg', 'image/jpeg', 1000, '${AT}', '${AT}')`,
  `INSERT INTO payments (id, person_id, appointment_id, razorpay_payment_id, amount, currency, status, captured_at,
     created_at, updated_at)
     VALUES ('pay1', 'p1', 'ap1', 'pay_1', 2500000, 'INR', 'captured', '${AT}', '${AT}', '${AT}')`,
  `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, updated_at)
     VALUES ('rf1', 'pay1', 'rfnd_1', 100000, 'processed', '${AT}', '${AT}')`,
  `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, ended_at, answer, nth)
     VALUES ('dk1', 'pay1', 100000, 'pp-dk1', '${AT}', '${AT}', 'made', 1)`,
  `INSERT INTO refunds_owed (id, kind, payment_id, appointment_id, what, amount, created_at, settled_at)
     VALUES ('ow1', 'add_on', 'pay1', 'ap1', 'for dye at visit ap1', 80000, '${AT}', '${AT}')`,
  `INSERT INTO razorpay_events (event_id, event, received_at) VALUES ('evt_1', 'payment.captured', '${AT}')`,
  `INSERT INTO razorpay_settlements (id, amount, fees, tax, settled_at, received_at) VALUES ('setl_1', 190000, 4720, 720, '${AT}', '${AT}')`,
  `INSERT INTO slot_holds (id, person_id, type, date, window_label, technician_id, start_unit, amount, amount_ex_gst,
     gst_percent, state, appointment_id, expires_at, created_at, updated_at)
     VALUES ('h1', 'p1', 'first_fit', '2026-09-22', 'morning', 't1', 0, 2500000, 2118644, 18, 'booked', 'ap1',
             '${AT}', '${AT}', '${AT}')`,
  `INSERT INTO dropped_orders (order_id, hold_id, dropped_at) VALUES ('order_dropped', 'h1', '${AT}')`,
  `INSERT INTO slot_claims (technician_id, date, claim, hold_id) VALUES ('t1', '2026-09-22', 'unit-0', 'h1')`,
  `INSERT INTO slot_hold_add_ons (hold_id, add_on, minutes, amount, amount_ex_gst, gst_percent)
     VALUES ('h1', 'dye', 30, 80000, 76190, 5)`,
  `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, created_at)
     VALUES ('vc1', 'ap2', 'p2', 'moved', 'free', '2026-10-04T03:30:00.000Z', '${AT}')`,
  `INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122002', 'DLF Phase 1', 'Gurgaon', 1)`,
  `INSERT INTO pincode_demand (pincode, day, checks) VALUES ('400050', '2026-09-20', 3)`,
  `INSERT INTO pincode_launches (id, city, go_live_on, state, created_by, created_at)
     VALUES ('pl1', 'Gurgaon', '2026-10-01', 'scheduled', 'ops@example.com', '${AT}')`,
  `INSERT INTO pincode_launch_pincodes (launch_id, pincode) VALUES ('pl1', '122002')`,
  `INSERT INTO pincode_directory (pincode, district, state, office_names, refreshed_on)
     VALUES ('122002', 'GURGAON', 'HARYANA', 'DLF Phase 1 S.O', '2025-10-03')`,
  `INSERT INTO referral_codes (code, person_id, created_at, updated_at) VALUES ('ARJUN1', 'p1', '${AT}', '${AT}')`,
  `INSERT INTO referral_attributions (id, code, referred_person_id, first_touch_at, via, grant_state, created_at,
     updated_at)
     VALUES ('ra1', 'ARJUN1', 'p2', '${AT}', 'consultation', 'pending', '${AT}', '${AT}'),
       ('ra6', 'ARJUN1', 'p6', '${AT}', 'consultation', 'pending', '${AT}', '${AT}'),
       ('ra7', 'ARJUN1', 'p7', '${AT}', 'consultation', 'granted', '${AT}', '${AT}')`,
  `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, created_at)
     VALUES ('cl1', 'p1', 'grant', 3, 'referral', 'ra1', '${AT}'), ('cl4', 'p4', 'grant', 1, 'ops', 'rm4', '${AT}')`,
  `INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, created_at)
     VALUES ('wl1', '110001', 'p2', '${AT}', '${AT}')`,
  `INSERT INTO grievances (id, person_id, text, state, created_at)
     VALUES ('g1', 'p1', 'The technician came late.', 'open', '${AT}')`,
  `INSERT INTO technician_devices (id, technician_id, device_id, session_id, created_at, last_seen_at)
     VALUES ('d1', 't1', 'phone-1', 's1', '${AT}', '${AT}')`,
  `INSERT INTO checkins (id, appointment_id, technician_id, address_id, at, radius_m, passed, created_at)
     VALUES ('ci1', 'ap1', 't1', 'a1', '${AT}', 150, 1, '${AT}')`,
  `INSERT INTO no_show_cases (id, checkin_id, appointment_id, wait_started_at, wait_ends_at, created_at)
     VALUES ('ns1', 'ci1', 'ap1', '${AT}', '${AT}', '${AT}')`,
  `INSERT INTO no_show_disputes (id, case_id, person_id, reason, created_at) VALUES ('nd1', 'ns1', 'p1', 'I was home.', '${AT}')`,
  `INSERT INTO no_show_refunds (id, appointment_id, why, amount, created_at) VALUES ('nr1', 'ap1', 'waived', 200000, '${AT}')`,
  `INSERT INTO job_events (id, appointment_id, event_id, technician_id, device_id, kind, body, occurred_at, received_at,
     updated_at)
     VALUES ('je1', 'ap1', 'e1', 't1', 'd1', 'outcome', '{"outcome":"partial"}', '${AT}', '${AT}', '${AT}')`,
  `INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at)
     VALUES ('strip', 'Bond strip', 'strip', 4000, '${AT}', '${AT}')`,
  `INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at)
     VALUES ('hs1', 'Essential 8x10 1B, 0% grey, 100%', 'piece', 1200000, '${AT}', '${AT}')`,
  `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
     VALUES ('sup1', 'Lumina Hair Co', 'CN', 'USD', 30, 90, '${AT}', '${AT}')`,
  `INSERT INTO supplier_items (supplier_id, consumable_code, unit_price, pack_size, minimum_order, lead_time_days,
     updated_at) VALUES ('sup1', 'strip', 125, 10, 10, 21, '${AT}')`,
  `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, drafted_by, drafted_at, updated_at)
     VALUES ('po1', 1, 'sup1', 'USD', 'drafted', 'ops@example.com', '${AT}', '${AT}')`,
  `INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price) VALUES ('pl1', 'po1', 'strip', 20, 125)`,
  `INSERT INTO receipts (id, po_id, received_by, received_at, rupee_rate, rate_micro, freight_paise, duty_paise, clearing_paise)
     VALUES ('rc1', 'po1', 'ops@example.com', '${AT}', 8325, 83250000, 0, 0, 0)`,
  `INSERT INTO receipt_lines (id, receipt_id, po_line_id, received, damaged, qc_failed, landed_unit_paise)
     VALUES ('rl1', 'rc1', 'pl1', 0, 1, 0, 10406)`,
  `INSERT INTO supplier_claims (id, number, supplier_id, consumable_code, quantity, reason, receipt_line_id, unit_price,
     currency, state, drafted_by, drafted_at)
     VALUES ('cl1', 1, 'sup1', 'strip', 1, 'damaged', 'rl1', 125, 'USD', 'drafted', 'ops@example.com', '${AT}')`,
  `INSERT INTO custom_orders (id, number, person_id, product, base_width_in, base_length_in, colour, grey_percent,
     density_percent, supplier_id, supplier_price, amount, state, raised_by, raised_at, updated_at)
     SELECT 'co1', 1, id, 'standard', 8, 10, '1B', 0, 100, 'sup1', 15000, 4500000, 'awaiting_payment', 'ops@example.com',
       '${AT}', '${AT}' FROM people LIMIT 1`,
  `INSERT INTO hair_systems (code, product, base_width_in, base_length_in, colour, grey_percent, density_percent)
     VALUES ('hs1', 'standard', 8, 10, '1B', 0, 100)`,
  `INSERT INTO targets (month, city, measure, target, set_by, set_at)
     VALUES ('2026-10', 'Gurgaon', 'new_clients', 40, 'admin@maneman.in', '${AT}')`,
  `INSERT INTO standard_costs (item, tier, cost, valid_from, set_by, set_at)
     VALUES ('first_fit', 'standard', 600000, '2026-09-01', 'finance@maneman.in', '${AT}')`,
  `INSERT INTO consumable_shortfalls (appointment_id, technician_id, reason, short, recorded_at)
     VALUES ('ap1', 't1', 'ran_out', '[]', '${AT}')`,
  `INSERT INTO consumables_used (id, appointment_id, job_event_id, name, quantity, created_at, consumable_code)
     VALUES ('cu1', 'ap1', 'je1', 'Bond strip', 2, '${AT}', 'strip')`,
  `INSERT INTO consumable_usage (visit_type, consumable_code, quantity, set_by, set_at)
     VALUES ('first_fit', 'strip', 2, 'ops@example.com', '${AT}')`,
  // A delivery to the central store: stock_balances follows it.
  `INSERT INTO stock_movements (id, consumable_code, location, quantity, reason, actor_kind, actor, created_at)
     VALUES ('sm1', 'strip', 'central', 100, 'received', 'staff', 'ops@example.com', '${AT}')`,
  // Its lot: stock_lot_balances follows it.
  `INSERT INTO stock_lots (id, consumable_code, lot_code, expires_on, received_at)
     VALUES ('lot1', 'strip', 'BS-1', '2027-03-31', '${AT}')`,
  `INSERT INTO stock_lot_moves (movement_id, lot_id, place, quantity) VALUES ('sm1', 'lot1', 'central', 100)`,
  // A kit template, and what it filled for a technician (docs/decisions/0378-tools-and-kits.md).
  `INSERT INTO kit_templates (id, name, created_at, updated_at) VALUES ('kt1', 'Standard', '${AT}', '${AT}')`,
  `INSERT INTO kit_template_lines (template_id, consumable_code, quantity) VALUES ('kt1', 'strip', 10)`,
  // One deleted since, and another made under its name in other capitals.
  `INSERT INTO kit_templates (id, name, created_at, updated_at) VALUES ('kt2', 'Starter kit', '${AT}', '${AT}')`,
  `INSERT INTO kit_deliveries (id, technician_id, kind, template_id, template_name, from_place, sent_by, sent_at, token)
     VALUES ('kd1', 't1', 'kit', 'kt1', 'Standard', 'central', 'ops@example.com', '${AT}', 'token-1')`,
  `INSERT INTO stock_transfers
     (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at, delivery_id)
     VALUES ('tr1', 'strip', 10, 'central', 'central', 'in_transit', 'ops@example.com', '${AT}', 'kd1')`,
  `INSERT INTO stock_units (id, code, serial, consumable_code, lot_id, state, place, labelled_at, moved_at)
     VALUES ('su1', 'MM-STR-0000001-B', 1, 'strip', 'lot1', 'held', 'central', '${AT}', '${AT}')`,
  `INSERT INTO piece_returns (id, piece_code, appointment_id, technician_id, reason, returned_at)
     VALUES ('pr1', 'MM-STR-0000001-B', 'ap2', 't1', 'Base lifting', '${AT}')`,
  `INSERT INTO stock_unit_events (unit_id, at, state, place, movement_id, actor)
     VALUES ('su1', '${AT}', 'held', 'central', 'sm1', 'ops@example.com')`,
  `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, reason, actor, created_at, updated_at)
     VALUES ('dm1', 'ap2', 't1', 't1', 'client_asked', 'ops@example.com', '${AT}', '${AT}')`,
  `INSERT INTO move_proposals (id, appointment_id, technician_id, date, window_label, reason, proposed_by, expected_start,
       created_at, expires_at)
     VALUES ('mp1', 'ap2', 't1', '2026-09-24', 'morning', 'zone_rebalance', 'ops@example.com', '${AT}', '${AT}', '${AT}')`,
  `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, appointment_id, synced_at)
     VALUES ('pc1', 'pc1', 'p1', 'MM-STD-4417-B', '2026-09-22', '2026-11-20', 'ap1', '${AT}')`,
  `INSERT INTO consultation_requests (id, person_id, pincode, requested_date, requested_window, created_at)
     VALUES ('cr1', 'p2', '122002', '2026-10-05', 'morning', '${AT}')`,
  `INSERT INTO first_fit_requests (id, person_id, preferred_window, created_at) VALUES ('ff1', 'p2', 'morning', '${AT}')`,
  `INSERT INTO visit_outcomes (id, appointment_id, outcome, partial_reason, updated_at)
     VALUES ('v1', 'ap1', 'partial', 'client_left', '${AT}')`,
  `INSERT INTO visit_positions (appointment_id, technician_id, lat, lng, accuracy_m, at, received_at)
     VALUES ('ap1', 't1', 28.4, 77.07, 12, '${AT}', '${AT}')`,
  `INSERT INTO sos_alerts (id, technician_id, appointment_id, lat, lng, accuracy_m, position_at, sent_at)
     VALUES ('so1', 't1', 'ap1', 28.4, 77.07, 12, '${AT}', '${AT}')`,
  `INSERT INTO fit_sign_offs (appointment_id, state, checks, asked_at, asks, signed_at, technician_id, updated_at)
     VALUES ('ap1', 'signed', '{"hairline":true,"blend":true,"secure":true}', '${AT}', 1, '${AT}', 't1', '${AT}')`,
  `INSERT INTO fit_approvals (appointment_id, tier, state, asks, asked_at, paid_at, razorpay_payment_id, updated_at)
     VALUES ('ap1', 'standard', 'paid', 1, '${AT}', '${AT}', 'pay_fa1', '${AT}')`,
  `INSERT INTO current_patches (id, person_id, kind, fitted_month, ends_month, appointment_id, recorded_at)
     VALUES ('patch1', 'p1', 'silk', '2026-08', '2027-02', 'ap1', '${AT}')`,
  `INSERT INTO own_patch_acceptances (person_id, terms_version, accepted_at, asked_at, asks, asked_for, ask_event_id)
     VALUES ('p1', '2026-12-14', '${AT}', '${AT}', 1, 'ap1', 'event-ask-1')`,
  `INSERT INTO changed_demos (appointment_id, changed_at, minutes, amount, amount_ex_gst, gst_percent, agreed_at)
     VALUES ('ap1', '${AT}', 60, 120000, 114286, 5, '${AT}')`,
  `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
       gst_percent, agreed_at)
     VALUES ('ap1', 'dye', '${AT}', 'booking', 30, 80000, 76190, 5, '${AT}')`,
  `INSERT INTO add_on_minutes (add_on, kind, tier, minutes, updated_by, updated_at)
     VALUES ('dye', 'first_fit', 'standard', 40, 'ops@example.com', '${AT}')`,
  `INSERT INTO visit_ratings (appointment_id, person_id, technician_id, stars, low, created_at)
     VALUES ('ap1', 'p1', 't1', 2, 1, '${AT}')`,
  `INSERT INTO made_to_order_asks (id, person_id, kind, tier, requested_at)
     VALUES ('mto1', 'p1', 'replacement', 'standard', '${AT}')`,
  `INSERT INTO kit_requests (id, technician_id, items, requested_at)
     VALUES ('kr1', 't1', '[{"code":"strip","quantity":2}]', '${AT}')`,
  `INSERT INTO reschedule_requests (id, appointment_id, technician_id, reason, requested_at)
     VALUES ('rr1', 'ap2', 't1', 'client_asked', '${AT}')`,
  `INSERT INTO tech_alerts (id, technician_id, kind, appointment_id, date, starts_at, once_key, sent_at)
     VALUES ('al1', 't1', 'time_to_leave', 'ap1', '2026-09-22', '${AT}', 'time_to_leave:ap1', '${AT}')`,
  `INSERT INTO tech_alert_kinds_off (technician_id, kind, set_at) VALUES ('t1', 'day_ahead', '${AT}')`,
  `INSERT INTO push_subscriptions (device_id, endpoint, subscribed_at)
     VALUES ('d1', 'https://fcm.googleapis.com/fcm/send/phone-1', '${AT}')`,
  `INSERT INTO client_reports (id, number, person_id, category, text, conversation_id, created_at)
     VALUES ('cr1', 1, 'p1', 'edges_lifting', 'The front lifts.', 'cv1', '${AT}')`,
  `INSERT INTO client_report_photos (report_id, n, object_key, bytes, created_at)
     VALUES ('cr1', 1, 'reports/p1/cr1/1.jpg', 1024, '${AT}')`,
  `INSERT INTO client_push_subscriptions (session_id, endpoint, subscribed_at)
     VALUES ('s2', 'https://fcm.googleapis.com/fcm/send/client-1', '${AT}')`,
  `INSERT INTO step_send_backs (id, appointment_id, kind, reason, sent_by, sent_at)
     VALUES ('sb1', 'ap1', 'checklist', 'Tick the scalp check.', 'ops@example.com', '${AT}')`,
  // A setting changed in the console: ops_settings_snapshot follows it.
  `INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('grace_minutes', '15', 'ops@example.com', '${AT}')`,
  `INSERT INTO po_letterhead (id, legal_name, gstin, deliver_to, set_by, set_at)
   VALUES (1, 'Mane Man Private Limited', NULL, 'Sector 37', 'ops@example.com', '${AT}')`,
  `INSERT INTO technician_leave (id, technician_id, from_date, to_date, actor, created_at)
     VALUES ('tl1', 't1', '2026-10-10', '2026-10-11', 'ops@example.com', '${AT}')`,
  `INSERT INTO leave_requests (id, technician_id, from_date, to_date, requested_at, decision, decided_by, decided_at, leave_id)
     VALUES ('lr1', 't1', '2026-10-10', '2026-10-11', '${AT}', 'approved', 'ops@example.com', '${AT}', 'tl1')`,
  // The leave as it is in Frappe HR, and how far the hourly pass has read (docs/decisions/0339-frappe-hr-sync.md).
  `INSERT INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at)
     VALUES ('HR-LAP-2026-00001', 'technician', 'tl1', 'typed', 0, '${AT}')`,
  `INSERT INTO hr_sync_marks (kind, seen_until) VALUES ('leave', '2026-10-10 12:00:00.000000')`,
  // A month's visit and holiday pay sent to Frappe HR's payroll (src/domain/hr/payroll-inputs.ts).
  `INSERT INTO hr_payroll_sends (month, sent_at, sent_by, lines_sent, without_rate, not_in_frappe, refused)
     VALUES ('2026-09', '${AT}', 'cron', 1, '[]', '[]', 0)`,
  `INSERT INTO hr_reimbursements (report_id, report_number, employee_id, month, amount_paise, sent_at)
     VALUES ('16367000000081005', 'ER-00001', 'HR-EMP-00002', '2026-09', 120050, '${AT}')`,
  `INSERT INTO hr_payroll_postings (payroll_entry, month, journal_id, posted_at)
     VALUES ('HR-PRUN-2026-00009', '2026-09', '4242595000001800001', '${AT}')`,
  `INSERT INTO hr_claims (claim, held_until) VALUES ('send:2026-09', '${AT}')`,
  `INSERT INTO technician_hours (technician_id, weekday, starts, ends, set_by, set_at)
     VALUES ('t1', 1, '09:00', '18:00', 'ops@example.com', '${AT}')`,
  `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at)
     VALUES ('al1', 'books_refund_refused:rf1', 'Books refused the refund.', 1, '${AT}', '${AT}')`,
  `INSERT INTO cron_jobs (job, failed_runs) VALUES ('sweeper', 1)`,
  `INSERT INTO cron_runs (id, started_at, completed_at, failed_jobs) VALUES (1, '${AT}', '${AT}', 0)`,
  `INSERT INTO credit_expiry_cursor (id, open_from_at, updated_at) VALUES (1, '${AT}', '${AT}')`,
  `INSERT INTO checklist_items (visit_type, code, label, client_label, position, set_by, set_at)
     VALUES ('first_fit', 'shave', 'Shave the area', 'Area shaved', 1, 'ops@example.com', '${AT}')`,
  `INSERT INTO partial_reasons (code, label, position, set_by, set_at)
     VALUES ('client_left', 'The client had to leave', 1, 'ops@example.com', '${AT}')`,
  `INSERT INTO lost_reasons (code, label, position, set_by, set_at)
     VALUES ('moving_abroad', 'Moving abroad', 1, 'ops@example.com', '${AT}')`,
  `INSERT INTO not_fitted_reasons (code, label, position, set_by, set_at)
     VALUES ('piece_torn', 'Piece torn', 1, 'ops@example.com', '${AT}')`,
  `INSERT INTO failure_reasons (code, label, position, set_by, set_at)
     VALUES ('knots_slipping', 'Knots slipping', 1, 'ops@example.com', '${AT}')`,
  `INSERT INTO stored_objects (key, bytes) VALUES ('visits/ap1/after-front.jpg', 1000)`,
  `UPDATE storage_meter SET bytes = 1000 WHERE id = 1`,
  `INSERT INTO task_owners (task_group, subject_id, episode, owner, assigned_by, assigned_at)
     VALUES ('at_risk', 'p1', '', 'ops@example.com', 'ops@example.com', '${AT}')`,
  `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
     VALUES ('tc1', 'first_fit_to_book', 'p2', 'Not ready yet', 'ops@example.com', '${AT}')`,
  `INSERT INTO task_spans (id, task_group, subject_id, episode, city, opened_at)
     VALUES ('ts1', 'first_fit_to_book', 'p2', '', 'Gurgaon', '${AT}')`,
  `INSERT INTO task_exits (id, task_group, subject_id, episode, person_id, subject, city, opened_at, how, reason,
       closed_by, closed_at)
     VALUES ('te1', 'first_fit_to_book', 'p2', '', 'p2', 'Rohit Malhotra', 'Gurgaon', '${AT}', 'closed', 'Not ready yet',
       'ops@example.com', '${AT}')`,
  `INSERT INTO payment_links (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, created_at, updated_at)
     VALUES ('pl1', 'ap2', 'standard', 2500000, 2118644, 18, '${AT}', '${AT}')`,
  `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
     once_per_client, created_by, created_at)
     VALUES ('dc1', 'WELCOME10', 'percent', 10, 1, 0, 0, 1, 'ops@example.com', '${AT}')`,
  `INSERT INTO discount_code_uses (id, code_id, person_id, hold_id, given_by, given_by_id, created_at)
     VALUES ('du1', 'dc1', 'p1', 'h1', 'client', 'p1', '${AT}')`,
  `INSERT INTO hair_profiles (id, person_id, appointment_id, technician_id, created_at, norwood_stage,
     head_circumference_in, head_circumference_cm, colour, skin_and_allergies)
     VALUES ('hp1', 'p1', 'ap1', 't1', '${AT}', '4', 22.6, 57.4, 'black', 'None known')`,
  `INSERT INTO slot_times (id, applies_from, unit_starts, day_end, set_by, set_at)
     VALUES ('st1', '2026-10-01', '["09:00","10:00","11:00","12:00","14:00","15:00","16:00","17:00"]', '19:00',
             'ops@example.com', '${AT}')`,
  `INSERT INTO staff (email, active, added_by, added_at) VALUES ('ops@example.com', 1, 'owner@example.com', '${AT}')`,
  `INSERT INTO staff_service_tokens (client_id, label, added_by, added_at)
     VALUES ('ci.access', 'CI', 'owner@example.com', '${AT}')`,
  `INSERT INTO roles (id, name, created_by, created_at) VALUES ('rl1', 'Night desk', 'owner@example.com', '${AT}')`,
  `INSERT INTO role_levels (role_id, area, level) VALUES ('rl1', 'dispatch', 'act')`,
  `INSERT INTO staff_roles (id, email, role, geography, place, given_by, given_at)
     VALUES (1, 'ops@example.com', 'rl1', 'city', 'Gurgaon', 'owner@example.com', '${AT}')`,
  `INSERT INTO staff_push_subscriptions (endpoint, email, subscribed_at)
     VALUES ('https://fcm.googleapis.com/fcm/send/ops-laptop', 'ops@example.com', '${AT}')`,
  `INSERT INTO lead_alert_pushes (lead, pushed_at) VALUES ('cv1:${AT}', '${AT}')`,
  `INSERT INTO stock_risks (appointment_id, consumable_code, city, found_at) VALUES ('ap1', 'hs1', 'Gurgaon', '${AT}')`,
  `INSERT INTO forecast_runs (id, run_on, period_days, horizon_periods, due_rate, fit_rate, ran_at)
     VALUES ('fr1', '2026-09-21', 7, 12, 0.8, 0.5, '${AT}')`,
  `INSERT INTO forecast_lines (run_id, consumable_code, city, period, booked, due, pipeline, baseline, expected, high)
     VALUES ('fr1', 'hs1', 'Gurgaon', 0, 1, 0, 0, 0, 1, 2.7)`,
  `INSERT INTO drive_factors (city, day_kind, hour, factor_pct, drives, learned_at)
     VALUES ('Gurgaon', 'weekday', 10, 140, 24, '${AT}')`,
  `INSERT INTO demand_events (id, name, city, starts_on, ends_on, uplift_percent, created_by, created_at)
     VALUES ('de1', 'Wedding season', 'Gurgaon', '2026-11-01', '2026-11-30', 20, 'ops@example.com', '${AT}')`,
  `INSERT INTO plan_lines (id, run_id, kind, consumable_code, city, supplier_id, proposed, usable, need, safety, state,
       drafted_at)
     VALUES ('pln1', 'fr1', 'order', 'strip', NULL, 'sup1', 20, 0, 10, 4, 'proposed', '${AT}')`,
  `INSERT INTO forecast_accuracy (run_id, consumable_code, city, period_start, period_days, expected, high, actual,
       measured_at)
     VALUES ('fr1', 'hs1', 'Gurgaon', '2026-09-21', 7, 1, 2.7, 1, '${AT}')`,
  `INSERT INTO count_tasks (id, place_id, count_class, due_on, state, raised_at, counted_by, counted_at)
     VALUES ('ct1', 'central', 'quarterly', '2026-09-21', 'recount', '${AT}', 'ops@example.com', '${AT}')`,
  `INSERT INTO count_lines (task_id, consumable_code, held, counted, state) VALUES ('ct1', 'strip', 20, 15, 'recount')`,
  `INSERT INTO stock_lots (id, consumable_code, lot_code, expires_on, received_at) VALUES ('lot-recalled', 'hs1', 'BAD-1', NULL, '${AT}')`,
  `INSERT INTO recalls (id, number, lot_id, reason, raised_by, raised_at) VALUES ('rcl1', 1, 'lot-recalled', 'Shedding', 'ops@example.com', '${AT}')`,
  `INSERT INTO recall_pieces (recall_id, piece_id, due_before) VALUES ('rcl1', 'piece-gone', '2027-03-01')`,
  ...EVERY_VISIT_UPKEEP,
  // A library file and the item that uses its text.
  `INSERT INTO library_files (id, name, kind, bytes, uploaded_by, uploaded_at, taken_at)
     VALUES ('lf1', 'care.txt', 'text', 40, 'care@example.com', '${AT}', '${AT}')`,
  `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_by, checked_at)
     VALUES ('li1', 'Care', 'care', 'knowledge', 'lr1', 'care@example.com', '${AT}', 'care@example.com', '${AT}')`,
  `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, live_hash, kind_version)
   VALUES ('demo_booking', 'sparrow', 'agent-1', 'version-1', 'made-up', 1)`,
  `INSERT INTO call_agent_edits (id, kind_id, provider, edits, parts, found_at)
   VALUES ('cae1', 'demo_booking', 'sparrow', '[]', '[]', '2026-10-01T00:00:00.000Z')`,
  `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, file_id, set_by, set_at)
     VALUES ('lv1', 'li1', 1, 'knowledge', 'Wash it with cool water.', 'lh1', 'lf1', 'care@example.com', '${AT}')`,
];

/** Two records that both stood at <T>, for a real merge since: the kept one takes what the other gives up. */
export const MERGED_SINCE_T = { kept: "p6", merged: "p7", now: new Date(SINCE) };

/** What was written between <T> and the export: rows added, changed and deleted, in tables of every kind. */
export const WRITTEN_SINCE_T: readonly string[] = [
  // Two second numbers taken off a client: someone new writes from one, and their friend signs in with the other.
  `DELETE FROM second_numbers WHERE person_id = 'p1'`,
  `UPDATE people SET mobile_e164 = '+919810000022' WHERE id = 'p2'`,
  // Another of the friend's looks kept in the app, in place of the one that was.
  `UPDATE tryon_jobs SET kept_at = NULL WHERE id = 'j2'`,
  `UPDATE tryon_jobs SET kept_at = '${SINCE}' WHERE id = 'j1'`,
  // A new client, and what they agreed to, wrote and asked for.
  `INSERT INTO people (id, created_at, mobile_e164, name)
     VALUES ('p3', '${SINCE}', '+919810000003', 'Meera O''Brien'), ('p5', '${SINCE}', '+919810000021', 'Kabir Anand')`,
  `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at)
     VALUES ('c2', 'p3', 'contact', 'contact-v1', 1, '${SINCE}')`,
  `INSERT INTO grievances (id, person_id, text, state, created_at)
     VALUES ('g2', 'p3', 'The first line.' || char(10) || 'The second line.', 'open', '${SINCE}')`,
  `INSERT INTO first_fit_requests (id, person_id, preferred_window, created_at) VALUES ('ff2', 'p3', 'afternoon', '${SINCE}')`,
  `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, technician_id, status, synced_at)
     VALUES ('ap4', 'ap4', 'p3', 'consultation', '2026-10-09T03:30:00.000Z', '2026-10-09T04:30:00.000Z', 't1',
             'scheduled', '${SINCE}')`,
  `INSERT INTO payments (id, person_id, appointment_id, razorpay_payment_id, amount, currency, status, captured_at,
     created_at, updated_at)
     VALUES ('pay2', 'p3', 'ap4', 'pay_2', 50000, 'INR', 'captured', '${SINCE}', '${SINCE}', '${SINCE}')`,
  `INSERT INTO hair_profiles (id, person_id, staff, created_at, norwood_stage) VALUES ('hp2', 'p3', 'ops@example.com', '${SINCE}', '3')`,
  `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
     VALUES ('du2', 'dc1', 'p3', 'ap4', 'ops', 'ops@example.com', '${SINCE}')`,
  // WhatsApp refused the new words in one language; ops let them go, and wrote the next.
  `UPDATE message_wordings SET let_go_at = '${SINCE}' WHERE id = 'mw1'`,
  `UPDATE message_wording_texts SET status = 'refused', reason = 'SCAM', read_at = '${SINCE}' WHERE language = 'en'`,
  `INSERT INTO message_wordings (id, message, version, category, image_header, revision, created_at)
     VALUES ('mw2', 'fit_nudge_v1', 2, 'marketing', 0, 'r2', '${SINCE}')`,
  `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, set_by, set_at, status)
     VALUES ('mw2', 'en', 'Hello {{1}}.', '[1]', '[]', 'ops@example.com', '${SINCE}', 'draft')`,
  // Their other record merged into this one, and the fitted client's name corrected.
  `UPDATE people SET merged_into = 'p3' WHERE id = 'p4'`,
  ...["consents", "terms_acceptances", "usage_choices", "credit_ledger"].map(
    (table) => `UPDATE ${table} SET person_id = 'p3' WHERE person_id = 'p4'`,
  ),
  `INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES ('+919810000004', 'p3', '${SINCE}')`,
  `UPDATE people SET name = '', mobile_e164 = 'merged:p4', erased_at = '${SINCE}' WHERE id = 'p4'`,
  `UPDATE people SET name = 'Arjun D''Souza Rao' WHERE id = 'p1'`,
  // The friend's consultation done, with its outcome: last_visits follows.
  `UPDATE appointments SET status = 'completed' WHERE id = 'ap2'`,
  `INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) VALUES ('v2', 'ap2', 'done', '${SINCE}')`,
  // Their erasure's blanking of their hair profile, and their discount priced and then taken off.
  `UPDATE hair_profiles SET norwood_stage = NULL, head_circumference_in = NULL, head_circumference_cm = NULL,
     colour = NULL, skin_and_allergies = NULL WHERE id = 'hp1'`,
  `UPDATE discount_code_uses SET amount_off = 211864, removed_at = '${SINCE}', removed_by = 'ops',
     removed_by_id = 'ops@example.com' WHERE id = 'du1'`,
  `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
     VALUES ('cl2', 'p1', 'redeem', -1, 'cl1', 'appointment', 'ap3', '${SINCE}')`,
  `INSERT INTO audit_log (id, at, surface, actor_kind, actor, action, subject_kind, subject_id)
     VALUES (2, '${SINCE}', 'ops', 'staff', 'ops@example.com', 'ops.erase', 'person', 'p1')`,
  `INSERT INTO slot_times (id, applies_from, unit_starts, day_end, set_by, set_at)
     VALUES ('st2', '2026-10-15', '["08:30","09:30","10:30","11:30","13:30","14:30","15:30","16:30"]', '18:30',
             'ops@example.com', '${SINCE}')`,
  // Stock in, and a kit counted: stock_balances follows both.
  `INSERT INTO stock_movements (id, consumable_code, location, quantity, reason, actor_kind, actor, created_at)
     VALUES ('sm2', 'strip', 'central', 50, 'received', 'staff', 'ops@example.com', '${SINCE}')`,
  `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, actor_kind, actor, created_at)
     VALUES ('sm3', 'strip', 'kit', 't1', 0, 'counted', 'technician', 't1', '${SINCE}')`,
  // Settings changed and added: ops_settings_snapshot follows.
  `UPDATE ops_settings SET value = '20', set_at = '${SINCE}' WHERE name = 'grace_minutes'`,
  `INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('change_notice_hours', '24', 'ops@example.com', '${SINCE}')`,
  // A photograph added to their set.
  `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
     VALUES ('ph2', 'ps1', 'top', 'visits/ap1/after-top.jpg', 'image/jpeg', 2000, '${SINCE}', '${SINCE}')`,
  // Rows changed and deleted where that is allowed.
  `UPDATE addresses SET line2 = 'Tower B' WHERE id = 'a1'`,
  `UPDATE outbound_messages SET state = 'sent', sent_at = '${SINCE}' WHERE id = 'm1'`,
  `UPDATE cron_runs SET started_at = '${SINCE}', completed_at = '${SINCE}' WHERE id = 1`,
  // The sweeper lets a session's pushes go before it deletes the session.
  `DELETE FROM client_push_subscriptions WHERE session_id = 's2'`,
  `DELETE FROM sessions WHERE id = 's2'`,
  `DELETE FROM counters`,
  `INSERT INTO staff (email, active, added_by, added_at) VALUES ('care@example.com', 1, 'owner@example.com', '${SINCE}')`,
  `INSERT INTO staff_roles (id, email, role, geography, place, given_by, given_at)
     VALUES (2, 'care@example.com', 'care_agent', 'national', NULL, 'owner@example.com', '${SINCE}')`,
  // A library item's text replaced, and the one before used again.
  `UPDATE library_versions SET replaced_at = '${SINCE}' WHERE id = 'lv1'`,
  `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, file_id, set_by, set_at)
     VALUES ('lv2', 'li1', 2, 'knowledge', 'Wash it with cool water.', 'lh1', 'lf1', 'care@example.com', '${SINCE}')`,
  // Each in place of one gone: a role taken back and given again, a pay rate put right, a kit template made again.
  `DELETE FROM staff_roles WHERE id = 1`,
  `INSERT INTO staff_roles (id, email, role, geography, place, given_by, given_at)
     VALUES (3, 'ops@example.com', 'rl1', 'city', 'Gurgaon', 'owner@example.com', '${SINCE}')`,
  `DELETE FROM visit_pay_rates WHERE id = 'vr1'`,
  `INSERT INTO visit_pay_rates (id, grade_id, city, visit_kind, amount, effective_from, set_by, set_at)
     VALUES ('vr2', 'pg1', NULL, 'service', 32000, '2026-09-01', 'finance@maneman.in', '${SINCE}')`,
  `DELETE FROM kit_templates WHERE id = 'kt2'`,
  `INSERT INTO kit_templates (id, name, created_at, updated_at) VALUES ('kt3', 'starter kit', '${SINCE}', '${SINCE}')`,
  ...EVERY_VISIT_UPKEEP,
];
