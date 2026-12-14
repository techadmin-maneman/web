// How Growth reach someone about news and offers, as the console's cohorts show it (docs/decisions/0367-messaging-a-cohort.md).

import { askedNotSql } from "../../lib/asked-not.ts";
import { goneNumberSql } from "../../lib/mobile.ts";
import { latestConsentSql } from "./consents.ts";

export type Reached = "whatsapp" | "call" | "none";

/**
 * How the person in the row `client` is reached: WhatsApp where their latest word on news of launches is yes; else a
 * call, where they let us contact them, or only tried a look on and never asked us not to (../leads/lead-steps.ts), and
 * never turned our WhatsApp off (a STOP reply, which records a no even to what they never gave, a stop link or the app's
 * switch); and no one reaches a number given up to its new holder, or anyone erased.
 */
export const REACH = `CASE WHEN client.mobile_e164 = ${goneNumberSql("released", "client.id")}
        OR client.erased_at IS NOT NULL THEN 'none'
    WHEN ${latestConsentSql("client.id", "whatsapp_launches")} = 1 THEN 'whatsapp'
    WHEN (client.contactable = 1 OR (EXISTS (SELECT 1 FROM leads t WHERE t.person_id = client.id AND t.source = 'tryon')
        AND NOT ${askedNotSql("client.id")}))
      AND ${latestConsentSql("client.id", "whatsapp_launches")} IS NULL
      AND ${latestConsentSql("client.id", "whatsapp_visits")} IS NOT 0 THEN 'call'
    ELSE 'none' END`;
