// A lead who replies STOP on WhatsApp asked us to stop calling too, as the try-on's notice says
// (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md): kept as staff keep the same ask (./lead-stages.ts), so
// whatever could ask for a call to them reads it (src/lib/asked-not.ts), until they agree again. One fitted is called about
// their visits, and their STOP is to our messages alone.

import { oweContactUpdate } from "../clients/contact-updates.ts";
import { isLead } from "../clients/leads.ts";
import { notContactable } from "../clients/people.ts";
import { noFollowUp } from "./lead-contacts.ts";

/** What a STOP changes of a lead, for the batch that writes it: no call, no follow-up left, and the CRM to be told. */
export async function leadStopStatements(
  db: D1Database,
  { personId, now }: { readonly personId: string; readonly now: Date },
): Promise<D1PreparedStatement[]> {
  if (!(await isLead(db, personId))) return [];
  return [
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, lost_no_contact, updated_at)
         SELECT id, 1, ?2 FROM people WHERE id = ?1 AND erased_at IS NULL
         ON CONFLICT (person_id) DO UPDATE SET lost_no_contact = 1, lost_try_on = NULL,
           updated_at = excluded.updated_at`,
      )
      .bind(personId, now.toISOString()),
    notContactable(db, personId),
    noFollowUp(db, personId),
    oweContactUpdate(db, { personId, inviteAttached: false, now }),
  ];
}
