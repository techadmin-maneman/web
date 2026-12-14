// A lead who stops our messages themselves asked us to stop calling too, as the try-on's notice says
// (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md): by a STOP on WhatsApp, or the stop link in a message about a
// visit. Growth's lists read it for as long as they are a lead; what Care ask about a visit or an order of theirs, only
// while there is none (src/lib/asked-not.ts). From somebody fitted it is to our messages alone.

import { staffNotedSql } from "../../lib/asked-not.ts";
import { oweContactUpdate } from "../clients/contact-updates.ts";
import { isLead } from "../clients/leads.ts";
import { notContactable } from "../clients/people.ts";
import { noFollowUp } from "./lead-contacts.ts";

/**
 * What a lead's stop changes, for the batch that writes it: no call, no follow-up left, and the CRM to be told. A note of
 * staff's they had taken back since is let go with it, or being uncontactable again would bring it back.
 */
export async function leadStopStatements(
  db: D1Database,
  { personId, now }: { readonly personId: string; readonly now: Date },
): Promise<D1PreparedStatement[]> {
  if (!(await isLead(db, personId))) return [];
  return [
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, calls_stopped_at, updated_at)
         SELECT id, ?2, ?2 FROM people WHERE id = ?1 AND erased_at IS NULL
         ON CONFLICT (person_id) DO UPDATE SET calls_stopped_at = excluded.calls_stopped_at, lost_try_on = NULL,
           lost_no_contact = iif(${staffNotedSql("?1")}, 1, 0), updated_at = excluded.updated_at`,
      )
      .bind(personId, now.toISOString()),
    notContactable(db, personId),
    noFollowUp(db, personId),
    oweContactUpdate(db, { personId, inviteAttached: false, now }),
  ];
}
