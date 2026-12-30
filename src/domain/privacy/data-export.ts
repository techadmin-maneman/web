// Everything held about a client, for their data export: the right of access. The route audits the export before
// this reads anything, so an export the log could not record is never given.
//
// Each part gives its columns as stored. What a part leaves out of its table, and why, is in
// src/policy/personal-data.ts; the readable copy (src/domain/privacy/my-data-page.ts) labels each column and writes its time
// in India.

import { leadGroupNameSql } from "../../policy/lead-groups.ts";
import { numbersOfSql, recordsOfSql } from "../../lib/second-numbers.ts";
import { WORTH_BEFORE_GST } from "../attribution/conversion-upkeep.ts";
import { askedSql } from "../calls/calls.ts";
import { archivedMessages } from "../care/chat-archive.ts";
import { exportedProfiles } from "../clients/hair-profiles.ts";
import { allViews } from "../field/photo-views.ts";

/** The hair system a fit or replacement was for, by the name the client was sold it under; none for other visits. */
const HAIR_SYSTEM = (row: string) =>
  `SELECT s.name FROM services s WHERE s.kind = ${row}.type AND s.tier = ${row}.tier
     AND ${row}.type IN ('first_fit', 'replacement')`;

/** Their own record and each merged into it, which keeps what only it did (docs/decisions/0397-merging-two-clients.md). */
const THEIR_RECORDS = recordsOfSql("?1");

/** Each part of the export one query reads, by its key in the file. */
export const EXPORT_QUERIES = {
  person: `SELECT name, mobile_e164 AS mobile, email, contactable, pincode, said_city, birth_year, service_every_days,
    created_at,
    (SELECT s.name FROM services s WHERE s.kind = 'first_fit' AND s.tier = people.package) AS package_name
    FROM people WHERE id = ?1`,
  // The numbers they write and call from beside the one they sign in with.
  second_numbers: `SELECT mobile_e164 AS mobile, added_at, number_wrong_at FROM second_numbers WHERE person_id = ?1
    ORDER BY added_at, mobile_e164`,
  // Whether they gave it to us on the phone, never which member of staff took it down.
  addresses: `SELECT flat, floor, tower, building, line1, line2, landmark, locality, city, pincode, access_notes, lat, lng,
      given_to_staff IS NOT NULL AS given_on_the_phone, created_at, replaced_at
    FROM addresses WHERE person_id = ?1 ORDER BY created_at`,
  consents: `SELECT purpose, granted, notice_version, source, created_at FROM consents WHERE person_id = ?1
    ORDER BY created_at, rowid`,
  usage_choices: `SELECT measured, source, created_at FROM usage_choices WHERE person_id = ?1 ORDER BY created_at, rowid`,
  usage_keys: `SELECT usage_key, created_at, forgotten_at FROM usage_keys WHERE person_id IN ${THEIR_RECORDS}
    ORDER BY created_at`,
  usage_cohort_members: `SELECT c.name, m.joined_at, m.left_at FROM usage_cohort_members m
    JOIN usage_cohorts c ON c.posthog_id = m.cohort_id WHERE m.person_id = ?1 ORDER BY m.joined_at`,
  // Sent only once its message left: one stopped on its way was written, never sent.
  cohort_sends: `SELECT COALESCE(c.name, ${leadGroupNameSql("s.lead_group")}) AS name, s.template, s.created_at, m.sent_at
    FROM cohort_sends s LEFT JOIN usage_cohorts c ON c.posthog_id = s.cohort_id
    LEFT JOIN outbound_messages m ON m.subject_id = s.id AND m.kind = 'cohort_message'
    WHERE s.person_id = ?1 ORDER BY s.created_at`,
  usage_events: `SELECT event, occurred_at, by_link, state, sent_at, created_at FROM usage_events WHERE person_id = ?1
    ORDER BY occurred_at`,
  current_patches: `SELECT brand, kind, fitted_month, ends_month, last_service_date, calls_stopped_at, recorded_at, answered_at,
    replaced_at FROM current_patches
    WHERE person_id = ?1 ORDER BY recorded_at, rowid`,
  own_patch_acceptances: `SELECT accepted_at, terms_version, asked_at, asks FROM own_patch_acceptances
    WHERE person_id = ?1`,
  terms_acceptances: `SELECT terms_version, privacy_version, source, created_at FROM terms_acceptances WHERE person_id = ?1
    ORDER BY created_at, rowid`,
  visits: `SELECT a.type, (${HAIR_SYSTEM("a")}) AS hair_system, a.window_start, a.window_end, a.status, a.one_visit,
      a.asked_window,
      CASE WHEN a.technician_draft = 1 THEN NULL ELSE t.name END AS technician, a.service_city, a.service_pincode,
      a.client_note, a.client_note_at
    FROM appointments a LEFT JOIN technicians t ON t.id = a.technician_id
    WHERE a.person_id = ?1 AND a.deleted_at IS NULL ORDER BY a.window_start`,
  visit_changes: `SELECT kind, was_start, now_start, notice, ops_terms, refund_amount, kept_amount, created_at
    FROM visit_changes WHERE person_id = ?1 ORDER BY created_at`,
  // Their demos made a service of their own hair patch, and the price they agreed to
  // (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).
  changed_demos: `SELECT a.window_start AS visit, c.changed_at, c.minutes, c.amount, c.amount_ex_gst, c.gst_percent,
      c.agreed_at
    FROM changed_demos c JOIN appointments a ON a.id = c.appointment_id
    WHERE a.person_id = ?1 ORDER BY c.changed_at`,
  // The add-ons on their visits, such as dye: the price, when they agreed to it and when it was taken off
  // (docs/decisions/0431-add-ons.md).
  visit_add_ons: `SELECT a.window_start AS visit, o.name, v.amount, v.agreed_at, v.removed_at
    FROM appointment_add_ons v JOIN appointments a ON a.id = v.appointment_id JOIN add_ons o ON o.code = v.add_on
    WHERE a.person_id = ?1 AND a.deleted_at IS NULL ORDER BY a.window_start, v.added_at`,
  bookings_started: `SELECT reference, h.type, (${HAIR_SYSTEM("h")}) AS hair_system, minutes, date, window_label, starts_at, pincode, move_kind, one_visit, amount,
      use_credit, pay_by_link, pay_at_visit, change_notice_hours, late_change_charge, no_show_charge, consents_shown, state,
      auto_refund_reason, booked_from, created_at, confirmed_at
    FROM slot_holds h WHERE person_id = ?1 ORDER BY created_at`,
  hair_systems: `SELECT piece_code, base, fitted_at, replacement_due_at, failed_at, failure_reason, replaced_at FROM pieces
    WHERE person_id = ?1 AND deleted_at IS NULL ORDER BY fitted_at`,
  payments: `SELECT reference, kind, amount, amount_ex_gst, gst_percent, method, card_network, status, refunded_amount,
      created_at, captured_at
    FROM payments WHERE person_id = ?1 ORDER BY created_at`,
  refunds: `SELECT p.reference AS payment, r.amount, r.status, r.created_at, r.processed_at FROM refunds r
    JOIN payments p ON p.id = r.payment_id WHERE p.person_id = ?1 ORDER BY r.created_at`,
  // Who entered a code is a role, never which member of staff.
  discount_codes: `SELECT c.code, u.amount_off, u.given_by, u.created_at, u.removed_at, u.removed_by
    FROM discount_code_uses u JOIN discount_codes c ON c.id = u.code_id WHERE u.person_id = ?1 ORDER BY u.created_at`,
  credits: `SELECT kind, visits, expires_at, created_at FROM credit_ledger WHERE person_id IN ${THEIR_RECORDS}
    ORDER BY created_at`,
  // Their chats with the Care team, when each thread began, ended and last moved, and when our replies reached them and
  // were read; never staff's notes. A thread from a number of theirs not yet linked to them, begun before they were a
  // client, is theirs too.
  chats: `SELECT c.created_at AS thread, c.instagram_name, c.last_message_at, c.closed_at, c.close_reason, m.direction, m.text, m.sent_at,
      m.delivered_at, m.read_at
    FROM conversations c LEFT JOIN chat_messages m ON m.conversation_id = c.id AND m.direction <> 'note'
    WHERE (c.person_id = ?1
      OR (c.person_id IS NULL AND c.mobile_e164 IN ${numbersOfSql("?1")}))
      -- One kept for our automatic messages alone, which are under messages, has nothing of its own.
      AND (m.id IS NOT NULL OR c.last_inbound_at IS NOT NULL OR c.archive_key IS NOT NULL)
    ORDER BY m.sent_at`,
  // By the first name clients know them by, as the app says it; the team where they have none yet.
  care_person: `SELECT COALESCE(n.name, 'care_team') AS care_person, o.since FROM care_owners o
    LEFT JOIN care_names n ON n.email = o.email WHERE o.person_id = ?1`,
  // Each time we were in touch, as a lead or a client, and what came of it; never the note staff kept, nor who they were.
  lead_contacts: "SELECT way, outcome, at FROM lead_contacts WHERE person_id = ?1 ORDER BY at",
  lead_follow_ups: "SELECT at, set_at, lost_reason, lost_objection FROM lead_follow_ups WHERE person_id = ?1",
  lead_owners: "SELECT since FROM lead_owners WHERE person_id = ?1 AND email IS NOT NULL",
  // That Care sent something to their city, and when; never Care's note.
  city_matters: "SELECT city, raised_at FROM city_matters WHERE person_id = ?1 ORDER BY raised_at",
  // Each hair system made for them, its spec, price and payment; never what the supplier charges us.
  custom_orders: `SELECT number, product,
      (SELECT s.name FROM services s WHERE s.kind = 'first_fit' AND s.tier = custom_orders.product) AS product_name,
      base_width_in, base_length_in, colour, grey_percent, density_percent, wave,
    amount, promised_on, state, short_url, link_sent_at, paid_at, refund_reason, refunded_at, raised_at, updated_at
    FROM custom_orders
    WHERE person_id = ?1 ORDER BY raised_at, rowid`,
  // Each advance on a fit we asked of them, its hair system, share and link.
  advance_links: `SELECT (SELECT s.name FROM services s WHERE s.kind = 'first_fit' AND s.tier = advance_links.tier) AS product_name,
      price, share_percent, amount, short_url, sent_at, closes_at, paid_at, created_at
    FROM advance_links WHERE person_id = ?1 ORDER BY created_at, rowid`,
  // Each payment link sent to them on WhatsApp: Razorpay's address, what it was for and until when; never the token.
  pay_links: `SELECT url, amount, what, open_until, made_at FROM pay_links WHERE person_id = ?1 ORDER BY made_at`,
  // Free visits Care gave them, and why; never Care's note.
  remedies: `SELECT visits, reason, state, given_at, decided_at FROM remedies WHERE person_id = ?1
    ORDER BY given_at`,
  // In the client's words, and how ops ruled; never ops' own note on it.
  no_show_disputes: `SELECT a.window_start AS visit, d.reason, d.created_at, d.ruling, d.ruled_at FROM no_show_disputes d
    JOIN no_show_cases n ON n.id = d.case_id JOIN appointments a ON a.id = n.appointment_id
    WHERE d.person_id = ?1 ORDER BY d.created_at`,
  // Their fits' sign-offs: their own answer and words; the technician's why they did not sign is for Care alone.
  // The issues they reported from the app (docs/decisions/0259-the-issue-log.md).
  client_reports: `SELECT number, category, text, created_at, closed_at, sorted_at, reopened_at
    FROM client_reports WHERE person_id = ?1 ORDER BY created_at`,
  // Their asks for a hair system made to their size (docs/decisions/0253-replacement-when-due-and-change-of-hair-system.md).
  made_to_order_asks: `SELECT kind, tier, requested_at FROM made_to_order_asks WHERE person_id = ?1 ORDER BY requested_at`,
  // Their stars for their visits (docs/decisions/0260-ratings.md).
  visit_ratings: `SELECT a.window_start AS visit, r.stars, r.created_at
    FROM visit_ratings r JOIN appointments a ON a.id = r.appointment_id
    WHERE r.person_id = ?1 ORDER BY r.created_at`,
  fit_sign_offs: `SELECT a.window_start AS visit, s.state, json_extract(s.checks, '$.hairline') AS hairline,
      json_extract(s.checks, '$.blend') AS blend, json_extract(s.checks, '$.secure') AS secure, s.flag_text,
      s.signed_at
    FROM appointments a JOIN fit_sign_offs s ON s.appointment_id = a.id
    WHERE a.person_id = ?1 ORDER BY a.window_start`,
  referral: "SELECT code, card_state, opens, created_at FROM referral_codes WHERE person_id = ?1",
  referred_by: `SELECT code, via, first_touch_at, pincode, friend_first_name, told_notice, grant_state, friend_visits,
      credit_valid_days, created_at
    FROM referral_attributions WHERE referred_person_id IN ${THEIR_RECORDS} ORDER BY created_at`,
  // The partner by name; what the partner earns is between us and them.
  recommended_by: `SELECT c.name AS partner, r.via, r.first_touch_at, r.pincode, r.grant_state, r.friend_visits,
      r.valid_days, r.granted_at, r.clawed_back_at, r.created_at
    FROM channel_attributions r JOIN referral_channels c ON c.id = r.channel_id
    WHERE r.referred_person_id IN ${THEIR_RECORDS} ORDER BY r.created_at`,
  consultation_requests: `SELECT pincode, requested_date, requested_window, one_visit, referral_code, discount_code,
      booked, created_at
    FROM consultation_requests WHERE person_id = ?1 ORDER BY created_at`,
  first_fit_requests: "SELECT preferred_window, created_at FROM first_fit_requests WHERE person_id = ?1",
  // Neither was asked of someone whose city staff set: what they agreed to is among their consents.
  waitlist: `SELECT w.pincode, w.city, w.referral_code, asked.contact_consent_at, asked.launch_alert, w.alerted_at,
      w.created_at
    FROM waitlist_entries w LEFT JOIN waitlist_entries asked ON asked.id = w.id AND asked.pincode IS NOT NULL
    WHERE w.person_id = ?1 ORDER BY w.created_at`,
  leads: `SELECT source, city, loss_extent, first_choice_window, proposed_visit_date, referrer, landing_path, utm_source,
      utm_medium, utm_campaign, utm_content, gclid, fbclid, found_us, created_at, number_proved_at, pincode, pincode_at
    FROM leads WHERE person_id = ?1 ORDER BY created_at`,
  // How each visit, chat and call reached us, how they found us, and what Google and Meta were told
  // (docs/decisions/0288-attribution-and-conversions.md).
  touches: `SELECT at, via, channel, mobile_e164, utm_source, utm_medium, utm_campaign, utm_content, utm_term, gclid, gbraid, wbraid,
      fbclid, fbc, fbp, ctwa_clid, ad_source_id, ad_source_url, referrer, landing_path, invite_code, code_kind,
      declared_channel, declared_by, ad_consent, ad_notice, user_agent, client_ip, visitor_id,
      on_screen
    FROM touches WHERE person_id = ?1 ORDER BY at`,
  attribution: `SELECT attributed_channel, last_touch_channel, settled_at, heard_from, heard_from_other, heard_from_at,
      sharing_stopped_at, lost_reason, lost_objection, lost_at, lost_try_on, lost_no_contact,
      calls_stopped_at, number_wrong_at, tagged_channel,
      (SELECT l.utm_campaign FROM campaign_links l WHERE l.id = tagged_link_id) AS tagged_campaign, tagged_at
    FROM person_attribution WHERE person_id = ?1`,
  ad_sends: `SELECT c.event, c.occurred_at, ${WORTH_BEFORE_GST} AS value_paise, c.attributed_channel,
      c.last_touch_channel, c.source_url, c.meta_state, c.meta_sent_at, c.google_state, c.google_sent_at, c.created_at
    FROM conversions c WHERE c.person_id = ?1 ORDER BY c.occurred_at`,
  // What Meta and GA4 were told for our retargeting audiences (docs/decisions/0362-tryon-look-shared.md).
  retargeting: `SELECT signal, occurred_at, meta_state, meta_sent_at, ga4_state, ga4_sent_at, created_at
    FROM retarget_signals WHERE person_id = ?1 ORDER BY occurred_at`,
  // The lists of our clients Google and Meta keep for us (docs/decisions/0355-converted-clients-audiences.md).
  audiences: `SELECT platform, state, added_at, removed_at, created_at FROM audience_members
    WHERE person_id IN ${THEIR_RECORDS}
    ORDER BY platform`,
  browsers: "SELECT ref, created_at, seen_at, declined_at FROM visitors WHERE person_id = ?1 ORDER BY created_at",
  try_ons: `SELECT stage, preset, hair_color, state, photo_consent_version, photo_consent_at, kept_at, upload_deleted_at,
      look_shown_at, ga_client_id, ga_session_id, gate_notice, ad_consent, created_at
    FROM tryon_jobs WHERE person_id = ?1 ORDER BY created_at`,
  // What was sent and when, in the words it went in since they are kept.
  messages: `SELECT kind, text, state, created_at, sent_at, delivered_at, read_at FROM outbound_messages WHERE person_id = ?1
    ORDER BY created_at`,
  flow_runs: `SELECT f.name, r.started_at, r.ended_at, r.outcome FROM flow_runs r JOIN flows f ON f.id = r.flow_id
    WHERE r.person_id = ?1 ORDER BY r.started_at, r.id`,
  // A message's step is settled as it is queued, so what became of it is the message's own word. A step that wrote none,
  // as one like it had gone already, did nothing and is left out, as is when they came to a wait.
  flow_steps: `SELECT f.name, s.kind, m.kind AS message,
      COALESCE(m.state, s.result) AS result, s.at
    FROM flow_runs r JOIN flows f ON f.id = r.flow_id JOIN flow_steps_done s ON s.run_id = r.id
      LEFT JOIN outbound_messages m ON m.id = s.made_id
    WHERE r.person_id = ?1 AND s.kind <> 'wait' AND (s.kind <> 'message' OR m.id IS NOT NULL) ORDER BY s.at, s.run_id, s.step`,
  calls: `SELECT COALESCE(f.name, 'Your call to us') AS name, c.state, c.placed_at, c.ended_at, c.tries, c.seconds, c.result, c.note, c.answers, c.transcript,
      c.scored, c.scored -> '$.broken' AS broken, c.score_now
    FROM calls c LEFT JOIN flows f ON f.id = c.flow_id WHERE c.person_id = ?1 ORDER BY c.created_at, c.id`,
  call_reviews: "SELECT at, what, said, score FROM call_reviews WHERE person_id = ?1 ORDER BY at, id",
  call_stops: "SELECT source, at FROM call_stops WHERE person_id = ?1 ORDER BY at, id",
  call_asks: `SELECT f.name, a.asked_at, a.outcome, a.ended_at FROM call_asks a JOIN flows f ON f.id = a.flow_id
    WHERE a.person_id = ?1 ORDER BY a.asked_at, a.id`,
  grievances:
    "SELECT text, state, response, resolved_at, created_at FROM grievances WHERE person_id = ?1 ORDER BY created_at",
  number_changes: `SELECT new_mobile_e164, replaced_mobile_e164, state, old_verified_at, new_verified_at, decided_at, reason,
      created_at
    FROM number_change_requests WHERE person_id IN ${THEIR_RECORDS} ORDER BY created_at`,
  deletion_requests: `SELECT state, decided_at, reason, created_at FROM deletion_requests WHERE person_id = ?1
    ORDER BY created_at`,
  sessions: `SELECT device_label, created_at, last_seen_at, expires_at, revoked_at FROM sessions
    WHERE subject_kind = 'client' AND subject_id IN ${THEIR_RECORDS} ORDER BY created_at`,
} as const;

/** The answers and the words of each call in `calls`, in its order, as their person reads them. */
const CALLS_IN_WORDS = `SELECT
    (SELECT group_concat((a.value ->> '$.name') || ': ' || CASE g.type WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' ELSE g.value END, char(10))
      FROM json_each(${askedSql("c")}) a CROSS JOIN json_each(c.answers) g ON g.key = a.value ->> '$.key') AS answers,
    (SELECT group_concat(IIF(t.value ->> '$.who' = 'assistant', 'Assistant: ', 'You: ') || (t.value ->> '$.said'), char(10))
      FROM json_each(c.transcript) t) AS transcript,
    (SELECT group_concat((q.value ->> '$.question') || ' ' || CASE l.value ->> '$.answer' WHEN 'yes' THEN 'Yes' WHEN 'partly' THEN 'Partly'
        WHEN 'no' THEN 'No' ELSE 'Not known' END || COALESCE('. ' || (l.value ->> '$.why'), ''), char(10))
      FROM json_each(c.scored, '$.lines') l JOIN call_kind_versions k ON k.kind_id = c.kind_id AND k.version = c.kind_version
        JOIN json_each(k.shape, '$.scorecard') q ON q.value ->> '$.key' = l.value ->> '$.key') AS scored,
    (SELECT group_concat(n.value || COALESCE('. ' || (b.value ->> '$.why'), ''), char(10))
      FROM json_each(c.scored, '$.broken') b JOIN call_kind_versions k ON k.kind_id = c.kind_id AND k.version = c.kind_version
        JOIN json_each(k.shape, '$.never') n ON n.key = b.value ->> '$.rule') AS broken
  FROM calls c WHERE c.person_id = ?1 ORDER BY c.created_at, c.id`;

type ExportQuery = keyof typeof EXPORT_QUERIES;

/** The parts that are one row, or nothing; every other query's part is a list. */
const ONE_ROW: readonly ExportQuery[] = ["person", "referral", "attribution"];

export async function readPersonData(
  db: D1Database,
  archive: R2Bucket,
  personId: string,
): Promise<Record<string, unknown>> {
  const queries = Object.keys(EXPORT_QUERIES) as ExportQuery[];
  const statements = [CALLS_IN_WORDS, ...queries.map((query) => EXPORT_QUERIES[query])];
  const [inWords, ...answers] = await db.batch<Record<string, unknown>>(
    statements.map((sql) => db.prepare(sql).bind(personId)),
  );
  const parts: Record<string, unknown> = {};
  queries.forEach((query, index) => {
    const rows = answers[index]?.results ?? [];
    parts[query] = ONE_ROW.includes(query) ? (rows[0] ?? null) : rows;
  });
  return {
    ...parts,
    calls: (parts.calls as Record<string, unknown>[]).map((call, index) => ({ ...call, ...inWords?.results[index] })),
    chats: await withArchivedChats(db, archive, personId, (parts.chats ?? []) as ChatLine[]),
    photo_views: await allViews(db, personId),
    hair_profile: await exportedProfiles(db, personId),
  };
}

/** A line of their chats, as the export gives it. */
interface ChatLine {
  readonly thread: string;
  /** Their account's name, for a chat on Instagram; null for one on WhatsApp. */
  readonly instagram_name: string | null;
  readonly last_message_at: string;
  readonly closed_at: string | null;
  readonly close_reason: string | null;
  readonly direction: string | null;
  readonly text: string | null;
  readonly sent_at: string | null;
  readonly delivered_at: string | null;
  readonly read_at: string | null;
}

/** Their chats with the messages of each thread quiet a year beside them, from its archive file; never staff's notes. */
async function withArchivedChats(
  db: D1Database,
  archive: R2Bucket,
  personId: string,
  lines: readonly ChatLine[],
): Promise<ChatLine[]> {
  const { results: threads } = await db
    .prepare(
      `SELECT created_at AS thread, instagram_name, last_message_at, closed_at, close_reason, archive_key FROM conversations
       WHERE person_id = ?1 AND archive_key IS NOT NULL`,
    )
    .bind(personId)
    .all<Omit<ChatLine, "direction" | "text" | "sent_at" | "delivered_at" | "read_at"> & { archive_key: string }>();
  if (threads.length === 0) return [...lines];
  const archived: ChatLine[] = [];
  for (const { archive_key: key, ...thread } of threads) {
    for (const message of await archivedMessages(archive, key)) {
      if (message.direction === "note") continue;
      // An archive file keeps no receipts: they leave with the rows (./chat-archive.ts).
      const { direction, text, sent_at } = message;
      archived.push({ ...thread, direction, text, sent_at, delivered_at: null, read_at: null });
    }
  }
  // A thread with nothing left in D1 has its line of no message, which the archive's messages stand in for.
  const said = lines.filter(
    (line) => line.sent_at !== null || !threads.some((thread) => thread.thread === line.thread),
  );
  return [...archived, ...said].sort((one, other) => (one.sent_at ?? "").localeCompare(other.sent_at ?? ""));
}
