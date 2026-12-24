// What the cron reads from D1. Each job runs as often as every five minutes in
// each environment, and past 5 million rows read a day D1 refuses every query
// until midnight UTC (ADR 0009). So a job must read about what it has to do, not
// the history its tables have gathered: every try-on job, visit, payment and
// person ever made stays in D1. This seeds a finished history, runs every job,
// doubles the history, and runs them again. Each minute's run is held to a
// number of statements, which is what its CPU time goes on. The console's Tasks
// board and Stock page, read all day, are held to the same below.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOARD_ROWS_READ_FIXED,
  BOARD_ROWS_READ_PER_VISIT,
  BOARD_VERSION_ROWS_READ,
  cronRowsReadPerQuietRun,
  CRON_STATEMENTS_PER_RUN,
} from "../../../scripts/lib/usage-budget.ts";
import type { StaticConfig } from "../../../src/guard.ts";
import { meterDatabase } from "../../../src/lib/d1-meter.ts";
import { createLogger } from "../../../src/log.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import { EVERY_MINUTE, jobsDue } from "../../../src/scheduled/schedule.ts";
import {
  LOCAL_CONFIG,
  NOW,
  appFor,
  captureLogs,
  countRowsRead,
  fakeDependencies,
  fakeQueue,
  markDatabase,
  request,
} from "../helpers.ts";
import { aFlowThatCalls, DAY_MS, AGO, IN_TWO_MONTHS, over, rowsReadBy } from "./cron-reads-fixtures.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";

const AGO_PLUS_HOUR = new Date(NOW.getTime() - 60 * DAY_MS + 60 * 60 * 1000).toISOString();
/** Within the inbox's week, which the deletion of old alerts, in the day ahead's hour, leaves. */
const HOURS_AGO = new Date(NOW.getTime() - 3 * 60 * 60 * 1000).toISOString();

/** NOW's day in India, as a counter's window names it. */
const TODAY = "2026-09-21";

/** 6:30 pm in India, when the evening's reminders go (DAY_BEFORE_REMINDER_HOUR, src/policy/job-visibility.ts). */
const EVENING = new Date(NOW.getTime() + 6.5 * 60 * 60 * 1000);

/** A visit 25 days ago, whose next service falls due within the reminder's week (ADR 0086), and an hour later. */
const DUE_SOON = new Date(NOW.getTime() - 25 * DAY_MS).toISOString();

const DUE_SOON_PLUS_HOUR = new Date(NOW.getTime() - 25 * DAY_MS + 60 * 60 * 1000).toISOString();

/** Every tenth person was erased, everywhere, long ago. */
const IF_ERASED = `CASE WHEN i % 10 = 0 THEN '${AGO}' END`;

/**
 * One row per person numbered i, all of it finished: leads in the CRM, messages
 * sent, try-ons expired with their photos deleted and kept for the client
 * (ADR 0084) with its look let go, visits done and photographed, invoiced and
 * reconciled, payments recorded and applied in Books, refunds recorded, credits
 * expired, and a referral granted from the person numbered before. Each visit
 * was booked in the app, but every tenth, which FSM refused five times running
 * and ops refunded (docs/decisions/0095-a-booking-fsm-refuses-is-held.md).
 * test/node/database/query-plans.test.ts fails while a growing table the cron's
 * statements name has no row here.
 */
const HISTORY = [
  // A year of lookups, which housekeeping keeps once a day and the Tasks board never reads.
  `INSERT INTO pincode_demand (pincode, day, checks)
   SELECT printf('%06d', 400000 + i), '${AGO.slice(0, 10)}', 1 FROM n`,
  // Launches gone live long ago, each of the one pincode, which the launches job must not read again.
  `INSERT OR IGNORE INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122002', 'DLF Phase 1', 'Gurgaon', 1)`,
  `INSERT INTO pincode_launches (id, city, go_live_on, state, created_by, created_at, live_at, alerted)
   SELECT 'pl-' || i, 'Gurgaon', '2026-01-01', 'live', 'ops@example.com', '${AGO}', '${AGO}', 0 FROM n`,
  `INSERT INTO pincode_launch_pincodes (launch_id, pincode) SELECT 'pl-' || i, '122002' FROM n`,
  `INSERT INTO people (id, created_at, mobile_e164, name, contactable, fsm_contact_id, erased_at, crm_erased_at,
     fsm_erased_at, files_erased_at)
   SELECT 'p-' || i, '${AGO}', '+9170' || printf('%08d', i), 'Client ' || i, 1, 'c-' || i, ${IF_ERASED},
     ${IF_ERASED}, ${IF_ERASED}, ${IF_ERASED} FROM n`,
  // A second number each, theirs since a merge long ago (docs/decisions/0397-merging-two-clients.md).
  `INSERT INTO second_numbers (mobile_e164, person_id, added_at)
   SELECT '+9180' || printf('%08d', i), 'p-' || i, '${AGO}' FROM n`,
  `INSERT INTO leads (id, person_id, created_at, source, city, loss_extent, sync_state, synced_at, request_id,
     fsm_request_id)
   SELECT 'l-' || i, 'p-' || i, '${AGO}', 'form', 'Gurgaon', 'crown', 'synced', '${AGO}', 'r', 'req-' || i FROM n`,
  // Owed updates each tried just before the runs measured, as a run finds them: none is due.
  `INSERT INTO crm_contact_updates (person_id, owed_at, changed_at, tried_at)
   SELECT 'p-' || i, '${AGO}', '${AGO}', '${new Date(NOW.getTime() + DAY_MS).toISOString()}' FROM n`,
  `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at, sent_at)
   SELECT 'm-' || i, '${AGO}', 'p-' || i, 'visit_reminder', 'appointment', 'a-' || i, 'sent', '${AGO}', '${AGO}'
   FROM n`,
  // A message ops wrote each, in no flow.
  `INSERT INTO flow_messages (id, name, kind, about_visit, revision, made_by, made_at)
   SELECT printf('own_%024x', i), 'Message ' || i, 'visit', 0, 'fm-' || i, 'ops@team.test', '${AGO}' FROM n`,
  // A flow gone through each, its one step done (docs/decisions/0439-the-flow-engine.md).
  `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
     started_at, ended_at, outcome)
   SELECT 'fr-' || i, 'day', 1, 'p-' || i, 'appointment', 'a-' || i, 'visit_booked', '${AGO}', '${AGO}', '${AGO}',
     '${AGO}', 'done' FROM n`,
  `INSERT INTO flow_steps_done (run_id, step, kind, state, result, at)
   SELECT 'fr-' || i, 'reminder', 'message', 'done', 'sent', '${AGO}' FROM n`,
  // A call each, long ended, and a STOP each (docs/decisions/0441-calls-in-the-flows.md).
  `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at,
     result, seconds, created_at, ended_at)
   SELECT 'ca-' || i, 'p-' || i, 'fr-' || i, 'day', 'call', 1, 'ended', 1, 1, '${AGO}', 'done', 48, '${AGO}', '${AGO}'
   FROM n`,
  `INSERT INTO call_stops (id, person_id, source, at) SELECT 'cs-' || i, 'p-' || i, 'whatsapp_stop', '${AGO}' FROM n`,
  // Whether to make each call, asked and answered long ago (docs/decisions/0447-who-may-be-called.md).
  `INSERT INTO call_asks (id, call_id, person_id, flow_id, flow_step, asked_at, outcome, ended_at, decided_by)
   SELECT 'ck-' || i, 'ca-' || i, 'p-' || i, 'day', 'call', '${AGO}', 'call', '${AGO}', 'growth@example.com' FROM n`,
  // A payment link each sent on WhatsApp, long closed (docs/decisions/0300-payment-links-on-whatsapp.md).
  `INSERT INTO pay_links (id, person_id, subject_kind, subject_id, url, amount, what, open_until, made_at)
   SELECT 'pl-' || i, 'p-' || i, 'hold', 'h-' || i, 'https://rzp.io/rzp/x' || i, 200000, 'service visit',
     '${AGO}', '${AGO}' FROM n`,
  // An advance each, its link long closed unpaid (docs/decisions/0432-an-advance-on-the-fit.md).
  `INSERT INTO advance_links (id, person_id, tier, price, share_percent, amount, amount_ex_gst, gst_percent, closes_at,
     sent_by, created_at, updated_at)
   SELECT 'al-' || i, 'p-' || i, 'natural', 3000000, 20, 600000, 508475, 18, '${AGO}', 'ops', '${AGO}', '${AGO}' FROM n`,
  // A task snoozed each, long woken (docs/decisions/0303-snoozing-a-task.md).
  `INSERT INTO task_snoozes (task_group, subject_id, episode, task_since, until, snoozed_by, snoozed_at)
   SELECT 'staff_task_operations', 'st-' || i, '', '${AGO}', '${AGO}', 'ops@maneman.in', '${AGO}' FROM n`,
  // A task written by hand each, long done, and given to someone (docs/decisions/0302-tasks-written-by-hand.md).
  `INSERT INTO task_owners (task_group, subject_id, episode, owner, assigned_by, assigned_at)
   SELECT 'staff_task_operations', 'st-' || i, '', 'ops@maneman.in', 'ops@maneman.in', '${AGO}' FROM n`,
  `INSERT INTO staff_tasks (id, department, what, person_id, city, due_at, created_by, created_at, done_at, done_by)
   SELECT 'st-' || i, 'operations', 'call back', 'p-' || i, NULL, '${AGO}', 'ops@maneman.in', '${AGO}', '${AGO}',
     'ops@maneman.in' FROM n`,
  `INSERT INTO tryon_jobs (id, created_at, upload_key, uploaded_at, upload_deleted_at, state, expires_at, person_id,
     photo_consent_version, photo_consent_at, ip_hash, request_id, copy_key, kept_at)
   SELECT 'j-' || i, '${AGO}', 'uploads/j-' || i, '${AGO}', '${AGO}', 'expired', '${AGO}', 'p-' || i, 'photo-v2',
     '${AGO}', 'h', 'r', 'tryons/j-' || i || '/before.jpg', '${AGO}' FROM n`,
  `INSERT INTO appointments (id, fsm_id, fsm_work_order_id, person_id, type, window_start, window_end, status,
     fsm_status, fsm_modified_at, synced_at, reconciled_at, invoice_issued_at, books_invoice_id, asked_checked_at)
   SELECT 'a-' || i, 'fsm-' || i, 'wo-' || i, 'p-' || i, 'service', '${AGO}', '${AGO_PLUS_HOUR}', 'completed',
     'Completed', '${AGO}', '${AGO}', '${AGO}', '${AGO}', 'inv-' || i, '${AGO}' FROM n`,
  `INSERT INTO visit_outcomes (id, appointment_id, outcome, updated_at) SELECT 'v-' || i, 'a-' || i, 'done', '${AGO}' FROM n`,
  `INSERT INTO step_send_backs (id, appointment_id, kind, reason, sent_by, sent_at, cleared_at)
   SELECT 'sb-' || i, 'a-' || i, 'checklist', 'Tick the scalp again.', 'ops@maneman.in', '${AGO}', '${AGO}' FROM n`,
  // A position heard just now, as a visit under way keeps one, which the sweep leaves; and an SOS handled long ago.
  // Both are the history's technician's (history()).
  `INSERT INTO visit_positions (appointment_id, technician_id, lat, lng, accuracy_m, at, received_at)
   SELECT 'a-' || i, 't-history', 28.4, 77.07, 12, '${NOW.toISOString()}', '${NOW.toISOString()}' FROM n`,
  `INSERT INTO sos_alerts (id, technician_id, appointment_id, sent_at, safe_at, handled_at, handled_by)
   SELECT 'sos-' || i, 't-history', 'a-' || i, '${AGO}', '${AGO}', '${AGO}', 'ops@maneman.in' FROM n`,
  // A technician's asks of ops, each settled (docs/decisions/0208's kit and reschedule requests).
  `INSERT INTO kit_requests (id, technician_id, items, requested_at, settled_at)
   SELECT 'kr-' || i, 't-history', '[]', '${AGO}', '${AGO}' FROM n`,
  // Items sent to them, each received (docs/decisions/0378-tools-and-kits.md).
  `INSERT INTO kit_deliveries (id, technician_id, kind, from_place, sent_by, sent_at, token)
   SELECT 'kd-' || i, 't-history', 'items', 'central', 'ops@maneman.in', '${AGO}', '' FROM n`,
  `INSERT INTO reschedule_requests (id, appointment_id, technician_id, reason, requested_at, settled_at)
   SELECT 'rr-' || i, 'a-' || i, 't-history', 'client_asked', '${AGO}', '${AGO}' FROM n`,
  // Each client's last visit, as a visit's write keeps it (src/domain/visits/visit-upkeep.ts).
  `INSERT OR REPLACE INTO last_visits (person_id, visit_id, visit_start, consulted_start)
   SELECT 'p-' || i, 'a-' || i, '${AGO}', NULL FROM n`,
  `INSERT INTO photo_sets (id, appointment_id, phase, created_at) SELECT 'set-' || i, 'a-' || i, 'before', '${AGO}' FROM n`,
  `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
   SELECT 'ph-' || i, 'set-' || i, 'front', 'visits/a-' || i || '/before-front.jpg', 'image/jpeg', 250000, '${AGO}',
     '${AGO}' FROM n`,
  `INSERT INTO payments (id, person_id, appointment_id, razorpay_order_id, razorpay_payment_id, amount, currency,
     status, captured_at, created_at, updated_at, books_payment_id, books_applied_at)
   SELECT 'pay-' || i, 'p-' || i, 'a-' || i, 'order_' || i, 'pay_' || i, 200000, 'INR', 'captured', '${AGO}',
     '${AGO}', '${AGO}', 'bp-' || i, '${AGO}' FROM n`,
  `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, processed_at, updated_at,
     books_refund_id)
   SELECT 'ref-' || i, 'pay-' || i, 'rfnd_' || i, 1000, 'processed', '${AGO}', '${AGO}', '${AGO}', 'br-' || i FROM n`,
  `INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, ended_at, answer, nth)
   SELECT 'drawer-' || i, 'pay-' || i, 1000, 'pp-drawer-' || i, '${AGO}', '${AGO}', 'made', 1 FROM n`,
  `INSERT INTO refunds_owed (id, kind, payment_id, appointment_id, what, amount, created_at, settled_at)
   SELECT 'ao-' || i, 'add_on', 'pay-' || i, 'a-' || i, 'for dye at visit a-' || i, 1000, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO razorpay_settlements (id, amount, fees, tax, utr, settled_at, received_at, fee_read_at,
     books_transfer_id, books_fee_id)
   SELECT 'setl_' || i, 190000, 4720, 720, 'UTR' || i, '${AGO}', '${AGO}', '${AGO}', 'bt-' || i, 'be-' || i FROM n`,
  `INSERT INTO referral_codes (code, person_id, created_at, updated_at) SELECT 'CODE' || i, 'p-' || i, '${AGO}', '${AGO}'
   FROM n`,
  `INSERT INTO referral_attributions (id, code, referred_person_id, first_touch_at, via, first_fit_appointment_id,
     grant_state, created_at, updated_at)
   SELECT 'ra-' || i, 'CODE' || (i - 1), 'p-' || i, '${AGO}', 'consultation', 'a-' || i, 'granted', '${AGO}', '${AGO}'
   FROM n WHERE i > 1`,
  `INSERT INTO referral_channels (id, name, code, friend_visits, valid_days, commission, created_by, created_at)
   SELECT 'rc-' || i, 'Partner ' || i, 'PART' || i, 2, 365, 150000, 'growth@maneman.in', '${AGO}' FROM n WHERE i <= 20`,
  `INSERT INTO channel_attributions (id, channel_id, referred_person_id, first_touch_at, via, first_fit_appointment_id,
     grant_state, created_at, updated_at)
   SELECT 'ca-' || i, 'rc-' || (1 + i % 20), 'p-' || i, '${AGO}', 'consultation', 'a-' || i, 'granted', '${AGO}',
     '${AGO}' FROM n`,
  `INSERT INTO partner_payouts (id, channel_id, month, amount, paid_on, reference, recorded_by, recorded_at)
   SELECT 'pp-' || i, 'rc-' || (1 + i % 20), printf('%04d-%02d', 2000 + i / 240, 1 + (i / 20) % 12), 150000, date('${AGO}'), 'UTR' || i, 'finance@maneman.in',
     '${AGO}' FROM n`,
  `INSERT INTO spend_entries (id, month, city, channel, amount, entered_by, entered_at)
   SELECT 'se-' || i, '2026-08', 'Gurgaon', 'partner', 2500000, 'growth@maneman.in', '${AGO}' FROM n`,
  // Each ad's figures by the day, as the ad accounts gave them (docs/decisions/0400-ad-spend-from-the-ad-accounts.md).
  `INSERT INTO ads (channel, ad_id, account_campaign_id, name, read_at)
   SELECT 'meta_ads', 'ad-' || i, 'camp-' || (i % 20), 'Ad ' || i, '${AGO}' FROM n`,
  `INSERT INTO ad_days (channel, spent_date, ad_id, account_campaign_id, amount, impressions, clicks, read_at)
   SELECT 'meta_ads', date('${AGO}'), 'ad-' || i, 'camp-' || (i % 20), 5000, 100, 4, '${AGO}' FROM n`,
  `INSERT INTO ad_weeks (ad_id, last_date, frequency, read_at) SELECT 'ad-' || i, date('${AGO}'), 1.5, '${AGO}' FROM n`,
  `INSERT INTO ad_places (spent_date, ad_id, place, amount, impressions, clicks, read_at)
   SELECT date('${AGO}'), 'ad-' || i, 'feed', 5000, 100, 4, '${AGO}' FROM n`,
  `INSERT INTO search_share_days (spent_date, account_campaign_id, impressions, shown_share, read_at)
   SELECT date('${AGO}', '-' || i || ' days'), 'camp-1', 100, 0.5, '${AGO}' FROM n`,
  `INSERT INTO site_session_days (session_date, source, medium, campaign, sessions, engaged_sessions, read_at)
   SELECT date('${AGO}', '-' || i || ' days'), 'google', 'cpc', 'gurgaon-search', 40, 25, '${AGO}' FROM n`,
  // Each client's browser and the touch that brought them, their attribution, and a payment Google and Meta were told
  // of long ago (docs/decisions/0288-attribution-and-conversions.md); and a society's link.
  `INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign, city, pincode,
     held_date, created_by, created_at)
   SELECT 'cl-' || i, 'society', 'society-' || i, printf('SOC%04d', i), 'Society ' || i, 'society', 'offline',
     'society-' || i || '-20260801', 'Gurgaon', '122002', '2026-08-01', 'growth@maneman.in', '${AGO}' FROM n
   WHERE i <= 20`,
  `INSERT INTO visitors (id, ref, person_id, created_at, seen_at)
   SELECT 'vis-' || i, printf('R%04d', i), 'p-' || i, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO touches (id, at, via, visitor_id, person_id, utm_source, utm_medium, utm_campaign, gclid, channel,
     campaign_signal)
   SELECT 'tch-' || i, '${AGO}', 'site', 'vis-' || i, 'p-' || i, 'google', 'cpc', 'gurgaon-search', 'g' || i,
     'google_ads', 1 FROM n`,
  "UPDATE leads SET touch_id = 'tch-' || substr(id, 3)",
  `INSERT INTO person_attribution (person_id, first_touch_id, last_touch_id, attributed_channel, last_touch_channel,
     settled_at, updated_at)
   SELECT 'p-' || i, 'tch-' || i, 'tch-' || i, 'google_ads', 'google_ads', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO conversions (event_id, event, subject_id, person_id, occurred_at, value_paise, attributed_channel,
     last_touch_channel, meta_state, meta_tries, meta_sent_at, google_state, google_tries, google_sent_at, created_at)
   SELECT 'cv-' || i, 'service_paid', 'pay-' || i, 'p-' || i, '${AGO}', 169491, 'google_ads', 'google_ads', 'sent', 1,
     '${AGO}', 'sent', 1, '${AGO}', '${AGO}' FROM n`,
  // Each client's milestone PostHog heard of long ago, their key, and their choice to stop being measured, since taken
  // back (docs/posthog/DESIGN.md).
  `INSERT INTO usage_events (id, event, subject_id, person_id, occurred_at, by_link, state, tries, sent_at, created_at)
   SELECT 'ue-' || i, 'service_paid', 'pay-' || i, 'p-' || i, '${AGO}', 0, 'sent', 1, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO usage_choices (id, person_id, measured, source, created_at)
   SELECT 'uc-' || i, 'p-' || i, 1, 'app_profile', '${AGO}' FROM n`,
  `INSERT INTO usage_keys (person_id, usage_key, created_at) SELECT 'p-' || i, printf('%032x', i), '${AGO}' FROM n`,
  `INSERT OR IGNORE INTO usage_cohorts (posthog_id, name, posthog_count, synced_at)
   VALUES (1, 'Booked, never paid', 0, '${AGO}')`,
  `INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) SELECT 1, 'p-' || i, '${AGO}' FROM n`,
  // Each client's cohort message, sent long ago (docs/decisions/0367-messaging-a-cohort.md).
  `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at)
   SELECT 'cs-' || i, 1, 'p-' || i, 'cohort_app_v1', '${AGO}' FROM n`,
  `INSERT INTO retarget_signals (event_id, signal, subject_id, person_id, occurred_at, meta_state, meta_tries,
     meta_sent_at, ga4_state, ga4_tries, ga4_sent_at, created_at)
   SELECT 'tryon_look_shared.j-' || i, 'tryon_look_shared', 'j-' || i, 'p-' || i, '${AGO}', 'sent', 1, '${AGO}',
     'sent', 1, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO audience_members (person_id, platform, state, member_hash, added_at, created_at)
   SELECT 'p-' || i, 'meta', 'added', printf('%064d', i), '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, expires_at, created_at)
   SELECT 'g-' || i, 'p-' || i, 'grant', 3, 'referral', 'ra-' || i, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
   SELECT 'e-' || i, 'p-' || i, 'expire', -3, 'g-' || i, 'referral', 'ra-' || i, '${AGO}' FROM n`,
  `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
     closed_at, created_at, updated_at)
   SELECT 'cv-' || i, 'p-' || i, '+9170' || printf('%08d', i), 'closed', '${AGO}', '${AGO}', '${AGO}', '${AGO}',
     '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
   SELECT 'cm-' || i, 'cv-' || i, 'in', 'client', 'Hello', '${AGO}', '${AGO}' FROM n`,
  // Our Instagram account, linked and last read.
  `INSERT OR IGNORE INTO instagram_reads (account_id, linked_at, read_at)
   SELECT 'ours', '${AGO}', '${AGO}' FROM n LIMIT 1`,
  // A photograph kept with each (docs/decisions/0410-photos-in-the-chat.md).
  `INSERT INTO chat_photos (id, conversation_id, message_id, state, object_key, content_type, created_at)
   SELECT 'cph-' || i, 'cv-' || i, 'cm-' || i, 'kept', 'chats/cv-' || i || '/cph-' || i || '.jpg', 'image/jpeg',
     '${AGO}' FROM n`,
  // Care on shift with a phone that rings, so the minute's look at the chats waiting on us is measured too.
  `INSERT OR IGNORE INTO staff (email, active, added_by, added_at, on_shift_since)
   SELECT 'care-0@maneman.in', 1, 'history', '${AGO}', '${AGO}' FROM n LIMIT 1`,
  `INSERT OR IGNORE INTO staff_roles (email, role, geography, place, given_by, given_at)
   SELECT 'care-0@maneman.in', 'care_agent', 'national', NULL, 'history', '${AGO}' FROM n LIMIT 1`,
  `INSERT OR IGNORE INTO staff_push_subscriptions (endpoint, email, subscribed_at)
   SELECT 'https://fcm.googleapis.com/fcm/send/care-0', 'care-0@maneman.in', '${AGO}' FROM n LIMIT 1`,
  `INSERT INTO city_matters (id, person_id, conversation_id, city, note, raised_by, raised_at)
   SELECT 'cmt-' || i, 'p-' || i, 'cv-' || i, 'Gurgaon', 'Needs a re-fit.', 'care@maneman.in', '${AGO}' FROM n`,
  `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
   SELECT 'tu-' || i, 'a-' || i, 't-history', 'on_the_way', 20, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO remedies (id, person_id, visits, reason, note, given_by, given_at, state)
   SELECT 'rm-' || i, 'p-' || i, 1, 'fit_problem', 'Edge lifting.', 'care@maneman.in', '${AGO}', 'given' FROM n`,
  `INSERT INTO care_owners (person_id, email, since, assigned_by)
   SELECT 'p-' || i, 'care-' || (i % 5) || '@maneman.in', '${AGO}', 'system' FROM n`,
  // Every lead's owner, contacts and follow-up, which the jobs each minute must not read through.
  `INSERT INTO lead_owners (person_id, email, since, assigned_by)
   SELECT 'p-' || i, 'growth-' || (i % 3) || '@maneman.in', '${AGO}', 'system' FROM n WHERE TRUE
   ON CONFLICT (person_id) DO UPDATE SET email = excluded.email`,
  `INSERT INTO lead_contacts (id, person_id, way, outcome, note, logged_by, at)
   SELECT 'lc-' || i, 'p-' || i, 'call', 'spoke', 'Asked the price.', 'growth@maneman.in', '${AGO}' FROM n`,
  `INSERT INTO lead_follow_ups (person_id, at, why, set_by, set_at)
   SELECT 'p-' || i, '${IN_TWO_MONTHS}', 'contact', 'growth@maneman.in', '${AGO}' FROM n`,
  `INSERT INTO staff_notes (id, person_id, body, written_by, written_at)
   SELECT 'sn-' || i, 'p-' || i, 'Prefers mornings.', 'ops@maneman.in', '${AGO}' FROM n`,
  `INSERT INTO client_alerts (id, person_id, body, staff, written_at)
   SELECT 'ca-' || i, 'p-' || i, 'Allergic to latex.', 'ops@maneman.in', '${AGO}' FROM n`,
  `INSERT INTO razorpay_events (event_id, event, received_at) SELECT 'evt-' || i, 'payment.captured', '${AGO}' FROM n`,
  `INSERT INTO sessions (id, subject_kind, subject_id, created_at, last_seen_at, expires_at)
   SELECT 's-' || i, 'client', 'p-' || i, '${AGO}', '${AGO}', '${IN_TWO_MONTHS}' FROM n`,
  // An issue each client reported from the app (docs/decisions/0259-the-issue-log.md).
  `INSERT INTO client_reports (id, number, person_id, category, text, created_at)
   SELECT 'cr-' || i, i, 'p-' || i, 'other', 'Something is wrong.', '${AGO}' FROM n`,
  `INSERT INTO client_report_photos (report_id, n, object_key, bytes, created_at)
   SELECT 'cr-' || i, 1, 'reports/p-' || i || '/cr-' || i || '/1.jpg', 250000, '${AGO}' FROM n`,
  // Each client's ask for a hair system made to order, closed by ops long ago (docs/decisions/0253-replacement-when-due-and-change-of-hair-system.md).
  `INSERT INTO made_to_order_asks (id, person_id, kind, tier, requested_at, settled_at)
   SELECT 'mto-' || i, 'p-' || i, 'replacement', 'essential', '${AGO}', '${AGO}' FROM n`,
  // Each client's alerts in their app, pushed and read; and a browser of theirs that takes the pushes.
  `INSERT INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at, pushed_at, read_at)
   SELECT 'cal-' || i, 'p-' || i, 'visit_reminder', 'appointment', 'a-' || i, 'message:history-' || i, '${HOURS_AGO}',
     '${HOURS_AGO}', '${HOURS_AGO}' FROM n`,
  `INSERT INTO client_push_subscriptions (session_id, endpoint, subscribed_at)
   SELECT 's-' || i, 'https://fcm.googleapis.com/fcm/send/client-' || i, '${AGO}' FROM n`,
  `INSERT OR IGNORE INTO technicians (id, fsm_id, name, initials, active, updated_at)
   SELECT 't-history', 'resource-history', 'A Technician', 'AT', 1, '${AGO}' FROM n LIMIT 1`,
  // Their alerts of the inbox's week, pushed and read, as the day ahead's deletion of old alerts leaves them; a phone signed in long ago
  // that took their pushes; a kind they turned off.
  `INSERT INTO tech_alerts (id, technician_id, kind, appointment_id, date, starts_at, once_key, sent_at, pushed_at,
     read_at)
   SELECT 'al-' || i, 't-history', 'job_moved', 'a-' || i, date('${AGO}'), '${AGO}', 'job_moved:' || i,
     '${HOURS_AGO}', '${HOURS_AGO}', '${HOURS_AGO}' FROM n`,
  `INSERT INTO technician_devices (id, technician_id, device_id, created_at, last_seen_at)
   SELECT 'td-' || i, 't-history', 'phone-' || i, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO push_subscriptions (device_id, endpoint, subscribed_at)
   SELECT 'td-' || i, 'https://fcm.googleapis.com/fcm/send/' || i, '${AGO}' FROM n`,
  `INSERT OR IGNORE INTO tech_alert_kinds_off (technician_id, kind, set_at)
   SELECT 't-history', 'day_ahead', '${AGO}' FROM n LIMIT 1`,
  // Their week: a row a day at the most, however long the history.
  `INSERT OR IGNORE INTO technician_hours (technician_id, weekday, starts, ends, set_by, set_at)
   SELECT 't-history', i % 7, '09:00', '18:00', 'ops', '${AGO}' FROM n`,
  `INSERT INTO handoff_notes (appointment_id, person_id, technician_id, body, written_at)
   SELECT 'a-' || i, 'p-' || i, 't-history', 'Edge lifting at the left temple.', '${AGO}' FROM n`,
  `INSERT INTO slot_holds (id, person_id, type, date, window_label, technician_id, start_unit, amount, amount_ex_gst,
     gst_percent, state, appointment_id, expires_at, created_at, updated_at, confirmed_at, queued_at, fsm_held_at,
     fsm_refusal)
   SELECT 'h-' || i, 'p-' || i, 'service', date('${AGO}'), 'morning', 't-history', 0, 200000, 200000, 0,
     iif(i % 10 = 0, 'released', 'booked'), iif(i % 10 = 0, NULL, 'a-' || i), '${AGO}', '${AGO}', '${AGO}',
     '${AGO}', '${AGO}', iif(i % 10 = 0, '${AGO}', NULL), iif(i % 10 = 0, 'Zoho 400 INVALID_DATA', NULL) FROM n`,
  // The dispatch board's utilisation, one day at a time.
  `INSERT INTO events (id, created_at, name, subject_id, payload_json)
   SELECT 'ev-' || i, '${AGO}', 'dispatch_utilisation', date('${AGO}', '-' || i || ' days'), '{}' FROM n`,
  // The visit's record: the address, the check-in, a no-show case ruled on and disputed, the technician's steps
  // written to FSM, the hair profile, a move told to the client, a change of time, a link paid and a piece fitted.
  `INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode)
   SELECT 'ad-' || i, 'p-' || i, '${AGO}', 'House ' || i, 'Sector 49', 'Gurgaon', '122018' FROM n`,
  `INSERT INTO checkins (id, appointment_id, technician_id, address_id, at, radius_m, passed, created_at)
   SELECT 'ci-' || i, 'a-' || i, 't-history', 'ad-' || i, '${AGO}', 150, 1, '${AGO}' FROM n`,
  `INSERT INTO no_show_cases (id, checkin_id, appointment_id, wait_started_at, wait_ends_at, closed_at, decision,
     decided_by, decided_at, created_at, charge, dispute_until)
   SELECT 'ns-' || i, 'ci-' || i, 'a-' || i, '${AGO}', '${AGO}', '${AGO}', 'waived', 'ops@localhost', '${AGO}',
     '${AGO}', 'nothing', '${AGO}' FROM n`,
  `INSERT INTO no_show_disputes (id, case_id, person_id, created_at, ruling, ruled_by, ruled_at)
   SELECT 'nd-' || i, 'ns-' || i, 'p-' || i, '${AGO}', 'upheld', 'ops@localhost', '${AGO}' FROM n`,
  `INSERT INTO no_show_refunds (id, appointment_id, why, amount, created_at, asked_at, settled_at, razorpay_refund_id)
   SELECT 'nr-' || i, 'a-' || i, 'waived', 200000, '${AGO}', '${AGO}', '${AGO}', 'rfnd_' || i FROM n`,
  `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
     fsm_write_state, updated_at)
   SELECT 'je-' || i, 'a-' || i, 'event-' || i, 't-history', 'outcome', '{}', '${AGO}', '${AGO}', 'written', '${AGO}'
   FROM n`,
  // Shortfalls ops closed long ago, which the Tasks board's queue must not read again.
  `INSERT INTO consumable_shortfalls (appointment_id, technician_id, reason, short, recorded_at, settled_at)
   SELECT 'a-' || i, 't-history', 'ran_out', '[]', '${AGO}', '${AGO}' FROM n`,
  // Fits signed off long ago, which the Tasks board's queue of fits closed without one must not read.
  `INSERT INTO fit_sign_offs (appointment_id, state, checks, asked_at, asks, signed_at, technician_id, updated_at)
   SELECT 'a-' || i, 'signed', '{}', '${AGO}', 1, '${AGO}', 't-history', '${AGO}' FROM n`,
  // Fits paid for in the app long ago, which the quarter-hourly look for asks unpaid and the Tasks board must not read.
  `INSERT INTO fit_approvals (appointment_id, tier, state, asks, asked_at, paid_at, razorpay_payment_id, updated_at)
   SELECT 'a-' || i, 'mane_classic', 'paid', 1, '${AGO}', '${AGO}', 'pay_fa_' || i, '${AGO}' FROM n`,
  // What a client we only service accepted once, long ago, which the Tasks board must not read through.
  // The patch each wears, ending years on, which the Tasks board must not read through.
  `INSERT INTO current_patches (id, person_id, kind, fitted_month, ends_month, calls_stopped_at, recorded_at)
   SELECT 'cp-' || i, 'p-' || i, 'silk', '2025-01', '2030-01', NULL, '${AGO}' FROM n`,
  `INSERT INTO own_patch_acceptances (person_id, terms_version, accepted_at)
   SELECT 'p-' || i, '2026-12-14', '${AGO}' FROM n`,
  `INSERT INTO changed_demos (appointment_id, changed_at, minutes, amount, amount_ex_gst, gst_percent, agreed_at)
   SELECT 'a-' || i, '${AGO}', 60, 120000, 114286, 5, '${AGO}' FROM n`,
  // Add-ons done long ago, and held with their slots.
  `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
     gst_percent, agreed_at)
   SELECT 'a-' || i, 'dye', '${AGO}', 'booking', 30, 80000, 76190, 5, '${AGO}' FROM n`,
  `INSERT INTO slot_hold_add_ons (hold_id, add_on, minutes, amount, amount_ex_gst, gst_percent)
   SELECT 'h-' || i, 'dye', 30, 80000, 76190, 5 FROM n`,
  `INSERT INTO consumables_used (id, appointment_id, job_event_id, name, quantity, created_at)
   SELECT 'cu-' || i, 'a-' || i, 'je-' || i, 'Bond strip', 2, '${AGO}' FROM n`,
  `INSERT INTO hair_profiles (id, person_id, appointment_id, event_id, technician_id, created_at)
   SELECT 'hp-' || i, 'p-' || i, 'a-' || i, 'event-' || i, 't-history', '${AGO}' FROM n`,
  `INSERT INTO dispatch_moves (id, appointment_id, was_start, now_start, reason, actor, fsm_write_state, write_state,
     told_at, created_at, updated_at)
   SELECT 'mv-' || i, 'a-' || i, '${AGO}', '${AGO}', 'client_asked', 'ops@localhost', 'written', 'written', '${AGO}',
     '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO move_proposals (id, appointment_id, technician_id, date, window_label, reason, proposed_by,
     expected_start, created_at, expires_at, answered_at, answer, move_id)
   SELECT 'mp-' || i, 'a-' || i, 't-history', date('${AGO}'), 'morning', 'zone_rebalance', 'ops@localhost', '${AGO}',
     '${AGO}', '${AGO}', '${AGO}', 'accepted', 'mv-' || i FROM n`,
  `INSERT INTO city_blackouts (date, city, reason)
   SELECT date('${AGO}', '-' || i || ' days'), 'Gurgaon', 'Local holiday' FROM n`,
  `INSERT INTO slot_claims (technician_id, date, claim, hold_id)
   SELECT 't-history', date('${AGO}'), 'claim-' || i, 'h-' || i FROM n WHERE i % 10 <> 0`,
  `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, created_at)
   SELECT 'vc-' || i, 'a-' || i, 'p-' || i, 'moved', 'free', '${AGO}', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO payment_links (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, razorpay_link_id,
     short_url, sent_at, razorpay_payment_id, paid_at, created_at, updated_at)
   SELECT 'pl-' || i, 'a-' || i, 'standard', 200000, 200000, 0, 'plink_' || i, 'https://rzp.io/l/' || i, '${AGO}',
     'pay_link_' || i, '${AGO}', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, appointment_id, synced_at)
   SELECT 'pc-' || i, 'fsm-pc-' || i, 'p-' || i, 'MM-' || i, '${AGO}', 'a-' || i, '${AGO}' FROM n`,
  // A code each client was given and used on the visit.
  `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement, expires_on,
     once_per_client, created_by, created_at)
   SELECT 'dc-' || i, 'SAVE' || i, 'amount', 10000, 0, 1, 0, date('${AGO}'), 1, 'ops@localhost', '${AGO}' FROM n`,
  `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, amount_off, given_by, given_by_id, created_at)
   SELECT 'du-' || i, 'dc-' || i, 'p-' || i, 'a-' || i, 10000, 'client', 'p-' || i, '${AGO}' FROM n`,
  // What each client agreed to, asked for and was answered on, all of it settled.
  `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at)
   SELECT 'co-' || i, 'p-' || i, 'whatsapp_visits', 'v1', 1, '${AGO}' FROM n`,
  `INSERT INTO consultation_requests (id, person_id, pincode, requested_date, requested_window, created_at)
   SELECT 'cr-' || i, 'p-' || i, '122018', date('${AGO}'), 'morning', '${AGO}' FROM n`,
  `UPDATE consultation_requests SET booked = 1 WHERE id IN (SELECT 'cr-' || i FROM n)`,
  `INSERT INTO first_fit_requests (id, person_id, preferred_window, created_at)
   SELECT 'ff-' || i, 'p-' || i, 'morning', '${AGO}' FROM n`,
  `INSERT INTO grievances (id, person_id, text, state, response, resolved_by, resolved_at, created_at)
   SELECT 'gr-' || i, 'p-' || i, 'Late', 'resolved', 'Sorry', 'ops@localhost', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO deletion_requests (id, person_id, created_at, state, decided_at, decided_by)
   SELECT 'dr-' || i, 'p-' || i, '${AGO}', iif(i % 10 = 0, 'done', 'rejected'), '${AGO}', 'ops@localhost' FROM n`,
  `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state)
   SELECT 'nc-' || i, 'p-' || i, '${AGO}', '+9179' || printf('%08d', i), 'withdrawn' FROM n`,
  `INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, created_at)
   SELECT 'wl-' || i, '560001', 'p-' || i, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
   SELECT 'tc-' || i, 'at_risk_client', 'p-' || i, 'Moved away', 'ops@localhost', '${AGO}' FROM n`,
  `INSERT INTO task_spans (id, task_group, subject_id, episode, city, opened_at, closed_at)
   SELECT 'ts-' || i, 'at_risk_client', 'p-' || i, '', 'Gurgaon', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO task_exits (id, task_group, subject_id, episode, person_id, subject, how, closed_by, closed_at)
   SELECT 'te-' || i, 'at_risk_client', 'p-' || i, '', 'p-' || i, 'Rohit Malhotra', 'visit_booked', 'ops@localhost',
     '${AGO}' FROM n`,
  `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at, resolved_at)
   SELECT 'al-' || i, 'history:' || i, 'Dealt with', 1, '${AGO}', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO audit_log (at, surface, actor_kind, actor, action, subject_kind, subject_id, request_id, detail)
   SELECT '${AGO}', 'ops', 'staff', 'ops@localhost', 'client.view', 'person', 'p-' || i, 'r-' || i, '{}' FROM n`,
  `INSERT INTO stored_objects (key, bytes) SELECT 'visits/a-' || i || '/before-front.jpg', 250000 FROM n`,
  // Every kit's stock of one consumable, which the hourly look at low stock reads only for a place with an alert open.
  `INSERT OR IGNORE INTO consumables (code, name, unit, unit_cost, reorder_kit, created_at, updated_at)
   VALUES ('history_tape', 'History tape', 'strip', 100, 5, '${AGO}', '${AGO}')`,
  `INSERT INTO stock_balances (consumable_code, place, quantity) SELECT 'history_tape', 't-' || i, 10 FROM n`,
  `INSERT INTO stock_movements (id, consumable_code, location, quantity, reason, actor_kind, actor, created_at)
   SELECT 'sm-' || i, 'history_tape', 'central', 10, 'received', 'staff', 'ops@localhost', '${AGO}' FROM n`,
  // Lots used up long ago, and transfers received: the morning look at the stock reads only what is held or on its way.
  `INSERT INTO stock_lots (id, consumable_code, lot_code, expires_on, received_at)
   SELECT 'lot-' || i, 'history_tape', 'L-' || i, '2025-01-01', '${AGO}' FROM n`,
  `INSERT INTO stock_lot_balances (lot_id, place, quantity) SELECT 'lot-' || i, 'central', 0 FROM n`,
  // Recalls closed long ago, each of a lot and a piece a client wore: what a client is owed free reads only open ones.
  `INSERT INTO recalls (id, number, lot_id, reason, raised_by, raised_at, closed_by, closed_at)
   SELECT 'rc-' || i, i, 'lot-' || i, 'Shedding', 'ops@localhost', '${AGO}', 'ops@localhost', '${AGO}' FROM n`,
  `INSERT INTO recall_pieces (recall_id, piece_id, due_before) SELECT 'rc-' || i, 'pc-' || i, '${AGO}' FROM n`,
  `INSERT INTO stock_transfers (id, consumable_code, quantity, from_place, to_place, state, received_quantity, sent_by,
     sent_at, settled_by, settled_at, settlement_id)
   SELECT 'st-' || i, 'history_tape', 1, 'central', 'central', 'received', 1, 'ops@localhost', '${AGO}',
     'ops@localhost', '${AGO}', 'x-' || i FROM n`,
  // The forecast ran today, as it does once a planning period, so the minute measured is not a forecast's.
  // Hair systems ordered from suppliers, received and billed in Books long ago: the Books pass reads only receipts
  // still to bill.
  `INSERT INTO consumables (code, name, unit, unit_cost, reorder_kit, created_at, updated_at)
   SELECT 'hs-' || i, 'Hair patch ' || i, 'piece', 1200000, 0, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO hair_systems (code, product, base_width_in, base_length_in, colour, grey_percent, density_percent)
   SELECT 'hs-' || i, 'essential', i, 10, '1B', 20, 100 FROM n`,
  `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at,
     books_vendor_id, books_checked_at)
   SELECT 'sup-' || i, 'Supplier ' || i, 'CN', 'USD', 30, 90, '${AGO}', '${AGO}', 'bv-' || i, '${AGO}' FROM n`,
  `INSERT INTO supplier_items (supplier_id, consumable_code, unit_price, pack_size, minimum_order, lead_time_days,
     updated_at)
   SELECT 'sup-' || i, 'hs-' || i, 12000, 1, 1, 21, '${AGO}' FROM n`,
  `INSERT INTO stock_units (id, code, serial, consumable_code, state, appointment_id, labelled_at, moved_at)
   SELECT 'su-' || i, 'MM-HIS-' || printf('%07d', i), i, 'hs-' || i, 'fitted', 'a-' || i, '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO stock_unit_events (unit_id, at, state, appointment_id, actor)
   SELECT 'su-' || i, '${AGO}', 'fitted', 'a-' || i, 'ops@localhost' FROM n`,
  `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, drafted_by, drafted_at, updated_at)
   SELECT 'po-' || i, i, 'sup-' || i, 'USD', 'received', 'ops@localhost', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price, received_quantity)
   SELECT 'pol-' || i, 'po-' || i, 'hs-' || i, 1, 12000, 1 FROM n`,
  `INSERT INTO receipts (id, po_id, received_by, received_at, rupee_rate, freight_paise, duty_paise, clearing_paise,
     books_bill_id, books_checked_at)
   SELECT 'rcp-' || i, 'po-' || i, 'ops@localhost', '${AGO}', 8325, 0, 0, 0, 'bb-' || i, '${AGO}' FROM n`,
  `INSERT INTO receipt_lines (id, receipt_id, po_line_id, received, damaged, qc_failed, landed_unit_paise)
   SELECT 'rl-' || i, 'rcp-' || i, 'pol-' || i, 1, 0, 0, 999000 FROM n`,
  `INSERT INTO forecast_runs (id, run_on, period_days, horizon_periods, due_rate, fit_rate, ran_at, measured_at)
   SELECT 'fr-' || i, CASE WHEN i = 1 THEN '${TODAY}' ELSE date('${AGO}', '-' || (i % 30) || ' days') END, 7, 12,
     0.8, 0.5, '${AGO}', CASE WHEN i = 2 THEN NULL ELSE '${AGO}' END FROM n`,
  `INSERT INTO forecast_lines (run_id, consumable_code, city, period, booked, due, pipeline, baseline, expected, high)
   SELECT 'fr-' || i, 'hs-' || i, 'Gurgaon', 0, 1, 0, 0, 0, 1, 2.7 FROM n`,
  `INSERT INTO plan_lines (id, run_id, kind, consumable_code, city, supplier_id, proposed, quantity, usable, need, safety,
     state, decided_by, decided_at, drafted_at)
   SELECT 'pl-' || i, 'fr-' || i, 'order', 'hs-' || i, NULL, 'sup-' || i, 12, 12, 0, 6, 2, 'approved', 'ops@localhost',
     '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO forecast_accuracy (run_id, consumable_code, city, period_start, period_days, expected, high, actual,
     measured_at)
   SELECT 'fr-' || (i % 20 + 1), 'hs-' || i, 'Gurgaon', date('${AGO}', '-' || (i % 20 + 1) || ' days'), 7, 1, 2.7, 1,
     '${AGO}' FROM n`,
  `INSERT INTO count_tasks (id, place_id, count_class, due_on, state, raised_at, counted_by, counted_at, done_at)
   SELECT 'ct-' || i, 'central', 'quarterly', date('${AGO}', '-' || i || ' days'), 'done', '${AGO}', 'ops@localhost',
     '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO count_lines (task_id, consumable_code, held, counted, state)
   SELECT 'ct-' || i, 'hs-' || i, 1, 1, 'settled' FROM n`,
  `INSERT INTO demand_events (id, name, city, starts_on, ends_on, uplift_percent, created_by, created_at)
   SELECT 'de-' || i, 'Season ' || i, 'Gurgaon', date('${AGO}'), date('${AGO}', '+1 day'), 20, 'ops@localhost', '${AGO}'
   FROM n WHERE i <= 20`,
  `INSERT INTO stock_risks (appointment_id, consumable_code, city, found_at, cleared_at)
   SELECT 'a-' || i, 'hs-' || i, 'Gurgaon', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO custom_orders (id, number, person_id, product, base_width_in, base_length_in, colour, grey_percent,
     density_percent, supplier_id, supplier_price, amount, state, razorpay_payment_id, paid_at, consumable_code, po_id,
     raised_by, raised_at, updated_at)
   SELECT 'co-' || i, i, 'p-' || i, 'essential', i, 10, '1B', 20, 100, 'sup-' || i, 12000, 4500000, 'paid', 'pay_co_' || i,
     '${AGO}', 'hs-' || i, 'po-' || i, 'ops@localhost', '${AGO}', '${AGO}' FROM n`,
  `INSERT INTO supplier_claims (id, number, supplier_id, consumable_code, quantity, reason, receipt_line_id, unit_price,
     currency, state, outcome, credit_amount, drafted_by, drafted_at, decided_by, decided_at, books_credit_id,
     books_checked_at)
   SELECT 'cl-' || i, i, 'sup-' || i, 'hs-' || i, 1, 'qc_failed', 'rl-' || i, 12000, 'USD', 'accepted', 'credit', 12000,
     'ops@localhost', '${AGO}', 'ops@localhost', '${AGO}', 'vc-' || i, '${AGO}' FROM n`,
  // What the sweeper deletes once it has outlived its use, still in use: today's counts, the day's keys, a login code
  // and a site's number code proved, and a try-on session still open.
  `INSERT INTO counters (scope, key, window_start, count) SELECT 'login_code', 'k-' || i, '${TODAY}', 1 FROM n`,
  `INSERT INTO idempotency (key, route, request_hash, created_at)
   SELECT 'key-' || i, 'POST /api/book/hold', 'hash', '${NOW.toISOString()}' FROM n`,
  `INSERT INTO otp_challenges (id, created_at, person_id, purpose, channel, last_sent_at, expires_at, verified_at)
   SELECT 'otp-' || i, '${AGO}', 'p-' || i, 'login', 'whatsapp', '${AGO}', '${IN_TWO_MONTHS}', '${AGO}' FROM n`,
  `INSERT INTO number_codes (id, created_at, mobile_hash, code_hash, expires_at, verified_at)
   SELECT 'nco-' || i, '${AGO}', 'mobile-hash-' || i, 'code-hash-' || i, '${IN_TWO_MONTHS}', '${AGO}' FROM n`,
  `INSERT INTO tryon_sessions (id, person_id, created_at, expires_at)
   SELECT 'ts-' || i, 'p-' || i, '${AGO}', '${IN_TWO_MONTHS}' FROM n`,
];

/**
 * A leave each, the technician's and a Care member's, sent to Frappe HR long ago and linked to its application
 * (docs/hr/frappe-hr-design.md), which the five-minute pass must not read again. Apart from HISTORY: the leave tables
 * grow with the team (test/node/database/query-plans.test.ts), and the dispatch board reads them whole.
 */
const HR_HISTORY = [
  `INSERT INTO technician_leave (id, technician_id, from_date, to_date, actor, created_at, leave_type, hr_queued_at,
     hr_synced_at)
   SELECT 'tl-' || i, 't-history', '2026-01-05', '2026-01-05', 'ops@maneman.in', '${AGO}', 'casual', '${AGO}',
     '${AGO}' FROM n`,
  `INSERT INTO care_leave (id, email, from_date, to_date, set_by, set_at, leave_type, hr_queued_at, hr_synced_at)
   SELECT 'cl-' || i, 'care@maneman.in', '2026-01-05', '2026-01-05', 'ops@maneman.in', '${AGO}', 'casual', '${AGO}',
     '${AGO}' FROM n`,
  `INSERT INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at)
   SELECT 'HR-LAP-T-' || i, 'technician', 'tl-' || i, 'typed', 0, '${AGO}' FROM n`,
  `INSERT INTO hr_leave_links (application, leave_kind, leave_id, part, from_frappe, linked_at)
   SELECT 'HR-LAP-C-' || i, 'care', 'cl-' || i, 'typed', 0, '${AGO}' FROM n`,
];

/** The history of the people numbered `from` to `to`. */
async function history(from: number, to: number): Promise<void> {
  // The technician whose positions and SOS the history holds, written with the first of it.
  if (from === 1) await aTechnician({ id: "t-history", name: "Arjun Mehta", initials: "AM" });
  await env.DB.batch(
    HISTORY.map((sql) =>
      env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT ?1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2) ${sql}`).bind(
        from,
        to,
      ),
    ),
  );
}

/** The HR sync's history of the leave numbered `from` to `to`. */
async function hrHistory(from: number, to: number): Promise<void> {
  await env.DB.batch(
    HR_HISTORY.map((sql) =>
      env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT ?1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2) ${sql}`).bind(
        from,
        to,
      ),
    ),
  );
}

async function rowsReadByOneRun(now = NOW): Promise<number> {
  const rowsRead = countRowsRead();
  const outcomes = await runCronJobs(CRON_JOBS, {
    env: { ...env, CRM_QUEUE: fakeQueue(), RENDER_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
    deps: fakeDependencies({ now: () => now }),
    config: LOCAL_CONFIG,
    log: createLogger(),
  });
  const read = rowsRead();
  vi.restoreAllMocks();
  captureLogs();
  expect(outcomes.filter((outcome) => !outcome.ok)).toEqual([]);
  return read;
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

describe("one cron run", () => {
  it("reads no more when the tables hold twice the history", async () => {
    await history(1, 400);
    await hrHistory(1, 400);
    await rowsReadByOneRun(); // the day's once-only work: the reconciliation's pass, the utilisation
    const before = await rowsReadByOneRun();

    await history(401, 800);
    await hrHistory(401, 800);
    const after = await rowsReadByOneRun();

    expect({ before, after }).toEqual({ before, after: before });
    expect(after).toBeLessThanOrEqual(cronRowsReadPerQuietRun(CRON_JOBS.length));
  });

  // The next service's reminders run from the evening's reminder hour and read the week of last visits they cover,
  // through migration 0048's index, never the visits before it (docs/decisions/0086-the-next-visit-is-offered.md).
  it("reads no more in the evening, when the next service's reminders run, as the history doubles", async () => {
    await history(1, 400);
    // Three clients' last visits moved into the week whose next service is due (none of the first ten is erased).
    await env.DB.prepare(
      "UPDATE appointments SET window_start = ?1, window_end = ?2 WHERE rowid IN (SELECT rowid FROM appointments ORDER BY rowid LIMIT 3)",
    )
      .bind(DUE_SOON, DUE_SOON_PLUS_HOUR)
      .run();
    await rowsReadByOneRun(EVENING); // the day's once-only work, and the three reminders written
    await rowsReadByOneRun(EVENING); // the reminders' alerts in the clients' app pushed
    const before = await rowsReadByOneRun(EVENING);

    await history(401, 800);
    const after = await rowsReadByOneRun(EVENING);

    expect({ before, after }).toEqual({ before, after: before });
    expect(after).toBeLessThanOrEqual(cronRowsReadPerQuietRun(CRON_JOBS.length));
    const reminders = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM outbound_messages WHERE kind = 'next_service_reminder'",
    ).first<{ n: number }>();
    expect(reminders?.n).toBe(3);
  });
});

// A job that loops over a table sends D1 a statement a row, which a history long enough shows.
describe("each minute's run", () => {
  async function statementsAt(minute: number, config: StaticConfig, hourUtc = 6): Promise<number> {
    const scheduled = Date.UTC(2026, 8, 21, hourUtc, minute);
    const meter = meterDatabase(env.DB);
    await runCronJobs(jobsDue(CRON_JOBS, EVERY_MINUTE, scheduled), {
      env: { ...env, DB: meter.db, CRM_QUEUE: fakeQueue(), RENDER_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
      deps: fakeDependencies({ now: () => new Date(scheduled) }),
      config,
      log: createLogger(),
      meter,
    });
    return meter.usage().queries;
  }

  /** Thirty records merged three hours ago, each with a consent that reached it since (src/domain/merging/late-rows.ts). */
  async function mergedToday(): Promise<void> {
    const { results: kept } = await env.DB.prepare("SELECT id FROM people WHERE erased_at IS NULL LIMIT 30").all<{
      id: string;
    }>();
    for (const { id } of kept) {
      await aPerson({ id: `m-${id}`, mobile_e164: `merged:m-${id}`, merged_into: id, erased_at: HOURS_AGO });
      await aConsent(`m-${id}`);
    }
  }

  it("sends D1 no more than its budget of statements in any minute of the hour, over a history", async () => {
    await history(1, 400);
    await rowsReadByOneRun(); // the day's once-only work: the reconciliation's pass, the utilisation
    await mergedToday();
    await aFlowThatCalls(HOURS_AGO);
    const overBudget: string[] = [];
    for (let minute = 0; minute < 60; minute += 1) {
      const statements = await statementsAt(minute, LOCAL_CONFIG);
      if (statements > CRON_STATEMENTS_PER_RUN) overBudget.push(`minute ${String(minute)}: ${String(statements)}`);
    }
    expect(overBudget).toEqual([]);
    const late = await env.DB.prepare("SELECT COUNT(*) AS n FROM consents WHERE person_id LIKE 'm-%'").first<{
      n: number;
    }>();
    expect(late?.n).toBe(29);
  });

  /**
   * A week of drafts in three cities, ten a day in each, three technicians to a city: the hourly re-plan's day ahead,
   * and the evening's re-plan, Google's check and lock of tomorrow (docs/decisions/0290-allotted-the-evening-before.md).
   */
  async function draftsInThreeCities(): Promise<void> {
    const cities = [
      ["Gurgaon", "122018", 28.4595],
      ["Noida", "201301", 28.5355],
      ["Delhi", "110017", 28.5245],
    ] as const;
    for (const [at, [city, pincode, lat]] of cities.entries()) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO serviceable_pincodes (pincode, area, city, served, centre_lat, centre_lng)
         VALUES (?1, ?2, ?2, 1, ?3, 77.0266)`,
      )
        .bind(pincode, city, lat)
        .run();
      for (const n of [0, 1, 2]) {
        await aTechnician({
          id: `crew-${String(at)}-${String(n)}`,
          name: `Crew ${String(at)}${String(n)}`,
          city,
          home_lat: lat + n / 100,
          home_lng: 77.0266,
        });
      }
      const clients = Array.from({ length: 10 }, (_, n) => `client-${String(at)}-${String(n)}`);
      await Promise.all(clients.map((id) => aPerson({ id })));
      // Seven days from tomorrow, ten drafts a day, each technician's at 9, 11 and 1 o'clock.
      await Promise.all(
        Array.from({ length: 70 }, (_, i) => {
          const start =
            Date.parse("2026-09-22T03:30:00.000Z") +
            Math.floor(i / 10) * DAY_MS +
            Math.floor((i % 10) / 3) * 120 * 60_000;
          return aVisit({
            id: `draft-${String(at)}-${String(i)}`,
            person_id: clients[i % 10],
            type: "service",
            tier: "standard",
            status: "scheduled",
            window_start: new Date(start).toISOString(),
            window_end: new Date(start + 90 * 60_000).toISOString(),
            technician_id: `crew-${String(at)}-${String(i % 3)}`,
            service_city: city,
            service_pincode: pincode,
            technician_draft: 1,
          });
        }),
      );
    }
  }

  it("sends D1 no more than its budget re-planning a week of drafts in three cities, checking and locking tomorrow", async () => {
    await history(1, 400);
    await rowsReadByOneRun(); // the day's once-only work
    await draftsInThreeCities();
    // 11:50 am in India, the hour's re-plan of a day ahead; 5:31, 5:36 and 5:41 pm, a city's check each before the
    // lock; and 6:01 pm, the lock.
    const runs = [
      await statementsAt(20, LOCAL_CONFIG),
      await statementsAt(1, LOCAL_CONFIG, 12),
      await statementsAt(6, LOCAL_CONFIG, 12),
      await statementsAt(11, LOCAL_CONFIG, 12),
      await statementsAt(31, LOCAL_CONFIG, 12),
    ];
    expect(runs.filter((statements) => statements > CRON_STATEMENTS_PER_RUN)).toEqual([]);
    const left = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM appointments WHERE technician_draft = 1 AND window_start < '2026-09-22T18:30:00.000Z'",
    ).first<{ n: number }>();
    expect(left?.n).toBe(0);
  });
});

// The open dispatch board asks for its version every minute and reads itself again when it has moved, so what one load
// reads, for the visits in its week, and what one look at the version reads, are what scripts/lib/usage-budget.ts
// counts the day's reads by.
describe("a load of the dispatch board", () => {
  const ops = appFor("local", fakeDependencies(), {}, "ops");
  const board = () => request(ops, "/api/dispatch");
  const version = () => request(ops, "/api/dispatch/version");
  const TECHNICIAN = "'55555555-5555-4555-8555-' || printf('%012d', 1 + i % 2)";
  /** Within the board's week from NOW's day: ?3 days and an hour on from NOW. */
  const IN_THE_WEEK = `strftime('%Y-%m-%dT%H:%M:%fZ', '${NOW.toISOString()}', '+' || (i % 7) || ' days', '+1 hour')`;

  /** Two technicians, and a client who has invited every client on the board. */
  const TEAM_SQL = [
    `INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at)
     SELECT ${TECHNICIAN}, 'fsm-b-' || i, 'Technician ' || i, 'T' || i, 1, '${AGO}' FROM n`,
    `INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('b-inviter', '${AGO}', '+917700000000', 'Inviter')`,
    `INSERT INTO referral_codes (code, person_id, created_at, updated_at) VALUES ('BINVITE', 'b-inviter', '${AGO}', '${AGO}')`,
  ];

  /**
   * The clients numbered ?1 to ?2, each with a service in the board's week, worked through, and all its card reads of
   * them: an address, two answers on each kind of message and photograph, the invite they came by, the hold it was
   * booked with, every step of the technician's and, for every other one, the credit that paid for it.
   */
  const WEEK_SQL = [
    `INSERT INTO people (id, created_at, mobile_e164, name) SELECT 'b-' || i, '${AGO}', '+9177' || printf('%08d', i),
       'Client ' || i FROM n`,
    `INSERT INTO addresses (id, person_id, created_at, line1, locality, city, pincode)
     SELECT 'b-ad-' || i, 'b-' || i, '${AGO}', 'House ' || i, 'Sector 49', 'Gurgaon', '122018' FROM n`,
    `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at)
     SELECT 'b-co-' || i || '-' || purpose.value || '-' || v, 'b-' || i, purpose.value, 'v' || v, v - 1, '${AGO}'
     FROM n
     CROSS JOIN json_each('["photos_own_record","photos_referral_cards","photos_marketing","whatsapp_visits",
       "whatsapp_launches"]') purpose
     CROSS JOIN (SELECT 1 AS v UNION ALL SELECT 2)`,
    `INSERT INTO referral_attributions (id, code, referred_person_id, first_touch_at, via, grant_state, created_at,
       updated_at)
     SELECT 'b-ra-' || i, 'BINVITE', 'b-' || i, '${AGO}', 'consultation', 'granted', '${AGO}', '${AGO}' FROM n`,
    `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, technician_id, status,
       fsm_status, service_city, service_pincode, fsm_modified_at, synced_at)
     SELECT 'b-v-' || i, 'fsm-b-v-' || i, 'b-' || i, 'service', ${IN_THE_WEEK}, ${IN_THE_WEEK}, ${TECHNICIAN},
       'scheduled', 'Scheduled', 'Gurgaon', '122018', '${AGO}', '${AGO}' FROM n`,
    `INSERT INTO slot_holds (id, person_id, type, date, window_label, technician_id, start_unit, amount, amount_ex_gst,
       gst_percent, state, appointment_id, expires_at, created_at, updated_at, confirmed_at)
     SELECT 'b-h-' || i, 'b-' || i, 'service', date(${IN_THE_WEEK}), 'afternoon', ${TECHNICIAN}, i, 200000, 200000, 0,
       'booked', 'b-v-' || i, '${AGO}', '${AGO}', '${AGO}', '${AGO}' FROM n`,
    `INSERT INTO credit_ledger (id, person_id, kind, visits, source_kind, source_id, expires_at, created_at)
     SELECT 'b-g-' || i, 'b-' || i, 'grant', 1, 'referral', 'b-ra-' || i, '${IN_TWO_MONTHS}', '${AGO}' FROM n
     WHERE i % 2 = 0`,
    `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
     SELECT 'b-r-' || i, 'b-' || i, 'redeem', -1, 'b-g-' || i, 'appointment', 'b-v-' || i, '${AGO}' FROM n
     WHERE i % 2 = 0`,
    `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
       fsm_write_state, updated_at)
     SELECT 'b-je-' || i || '-' || step.value, 'b-v-' || i, 'b-ev-' || i || '-' || step.value, ${TECHNICIAN},
       step.value, '{}', '${AGO}', '${AGO}', 'written', '${AGO}'
     FROM n CROSS JOIN json_each('["check_in","start","before_photos","checklist","consumables","piece",
       "after_photos","outcome"]') step`,
  ];

  it("reads no more than its budget for the visits in its week", async () => {
    await env.DB.batch(TEAM_SQL.map((sql) => over(sql, 1, 2)));
    await env.DB.batch(WEEK_SQL.map((sql) => over(sql, 1, 10)));
    await rowsReadBy(board); // the console's settings, read once and kept
    const ten = await rowsReadBy(board);
    const shown = await (await board()).json<{ technicians: { days: { blocks: unknown[] }[] }[] }>();
    expect(shown.technicians.flatMap((row) => row.days.flatMap((day) => day.blocks))).toHaveLength(10);

    await env.DB.batch(WEEK_SQL.map((sql) => over(sql, 11, 30)));
    const thirty = await rowsReadBy(board);

    const perVisit = (thirty - ten) / 20;
    expect(perVisit).toBeLessThanOrEqual(BOARD_ROWS_READ_PER_VISIT);
    expect(ten - 10 * perVisit).toBeLessThanOrEqual(BOARD_ROWS_READ_FIXED);
  });

  it("reads no more when the clients' history before the week doubles", async () => {
    await env.DB.batch(TEAM_SQL.map((sql) => over(sql, 1, 2)));
    await env.DB.batch(WEEK_SQL.map((sql) => over(sql, 1, 10)));
    await history(1, 400);
    await rowsReadBy(board); // the console's settings, read once and kept
    const before = await rowsReadBy(board);

    await history(401, 800);
    const after = await rowsReadBy(board);

    expect({ before, after }).toEqual({ before, after: before });
  });

  it("reads one look at its version in a few rows, however many visits its week holds", async () => {
    await env.DB.batch(TEAM_SQL.map((sql) => over(sql, 1, 2)));
    await env.DB.batch(WEEK_SQL.map((sql) => over(sql, 1, 30)));
    await rowsReadBy(version); // the console's settings, read once and kept

    expect(await rowsReadBy(version)).toBeLessThanOrEqual(BOARD_VERSION_ROWS_READ);
  });
});
