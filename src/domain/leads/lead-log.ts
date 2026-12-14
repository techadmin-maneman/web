// What has passed between us and a lead (docs/decisions/0413-leads-for-growth.md), the newest first: each contact staff
// logged, what was said on WhatsApp or Instagram and the notes beside it, how they reached us, and the loss that stands.
// The buttons they pressed and our automatic messages are in the chat, not here.

import type { ChannelCode } from "../../policy/channels.ts";
import { onInstagramSql } from "../../lib/instagram-account.ts";
import type { ContactOutcome, ContactWay } from "../../policy/leads.ts";
import { AUTO_REPLY } from "../care/after-hours.ts";

export const LEAD_LOG_KINDS = ["contact", "wrote", "replied", "noted", "reached_us", "lost"] as const;

export interface LeadLogItem {
  readonly id: string;
  readonly at: string;
  readonly kind: (typeof LEAD_LOG_KINDS)[number];
  /** The member of staff, by e-mail; null for the lead's own. */
  readonly by: string | null;
  /** The contact's note, the message, the chat's note, or the objection of one lost. */
  readonly text: string | null;
  /** Where a message was written; null for the rest. */
  readonly wrote_on: "whatsapp" | "instagram" | null;
  /** A contact's. */
  readonly way: ContactWay | null;
  readonly outcome: ContactOutcome | null;
  /** How they reached us: a lead's source, with the channel and campaign of its touch. */
  readonly source: "form" | "tryon" | "waitlist" | "whatsapp" | "phone" | "instagram" | null;
  readonly channel: ChannelCode | null;
  readonly campaign: string | null;
}

/** How many entries their page shows; what came before is in the chat. */
export const LEAD_LOG_LIMIT = 100;

const NOWHERE = "NULL AS wrote_on";
const NO_CONTACT = "NULL AS way, NULL AS outcome";
const NO_SOURCE = "NULL AS source, NULL AS channel, NULL AS campaign";

const LOG = `SELECT t.id, t.at, 'contact' AS kind, t.logged_by AS "by", t.note AS text, ${NOWHERE}, t.way, t.outcome,
      ${NO_SOURCE}
    FROM lead_contacts t WHERE t.person_id = ?1
  UNION ALL
  SELECT m.id, m.sent_at, CASE m.direction WHEN 'in' THEN 'wrote' WHEN 'note' THEN 'noted' ELSE 'replied' END,
      CASE m.direction WHEN 'in' THEN NULL ELSE m.author END, m.text,
      iif(${onInstagramSql("c.mobile_e164")}, 'instagram', 'whatsapp'), ${NO_CONTACT}, ${NO_SOURCE}
    FROM conversations c JOIN chat_messages m ON m.conversation_id = c.id
   WHERE c.person_id = ?1 AND m.menu IS NULL AND (m.direction <> 'out' OR m.author NOT IN ('system', '${AUTO_REPLY}'))
  UNION ALL
  SELECT l.id, l.created_at, 'reached_us', NULL, NULL, ${NOWHERE}, ${NO_CONTACT}, l.source, h.channel,
      COALESCE((SELECT k.name FROM campaign_links k WHERE k.id = h.link_id), h.utm_campaign, l.utm_campaign)
    FROM leads l LEFT JOIN touches h ON h.id = l.touch_id WHERE l.person_id = ?1
  UNION ALL
  SELECT pa.person_id, pa.lost_at, 'lost', NULL, pa.lost_objection, ${NOWHERE}, ${NO_CONTACT}, ${NO_SOURCE}
    FROM person_attribution pa WHERE pa.person_id = ?1 AND pa.lost_reason IS NOT NULL
  ORDER BY 2 DESC LIMIT ${String(LEAD_LOG_LIMIT + 1)}`;

export async function leadLog(
  db: D1Database,
  personId: string,
): Promise<{ readonly items: readonly LeadLogItem[]; readonly more: boolean }> {
  const { results } = await db.prepare(LOG).bind(personId).all<LeadLogItem>();
  return { items: results.slice(0, LEAD_LOG_LIMIT), more: results.length > LEAD_LOG_LIMIT };
}
