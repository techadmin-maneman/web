// A lead who stops our messages themselves asked us to stop calling too, as the try-on's notice says
// (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md): by a STOP on WhatsApp, or the stop link in a message about a
// visit. Whatever could ask for a call to them reads it (src/lib/asked-not.ts) until they agree again. From a client, one
// fitted or with a fit, a service or a hair patch of theirs under way, it is to our messages alone.

import { isServedSql } from "../../lib/asked-not.ts";
import { oweContactUpdate } from "../clients/contact-updates.ts";
import { leadSql } from "../clients/leads.ts";
import { notContactable } from "../clients/people.ts";
import { noFollowUp } from "./lead-contacts.ts";

/** What a lead's stop changes, for the batch that writes it: no call, no follow-up left, and the CRM to be told. */
export async function leadStopStatements(
  db: D1Database,
  { personId, now }: { readonly personId: string; readonly now: Date },
): Promise<D1PreparedStatement[]> {
  const asLead = await db
    .prepare(`SELECT 1 FROM people p WHERE p.id = ?1 AND ${leadSql("p")} AND NOT ${isServedSql("p.id")}`)
    .bind(personId)
    .first();
  if (asLead === null) return [];
  return [
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, calls_stopped_at, updated_at)
         SELECT id, ?2, ?2 FROM people WHERE id = ?1 AND erased_at IS NULL
         ON CONFLICT (person_id) DO UPDATE SET calls_stopped_at = excluded.calls_stopped_at, lost_try_on = NULL,
           updated_at = excluded.updated_at`,
      )
      .bind(personId, now.toISOString()),
    notContactable(db, personId),
    noFollowUp(db, personId),
    oweContactUpdate(db, { personId, inviteAttached: false, now }),
  ];
}
