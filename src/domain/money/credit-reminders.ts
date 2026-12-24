// The WhatsApp reminder that free service visits are running out (src/policy/credit-reminders.ts): one to a client
// for the visits that end on one day, however many grants they came from. The flow engine writes it
// (src/domain/flows/credits-ending.ts); the messaging consumer sends it only with the client's consent to WhatsApp about their
// visits, and only while some of those visits are still to book.

import { fullDate } from "@maneman/web-kit/dates";
import { serviceVisits } from "../../config/message-templates.ts";
import { hindiFullDate } from "../../policy/hindi-dates.ts";
import { hindiServiceVisits } from "../../policy/hindi-messages.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { GRANT_REMAINING } from "./credits.ts";
import { consentGiven } from "../privacy/consents.ts";
import { NO_VISITS_CONSENT, type Composed } from "../messages/visit-message-text.ts";

/**
 * What the reminder says as it is sent: how many of the visits ending with the grant's are still to book, and their
 * last day. Not sent without the client's consent to WhatsApp about their visits, nor once none are left.
 */
export async function composeCreditsExpiring(
  db: D1Database,
  grantId: string,
  personId: string,
  now: Date,
): Promise<Composed> {
  if (!(await consentGiven(db, personId, "whatsapp_visits"))) return { skip: NO_VISITS_CONSENT };
  const row = await db
    .prepare(
      `SELECT p.name, named.expires_at,
         (SELECT SUM(${GRANT_REMAINING}) FROM credit_ledger g
           WHERE g.person_id = named.person_id AND g.kind = 'grant' AND g.expires_at = named.expires_at) AS visits
       FROM credit_ledger named JOIN people p ON p.id = named.person_id
       WHERE named.id = ?1 AND named.person_id = ?2 AND named.kind = 'grant' AND named.expires_at IS NOT NULL`,
    )
    .bind(grantId, personId)
    .first<{ name: string; expires_at: string; visits: number }>();
  if (row === null) return { skip: "no such grant" };
  if (row.expires_at <= now.toISOString()) return { skip: "the visits have expired" };
  if (row.visits <= 0) return { skip: "no free service visits left to book" };
  const expires = indiaDate(new Date(row.expires_at));
  return {
    template: "credits_expiring_v2",
    params: [firstNameOf(row.name), serviceVisits(row.visits), fullDate(expires)],
    hindi: { 2: hindiServiceVisits(row.visits), 3: hindiFullDate(expires) },
  };
}
