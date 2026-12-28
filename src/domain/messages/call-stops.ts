// Whether someone may be called (docs/decisions/0441-calls-in-the-flows.md). A STOP ends calls and messages alike, for a
// lead and a client, on WhatsApp or to staff; one said on a call leaves the messages of a visit booked. It stands until
// they agree anew to be contacted, from a number that is theirs for certain.

import type { Rows } from "../../lib/rows.ts";
import type { ConsentSource } from "../../policy/consents.ts";
import { fittedSql } from "../clients/fitted.ts";

/** The one form that asks for this yes and proves the number: on the site, anyone may type somebody else's. */
const PROVED: ConsentSource = "whatsapp_booking";

/** When the person whose ID `person` is last agreed to be contacted, from a number proved theirs; '' for never. */
const agreedAt = (person: string): string => `COALESCE((SELECT MAX(agreed.created_at) FROM consents agreed
    WHERE agreed.person_id = ${person} AND agreed.purpose = 'contact' AND agreed.granted = 1
      AND agreed.source = '${PROVED}'), '')`;

/** That no STOP of the person whose ID `person` is stands, by whichever way: it ends our promotional messages too. */
export const noStopStandsSql = (person: string): string => `NOT EXISTS (SELECT 1 FROM call_stops stopped
  WHERE stopped.person_id = ${person} AND stopped.at >= ${agreedAt(person)})`;

/**
 * That the person whose ID `person` is has not asked us to stop calling, or has agreed since to be contacted. Care's tick
 * that they asked not to be called about their patch counts too, whatever they agreed to since, until it is taken off or
 * we have fitted them: it was about the patch they wore before ours. Nor may one whose number a call of ours found to be
 * somebody else's, until it changes: who says so on a call to us had rung a wrong number themselves.
 */
export const mayBeCalledSql = (person: string): string => `(${noStopStandsSql(person)}
  AND NOT EXISTS (SELECT 1 FROM current_patches worn WHERE worn.person_id = ${person} AND worn.replaced_at IS NULL
    AND worn.calls_stopped_at IS NOT NULL AND NOT ${fittedSql(person)})
  AND NOT EXISTS (SELECT 1 FROM calls rung WHERE rung.person_id = ${person} AND rung.made_to_us = 0
    AND rung.state = 'ended' AND rung.result = 'wrong_number' AND rung.number_left_at IS NULL))`;

/** Records that they asked, for the batch that writes the rest of their STOP. */
export const stopCalls = (
  db: D1Database,
  stop: { readonly personId: string; readonly source: Rows["call_stops"]["source"]; readonly now: Date },
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO call_stops (id, person_id, source, at)
       SELECT ?1, id, ?3, ?4 FROM people WHERE id = ?2 AND erased_at IS NULL`,
    )
    .bind(crypto.randomUUID(), stop.personId, stop.source, stop.now.toISOString());
