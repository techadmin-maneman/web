// The statements an erasure's one batch runs (./erasure.ts): the person blanked, and what they left in every table
// that holds rows about them, ops' own words about them among it.

import { audienceLeaveStatement } from "../attribution/audiences.ts";
import { tallyCalls } from "../calls/calls-counted.ts";
import type { NoticePurpose } from "../../config/notices.ts";
import { blankProfiles } from "../clients/hair-profiles.ts";
import { letGoOfRuns } from "../messages/queued-messages.ts";
import { recordConsent } from "./consents.ts";
import { goneNumberSql } from "../../lib/mobile.ts";
import { numbersOfSql, recordsOfSql } from "../../lib/second-numbers.ts";
import { MOST_TRIES } from "../../policy/calls.ts";

/** Of the person's addresses, one a technician's check-in was measured against. */
const MEASURED_AGAINST = "EXISTS (SELECT 1 FROM checkins c WHERE c.address_id = addresses.id)";
/** Their own record and each merged into it, which keeps what only it did (docs/decisions/0397-merging-two-clients.md). */
const THEIR_RECORDS = recordsOfSql("?1");
const THEIR_NUMBERS = numbersOfSql("?1");

/** A call to us still to be read that is theirs: from a number they gave up since, or one of theirs nobody gave up. */
const FROM_ONE_GIVEN_UP = `let_go_by IN ${THEIR_RECORDS}`;
const FROM_ONE_OF_THEIRS = `mobile_e164 IN ${THEIR_NUMBERS} AND let_go_by IS NULL`;

/**
 * Each try at calling them, as its provider knows it: the last by the ID the provider gave, and any other by our reference
 * for it, which is all that is kept (docs/decisions/0441-calls-in-the-flows.md). With them, one they are making to us now.
 */
const THEIR_CALLS = `SELECT json_group_array(call) FROM (SELECT c.provider || ' ' ||
    COALESCE(CASE WHEN t.value = c.tries THEN c.provider_call_id END, c.id || '.' || t.value) AS call
  FROM calls c JOIN json_each('${JSON.stringify(Array.from({ length: MOST_TRIES }, (_, at) => at + 1))}') t ON t.value <= c.tries
 WHERE c.person_id = ?1 AND c.provider IS NOT NULL
  UNION ALL SELECT provider || ' ' || provider_call_id FROM calls_to_us WHERE ${FROM_ONE_GIVEN_UP}
  UNION ALL SELECT provider || ' ' || provider_call_id FROM calls_to_us WHERE ${FROM_ONE_OF_THEIRS})`;

/** What Care finish by hand, in the CRM and with the calls' provider: a task on the board names it until they close it. */
const leftToCare = (db: D1Database, personId: string, at: string): D1PreparedStatement =>
  db
    .prepare(`INSERT OR IGNORE INTO erasure_follow_ups (person_id, erased_at, calls) VALUES (?1, ?2, (${THEIR_CALLS}))`)
    .bind(personId, at);

/**
 * Everything else the batch changes, in an order the foreign keys allow: what
 * points at a row is dealt with before the row is deleted.
 */
export async function personalDataStatements(
  db: D1Database,
  personId: string,
  at: string,
): Promise<D1PreparedStatement[]> {
  // One withdrawal row for each purpose the person had agreed to, recorded as the erasure's. Consents are append-only.
  // It is their last word: a yes said on a call while this runs may be the first of its purpose, or dated after `at`.
  const { results: granted } = await db
    .prepare("SELECT DISTINCT purpose FROM consents WHERE person_id = ?1 AND granted = 1")
    .bind(personId)
    .all<{ purpose: NoticePurpose }>();
  const withdrawals = [...new Set([...granted.map(({ purpose }) => purpose), "whatsapp_visits" as const])].map(
    (purpose) =>
      recordConsent(db, {
        person: { id: personId },
        purpose,
        granted: false,
        notice: "withdrawal",
        source: "erasure",
        rule: "if_ever_granted",
        ipHash: null,
        givenAt: { orLater: at },
      }).statement,
  );

  return [
    leftToCare(db, personId, at),
    // Counted while their city can still be found.
    tallyCalls(db, personId),
    // Expired jobs stop any render storing its result; the files go after the batch.
    db
      .prepare(
        `UPDATE tryon_jobs SET state = CASE WHEN state = 'failed' THEN state ELSE 'expired' END, ga_client_id = NULL,
           ga_session_id = NULL
         WHERE person_id = ?1`,
      )
      .bind(personId),
    db.prepare("DELETE FROM tryon_sessions WHERE person_id = ?1").bind(personId),
    // Their alerts in the app; the sessions that took their pushes end below, and the sweeper lets the pushes go.
    db.prepare("DELETE FROM client_app_alerts WHERE person_id = ?1").bind(personId),
    // Their reports' words; that each was made stays, as a grievance's does.
    db.prepare("UPDATE client_reports SET text = NULL WHERE person_id = ?1").bind(personId),
    // The client app: every session ends, and every open login code stops working (docs/decisions/0029, 0030).
    db
      .prepare(
        "UPDATE sessions SET revoked_at = ?2 WHERE subject_kind = 'client' AND subject_id = ?1 AND revoked_at IS NULL",
      )
      .bind(personId, at),
    db
      .prepare("UPDATE otp_challenges SET voided_at = ?2, code_hash = NULL WHERE person_id = ?1 AND voided_at IS NULL")
      .bind(personId, at),
    // Waiting for a pincode needs the person's number; an invite they sent stays, with the house card
    // (docs/decisions/0048-referrals.md). The card's file is deleted after the batch.
    db.prepare("DELETE FROM waitlist_entries WHERE person_id = ?1").bind(personId),
    db
      .prepare(
        `UPDATE referral_codes SET card_state = 'house', card_version = card_version + 1, updated_at = ?2
         WHERE person_id = ?1 AND card_state = 'personal'`,
      )
      .bind(personId, at),
    ...appPersonalData(db, personId),
    ...opsWordsAbout(db, personId),
    // Their first name on a referral, which the referrer's tracker shows until now; blank, it reads "A friend",
    // which says nothing of the erasure. Counsel may rule it can stay (docs/open-points.md, item 63).
    db
      .prepare(`UPDATE referral_attributions SET friend_first_name = NULL WHERE referred_person_id IN ${THEIR_RECORDS}`)
      .bind(personId),
    ...careRecords(db, personId, at),
    // And the client's own words to the technician on a visit (src/domain/clients/client-notes.ts), and why they disputed a
    // no-show's charge (src/domain/no-shows/no-show-disputes.ts).
    db.prepare("UPDATE appointments SET client_note = NULL, client_note_at = NULL WHERE person_id = ?1").bind(personId),
    db.prepare("UPDATE no_show_disputes SET reason = NULL WHERE person_id = ?1").bind(personId),
    // What a pay step showed them, kept on the hold until the booking is confirmed, and their hashed address.
    db
      .prepare("UPDATE slot_holds SET consents_shown = NULL, consents_ip_hash = NULL WHERE person_id = ?1")
      .bind(personId),
    // Their hair profile, its fit spec and their health history, in every version; who took each, and when, stay
    // (docs/decisions/0106-a-clients-hair-profile.md).
    blankProfiles(db, personId),
    // Where the technician's phone was at their door (ADR 0025, ruling 34). The check-in's time, the distance
    // measured, the radius and whether it passed stay: they place nobody, and a no-show is ruled on them
    // (docs/decisions/0094-where-a-consent-was-given.md).
    db
      .prepare(
        `UPDATE checkins SET lat = NULL, lng = NULL, accuracy_m = NULL
         WHERE appointment_id IN (SELECT id FROM appointments WHERE person_id = ?1)`,
      )
      .bind(personId),
    // The number is replaced, not kept: a later booking from it starts afresh, with a new consent.
    db
      .prepare(
        `UPDATE people SET erased_at = ?2, name = 'Erased', email = NULL, mobile_e164 = ${goneNumberSql("erased")},
           contactable = 0, pincode = NULL, said_city = NULL, birth_year = NULL,
           service_every_days = NULL
         WHERE id = ?1`,
      )
      .bind(personId, at),
    // Their other numbers are nobody's too, now their chats and touches from each are theirs and blanked.
    db.prepare("DELETE FROM second_numbers WHERE person_id = ?1").bind(personId),
    ...withdrawals,
  ];
}

/** What Care hold about them: their chats, who looks after them, and Care's and staff's words about them. */
function careRecords(db: D1Database, personId: string, at: string): D1PreparedStatement[] {
  return [
    // Their chats with the Care team: the words go, and the thread closes, its number nobody's
    // (docs/decisions/0129-the-care-inbox.md). A thread from a number of theirs not yet theirs, begun before they were a
    // client, is made theirs first, while their number is still held.
    db
      .prepare(`UPDATE conversations SET person_id = ?1 WHERE person_id IS NULL AND mobile_e164 IN ${THEIR_NUMBERS}`)
      .bind(personId),
    // A chat's task that left the board while the chat was nobody's kept the number it came from, and names no person.
    db
      .prepare(
        `UPDATE task_exits SET subject = NULL, reason = NULL, facts = NULL
         WHERE task_group IN ('unanswered_chat', 'lead_chat')
           AND subject_id IN (SELECT id FROM conversations WHERE person_id = ?1)`,
      )
      .bind(personId),
    db
      .prepare(
        `UPDATE chat_messages SET text = NULL, menu = NULL, buttons = NULL
         WHERE conversation_id IN (SELECT id FROM conversations WHERE person_id = ?1)`,
      )
      .bind(personId),
    db
      .prepare(
        `UPDATE conversations SET mobile_e164 = ${goneNumberSql("erased")}, instagram_name = NULL, language = NULL,
           menu_sent = NULL, asked_for_person_at = NULL, state = 'closed', closed_at = COALESCE(closed_at, ?2)
         WHERE person_id = ?1`,
      )
      .bind(personId, at),
    // Nobody looks after an erased record, so it counts towards no one's clients (docs/decisions/0131-care-people.md).
    db.prepare("DELETE FROM care_owners WHERE person_id = ?1").bind(personId),
    // Nor does anyone follow them up, and what was said as they were goes (docs/decisions/0413-leads-for-growth.md).
    db.prepare("DELETE FROM lead_owners WHERE person_id = ?1").bind(personId),
    db.prepare("DELETE FROM lead_contacts WHERE person_id = ?1").bind(personId),
    db.prepare("DELETE FROM lead_follow_ups WHERE person_id = ?1").bind(personId),
    // Nothing goes to an erased record's CRM lead but its erasure (docs/decisions/0203-a-vendor-down-is-held-off.md).
    db.prepare("DELETE FROM crm_contact_updates WHERE person_id = ?1").bind(personId),
    // Nothing more of theirs goes to PostHog, which is told to forget them (docs/posthog/DESIGN.md).
    db.prepare("DELETE FROM usage_events WHERE person_id = ?1").bind(personId),
    db.prepare("DELETE FROM usage_cohort_members WHERE person_id = ?1").bind(personId),
    db.prepare("DELETE FROM cohort_sends WHERE person_id = ?1").bind(personId),
    // Nor does any flow of messages go on (docs/decisions/0439-the-flow-engine.md): each message lets go of its run first.
    letGoOfRuns(db, personId),
    // The calls go with what was said on them and of them; the weeks keep their count, with nobody behind it.
    db.prepare("DELETE FROM call_reviews WHERE person_id = ?1").bind(personId),
    // With what they were told on them, found by the calls while they are still here and still have their numbers.
    db
      .prepare(
        `DELETE FROM late_yeses WHERE call_id IN (SELECT id FROM calls WHERE person_id = ?1
           UNION ALL SELECT id FROM calls_to_us WHERE ${FROM_ONE_GIVEN_UP}
           UNION ALL SELECT id FROM calls_to_us WHERE ${FROM_ONE_OF_THEIRS})`,
      )
      .bind(personId),
    db.prepare("DELETE FROM calls WHERE person_id = ?1").bind(personId),
    // One they are making to us now is taken as read, so that nothing of it is kept once it is over.
    db
      .prepare(
        `UPDATE calls_to_us SET settled_at = ?2, mobile_e164 = NULL, let_go_by = NULL, ask_at = NULL, maybe_erased = 0,
           no_messages_at = NULL
         WHERE ${FROM_ONE_GIVEN_UP}`,
      )
      .bind(personId, at),
    db
      .prepare(
        `UPDATE calls_to_us SET settled_at = ?2, mobile_e164 = NULL, let_go_by = NULL, ask_at = NULL, maybe_erased = 0,
           no_messages_at = NULL
         WHERE ${FROM_ONE_OF_THEIRS}`,
      )
      .bind(personId, at),
    // One whose number is not known yet may be theirs, so it makes nobody new once it is read.
    db.prepare("UPDATE calls_to_us SET maybe_erased = 1 WHERE ask_at IS NOT NULL AND mobile_e164 IS NULL"),
    db.prepare("DELETE FROM call_stops WHERE person_id = ?1").bind(personId),
    db.prepare("DELETE FROM call_asks WHERE person_id = ?1").bind(personId),
    db
      .prepare("DELETE FROM flow_steps_done WHERE run_id IN (SELECT id FROM flow_runs WHERE person_id = ?1)")
      .bind(personId),
    db.prepare("DELETE FROM flow_runs WHERE person_id = ?1").bind(personId),
    db.prepare("DELETE FROM flow_events WHERE person_id = ?1").bind(personId),
    // Their payment links no longer open from our address (docs/decisions/0300-payment-links-on-whatsapp.md).
    db.prepare("DELETE FROM pay_links WHERE person_id = ?1").bind(personId),
    // Care's words to the city team about them (docs/decisions/0135-city-matters.md).
    db.prepare("UPDATE city_matters SET note = NULL WHERE person_id = ?1").bind(personId),
    db.prepare("UPDATE remedies SET note = NULL WHERE person_id = ?1").bind(personId),
    // Staff's notes on them, every one at once, so a note that replaced another goes with it.
    db.prepare("DELETE FROM staff_notes WHERE person_id = ?1").bind(personId),
    // Tasks ops wrote about them, whose words may name them (docs/decisions/0302-tasks-written-by-hand.md).
    db.prepare("DELETE FROM staff_tasks WHERE person_id = ?1").bind(personId),
    // The alerts on them and the notes left for their next technician (docs/decisions/0242-client-record.md).
    db.prepare("DELETE FROM client_alerts WHERE person_id = ?1").bind(personId),
    db.prepare("DELETE FROM handoff_notes WHERE person_id = ?1").bind(personId),
  ];
}

/**
 * The app's own personal data (docs/decisions/0049-dpdp.md): where they live, the numbers they changed
 * between, and the words of any grievance. Visits, payments and credits stay, as records. An address a
 * technician's check-in was measured against is blanked to its city and pincode rather than deleted: the
 * check-in points at it, and stays as the evidence ops rule a no-show on.
 */
function appPersonalData(db: D1Database, personId: string): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `UPDATE addresses SET line1 = 'Erased', line2 = NULL, locality = 'Erased', access_notes = NULL, lat = NULL,
         lng = NULL, geocoded_at = NULL, building = NULL, flat = NULL, floor = NULL, tower = NULL, landmark = NULL,
         place_id = NULL, geocode_source = NULL, given_to_staff = NULL
       WHERE person_id = ?1 AND ${MEASURED_AGAINST}`,
      )
      .bind(personId),
    db.prepare(`DELETE FROM addresses WHERE person_id = ?1 AND NOT ${MEASURED_AGAINST}`).bind(personId),
    db
      .prepare(
        `DELETE FROM otp_challenges WHERE number_change_id IN (
           SELECT id FROM number_change_requests WHERE person_id IN ${THEIR_RECORDS})`,
      )
      .bind(personId),
    db.prepare(`DELETE FROM number_change_requests WHERE person_id IN ${THEIR_RECORDS}`).bind(personId),
    db.prepare("UPDATE grievances SET text = 'Erased', response = NULL WHERE person_id = ?1").bind(personId),
    // How they reached us, where they are, and how much hair they had lost; the lead stays, as the record of a booking.
    db
      .prepare(
        `UPDATE leads SET loss_extent = NULL, utm_source = NULL, utm_medium = NULL, utm_campaign = NULL,
         utm_content = NULL, gclid = NULL, fbclid = NULL, referrer = NULL, landing_path = NULL, pincode = NULL
       WHERE person_id = ?1`,
      )
      .bind(personId),
    // What each touch carried goes, and their browser is theirs no more; each touch and its channel stay, as figures
    // (docs/decisions/0288-attribution-and-conversions.md). A chat a number of theirs sent before it was theirs is made
    // theirs first, while their number is still held.
    db
      .prepare(
        `UPDATE touches SET person_id = ?1, mobile_e164 = NULL
         WHERE person_id IS NULL AND mobile_e164 IN ${THEIR_NUMBERS}`,
      )
      .bind(personId),
    db
      .prepare(
        `UPDATE touches SET mobile_e164 = NULL, utm_source = NULL, utm_medium = NULL, utm_campaign = NULL, utm_content = NULL, utm_term = NULL, gclid = NULL, gbraid = NULL, wbraid = NULL, fbclid = NULL, fbc = NULL, fbp = NULL, ctwa_clid = NULL, ad_source_id = NULL, ad_source_url = NULL, referrer = NULL, landing_path = NULL, invite_code = NULL, user_agent = NULL, client_ip = NULL, visitor_id = NULL
       WHERE person_id = ?1`,
      )
      .bind(personId),
    db.prepare("UPDATE visitors SET person_id = NULL WHERE person_id = ?1").bind(personId),
    // What PostHog was told of them holds their name and number; the key waits until it is told to forget them.
    db.prepare("UPDATE usage_keys SET facts_sent = NULL WHERE person_id = ?1").bind(personId),
    db
      .prepare(
        `UPDATE person_attribution SET heard_from_other = NULL, lost_objection = NULL, lost_try_on = NULL
         WHERE person_id = ?1`,
      )
      .bind(personId),
    // Off Google's and Meta's lists of our clients: the hash each holds stays until it is taken off, then goes.
    audienceLeaveStatement(db, personId, "erased"),
  ];
}

/**
 * Ops' own words about the person, kept with a decision (docs/decisions/0072-ops-clients-and-queues.md): the review
 * of a grant they were either side of, why ops attached an invite they were either side of (ADR 0089), the ruling on
 * a visit of theirs they were not home for and on their dispute of its charge (ADR 0096), why ops closed a visit
 * of theirs left partly done without a follow-up (ADR 0092), why ops cancelled a visit of theirs or closed one by
 * hand, and why ops moved one onto a blacked-out day. The decisions themselves stay, as records.
 */
function opsWordsAbout(db: D1Database, personId: string): D1PreparedStatement[] {
  return [
    // Ops' note on a custom order made for them, and its payment link's address (docs/decisions/0174-custom-orders.md).
    db.prepare("UPDATE custom_orders SET note = NULL, short_url = NULL WHERE person_id = ?1").bind(personId),
    // An advance link's address (docs/decisions/0432-an-advance-on-the-fit.md).
    db.prepare("UPDATE advance_links SET short_url = NULL WHERE person_id = ?1").bind(personId),
    db
      .prepare(
        `UPDATE referral_attributions SET review_reason = NULL, attach_reason = NULL
         WHERE referred_person_id IN ${THEIR_RECORDS} OR code IN (SELECT code FROM referral_codes WHERE person_id = ?1)`,
      )
      .bind(personId),
    // Found through the check-in, which each case is keyed on, so the lookup is indexed.
    db
      .prepare(
        `UPDATE no_show_cases SET decision_reason = NULL
         WHERE checkin_id IN (
           SELECT c.id FROM checkins c JOIN appointments a ON a.id = c.appointment_id WHERE a.person_id = ?1)`,
      )
      .bind(personId),
    db.prepare("UPDATE no_show_disputes SET ruling_reason = NULL WHERE person_id = ?1").bind(personId),
    // Found through the visit, which each is keyed on, so the lookups are indexed.
    db
      .prepare(
        `DELETE FROM step_send_backs
         WHERE appointment_id IN (SELECT id FROM appointments WHERE person_id = ?1)`,
      )
      .bind(personId),
    // The client's words on a fit's sign-off, and the technician's why it was declined: that it was signed stays.
    db
      .prepare(
        `UPDATE fit_sign_offs SET flag_text = NULL, declined_reason = CASE WHEN state = 'declined' THEN '' END
         WHERE appointment_id IN (SELECT id FROM appointments WHERE person_id = ?1)`,
      )
      .bind(personId),
    db
      .prepare(
        `UPDATE visit_changes SET cancel_reason = NULL
         WHERE appointment_id IN (SELECT id FROM appointments WHERE person_id = ?1)`,
      )
      .bind(personId),
    db
      .prepare(
        `UPDATE visit_outcomes SET close_reason = NULL
         WHERE appointment_id IN (SELECT id FROM appointments WHERE person_id = ?1)`,
      )
      .bind(personId),
    db
      .prepare(
        `UPDATE task_closures SET reason = NULL
         WHERE (task_group IN ('partial_visit', 'consumables_short', 'fit_unsigned', 'low_rating', 'at_risk_client')
                AND subject_id IN (SELECT id FROM appointments WHERE person_id = ?1))
            OR (task_group = 'patch_ending' AND subject_id IN (SELECT id FROM current_patches WHERE person_id = ?1))
            OR (task_group = 'city_matter' AND subject_id IN (SELECT id FROM city_matters WHERE person_id = ?1))
            OR (task_group = 'fit_guarantee_claim' AND subject_id IN (SELECT id FROM client_reports WHERE person_id = ?1))
            OR (task_group = 'made_to_order_ask' AND subject_id IN (SELECT id FROM made_to_order_asks WHERE person_id = ?1))
            OR (task_group = 'payment_to_refund' AND subject_id IN (SELECT id FROM payments WHERE person_id = ?1))
            OR (task_group = 'message_undelivered' AND EXISTS (
                  SELECT 1 FROM outbound_messages m WHERE m.id = task_closures.subject_id AND m.person_id = ?1))`,
      )
      .bind(personId),
    db.prepare("UPDATE task_exits SET subject = NULL, reason = NULL, facts = NULL WHERE person_id = ?1").bind(personId),
    // What they wear (docs/decisions/0407-the-patch-they-wear.md), once the words its calls were closed with are gone.
    db.prepare("DELETE FROM current_patches WHERE person_id = ?1").bind(personId),
    db
      .prepare(
        `UPDATE dispatch_moves SET blackout_reason = NULL
         WHERE appointment_id IN (SELECT id FROM appointments WHERE person_id = ?1)`,
      )
      .bind(personId),
  ];
}
