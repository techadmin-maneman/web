// What `node scripts/staging/seed-technician-tester.ts --clear` deletes from staging: the test technician, the jobs they
// walked and everything they left, and the invented client, save the rows a hair profile points at, which stay. A row
// goes before the rows it refers to, since D1 keeps foreign keys (test/worker/platform/technician-tester.test.ts).

import { sqlLiteral } from "./sql-literal.ts";

/** Their kit's stock and what they were sent, each place holding what it held before. */
export function clearStock(ids: string): string[] {
  const transfers = `SELECT id FROM stock_transfers WHERE from_place IN (${ids}) OR to_place IN (${ids})`;
  const movements = `SELECT id FROM stock_movements WHERE technician_id IN (${ids})
       OR appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}))
       OR transfer_id IN (SELECT transfer_id FROM stock_movements WHERE technician_id IN (${ids}))
       OR transfer_id IN (${transfers})`;
  return [
    // A job's use and what was used point at its events, and the kit's stock at the technician. A
    // transfer goes with both its rows, so the central store holds what it held before it.
    `DELETE FROM stock_lot_moves WHERE movement_id IN (${movements});`,
    `DELETE FROM stock_movements WHERE id IN (${movements});`,
    // The pieces they have, lost, sent on or have on their way, a tool among them, are back where they were sent from,
    // but for one moved on again since by a movement still kept.
    `UPDATE stock_units SET state = 'held', transfer_id = NULL, missed_at = NULL, place = COALESCE(
       (SELECT t.from_place FROM stock_unit_events e JOIN stock_transfers t ON t.id = e.transfer_id
        WHERE e.unit_id = stock_units.id AND t.to_place IN (${ids}) ORDER BY e.at, e.rowid LIMIT 1), 'central')
     WHERE transfer_id IN (${transfers}) OR state IN ('held', 'missing', 'written_off') AND (
       id IN (SELECT e.unit_id FROM stock_unit_events e WHERE e.transfer_id IN (${transfers}))
       OR COALESCE(place, (SELECT e.place FROM stock_unit_events e WHERE e.unit_id = stock_units.id
            AND e.place IS NOT NULL ORDER BY e.at DESC, e.rowid DESC LIMIT 1)) IN (${ids}))
       AND NOT EXISTS (SELECT 1 FROM stock_movements WHERE id = (SELECT e.movement_id FROM stock_unit_events e
         WHERE e.unit_id = stock_units.id AND e.movement_id IS NOT NULL ORDER BY e.at DESC, e.rowid DESC LIMIT 1));`,
    `DELETE FROM stock_unit_events WHERE place IN (${ids});`,
    `DELETE FROM stock_transfers WHERE id IN (${transfers});`,
    `DELETE FROM kit_deliveries WHERE technician_id IN (${ids}) OR from_place IN (${ids});`,
  ];
}

/** The flows of messages the test clients are in, once no message names one. */
function clearFlows(persons: string): string[] {
  return [
    `UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL WHERE flow_run_id IN
       (SELECT id FROM flow_runs WHERE person_id IN (${persons}));`,
    `DELETE FROM call_reviews WHERE person_id IN (${persons});`,
    `DELETE FROM calls WHERE person_id IN (${persons});`,
    `DELETE FROM call_stops WHERE person_id IN (${persons});`,
    `DELETE FROM call_asks WHERE person_id IN (${persons});`,
    `DELETE FROM flow_steps_done WHERE run_id IN (SELECT id FROM flow_runs WHERE person_id IN (${persons}));`,
    `DELETE FROM flow_runs WHERE person_id IN (${persons});`,
    `DELETE FROM flow_events WHERE person_id IN (${persons});`,
  ];
}

/** Their holds, and what stands on each. */
const holdsGone = (ids: string): string[] => [
  `DELETE FROM slot_hold_add_ons WHERE hold_id IN (SELECT id FROM slot_holds WHERE technician_id IN (${ids}));`,
  `DELETE FROM dropped_orders WHERE hold_id IN (SELECT id FROM slot_holds WHERE technician_id IN (${ids}));`,
  `DELETE FROM slot_holds WHERE technician_id IN (${ids});`,
];

/** The statements that clear these test technicians and their clients, in the order they must run. */
export function clearTester(technicianIds: readonly string[], personIds: readonly string[]): string[] {
  const ids = technicianIds.map(sqlLiteral).join(", ");
  const persons = personIds.map(sqlLiteral).join(", ") || "NULL";
  return [
    ...clearStock(ids),
    `DELETE FROM consumables_used WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // The client's dispute of a no-show's charge points at the case and at the client.
    `DELETE FROM no_show_disputes WHERE case_id IN (SELECT id FROM no_show_cases WHERE appointment_id IN
       (SELECT id FROM appointments WHERE technician_id IN (${ids})));`,
    `DELETE FROM no_show_cases WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // A check-in that passed points at the event it landed as.
    `DELETE FROM checkins WHERE technician_id IN (${ids})
       OR appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    `DELETE FROM job_events WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    `DELETE FROM photos WHERE photo_set_id IN (SELECT id FROM photo_sets WHERE appointment_id IN
       (SELECT id FROM appointments WHERE technician_id IN (${ids})));`,
    `DELETE FROM photo_sets WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    `DELETE FROM outbound_messages WHERE subject_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    ...clearFlows(persons),
    // Written if ops move one of the jobs on the dispatch board while the fixture stands.
    `DELETE FROM dispatch_moves WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    `DELETE FROM visit_changes WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    `DELETE FROM visit_outcomes WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // The client's sign-off of a fit (docs/decisions/0254-client-signs-off-the-fit.md).
    `DELETE FROM fit_sign_offs WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // The patch they wear that we did not supply (docs/decisions/0407-the-patch-they-wear.md).
    `DELETE FROM current_patches WHERE person_id IN (${persons});`,
    // What they accepted of a patch we did not supply (docs/decisions/0406-service-your-own-patch.md).
    `DELETE FROM own_patch_acceptances WHERE person_id IN (${persons});`,
    // A demo changed into that service (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).
    `DELETE FROM changed_demos WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // Add-ons on their visits (docs/decisions/0431-add-ons.md).
    `DELETE FROM appointment_add_ons WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // A client's rating of the visit (docs/decisions/0260-ratings.md).
    `DELETE FROM visit_ratings WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // Where they were on a visit, and any SOS they tried (docs/decisions/0248-safety.md).
    ...["visit_positions", "sos_alerts", "kit_requests", "reschedule_requests"].map(
      (table) => `DELETE FROM ${table} WHERE technician_id IN (${ids});`,
    ),
    // Their alerts, written by the cron and by ops' changes to the jobs (docs/decisions/0250-guides-and-alerts.md).
    `DELETE FROM tech_alerts WHERE technician_id IN (${ids})
       OR appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    `DELETE FROM tech_alert_kinds_off WHERE technician_id IN (${ids});`,
    `DELETE FROM push_subscriptions WHERE device_id IN (SELECT id FROM technician_devices WHERE technician_id IN (${ids}));`,
    // The invented clients' reports from the app and their photographs, which name the jobs: all of them, before the
    // jobs (docs/decisions/0259-the-issue-log.md).
    `DELETE FROM client_report_photos WHERE report_id IN (SELECT id FROM client_reports WHERE person_id IN (${persons}));`,
    `DELETE FROM client_reports WHERE person_id IN (${persons});`,
    // What we owe back for the jobs, which names them (docs/decisions/0100-a-refund-is-made-once.md).
    `DELETE FROM refunds_owed WHERE appointment_id IN (SELECT id FROM appointments WHERE technician_id IN (${ids}));`,
    // A hair profile is never deleted (migration 0064), so a job one was taken at, the invented client it is of and
    // the technician who took it stay, the technician made inactive so nothing books or dispatches them; the rest of
    // what they left goes.
    `DELETE FROM appointments WHERE technician_id IN (${ids})
       AND id NOT IN (SELECT appointment_id FROM hair_profiles WHERE appointment_id IS NOT NULL);`,
    `DELETE FROM addresses WHERE person_id IN (${persons});`,
    // Their clients' alerts in the app, written beside the jobs' messages (docs/decisions/0255-client-alerts-and-push.md).
    `DELETE FROM client_app_alerts WHERE person_id IN (${persons})
       AND person_id NOT IN (SELECT person_id FROM hair_profiles)
       AND person_id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL);`,
    // The Care chat a report or a message from the app opened, on the same terms as the client. Its photographs are left
    // with no message, which the cron deletes with their files (docs/decisions/0410-photos-in-the-chat.md).
    `UPDATE chat_photos SET message_id = NULL WHERE conversation_id IN (SELECT id FROM conversations
       WHERE person_id IN (${persons}) AND person_id NOT IN (SELECT person_id FROM hair_profiles)
         AND person_id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL));`,
    `DELETE FROM chat_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE person_id IN (${persons})
       AND person_id NOT IN (SELECT person_id FROM hair_profiles)
       AND person_id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL));`,
    `DELETE FROM conversations WHERE person_id IN (${persons})
       AND person_id NOT IN (SELECT person_id FROM hair_profiles)
       AND person_id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL);`,
    `DELETE FROM care_owners WHERE person_id IN (${persons})
       AND person_id NOT IN (SELECT person_id FROM hair_profiles)
       AND person_id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL);`,
    // What Growth kept as they followed them up (docs/decisions/0413-leads-for-growth.md).
    ...["lead_owners", "lead_contacts", "lead_follow_ups"].map(
      (table) => `DELETE FROM ${table} WHERE person_id IN (${persons})
       AND person_id NOT IN (SELECT person_id FROM hair_profiles)
       AND person_id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL);`,
    ),
    // What PostHog was to hear of them (src/domain/attribution/usage-events.ts), on the same terms.
    `DELETE FROM usage_events WHERE person_id IN (${persons})
       AND person_id NOT IN (SELECT person_id FROM hair_profiles)
       AND person_id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL);`,
    `DELETE FROM people WHERE id IN (${persons})
       AND id NOT IN (SELECT person_id FROM hair_profiles)
       AND id NOT IN (SELECT person_id FROM appointments WHERE person_id IS NOT NULL);`,
    `DELETE FROM otp_challenges WHERE technician_id IN (${ids});`,
    `DELETE FROM technician_devices WHERE technician_id IN (${ids});`,
    `DELETE FROM sessions WHERE subject_kind = 'technician' AND subject_id IN (${ids});`,
    // Booking offers any active technician, so something else on staging can take a slot on them meanwhile.
    `DELETE FROM slot_claims WHERE technician_id IN (${ids});`,
    ...holdsGone(ids),
    `UPDATE technicians SET active = 0 WHERE id IN (${ids});`,
    // Their kit goes with them, as they do.
    `DELETE FROM stock_places WHERE kind = 'kit' AND id IN (${ids})
       AND id NOT IN (SELECT technician_id FROM hair_profiles WHERE technician_id IS NOT NULL)
       AND id NOT IN (SELECT technician_id FROM appointments WHERE technician_id IS NOT NULL);`,
    `DELETE FROM technicians WHERE id IN (${ids})
       AND id NOT IN (SELECT technician_id FROM hair_profiles WHERE technician_id IS NOT NULL)
       AND id NOT IN (SELECT technician_id FROM appointments WHERE technician_id IS NOT NULL);`,
  ];
}
