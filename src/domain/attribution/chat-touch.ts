// A WhatsApp chat as a touch (docs/decisions/0288-attribution-and-conversions.md). A message that ends with a site
// visitor's reference ("(code M7K2Q9XP)") ties the chat to that visitor's touches; one that opens a chat from a
// click-to-WhatsApp ad carries the ad's click ID, ad and post. Either is a touch on the chat's number at once: the
// person's where we know the number, else kept by the number until its writer is made a lead, moments later
// (../care/leads-from-chats.ts), or the number books.

import { refIn } from "../../config/ref-tokens.ts";
import { withAttribution } from "./attribution.ts";
import {
  claimVisitor,
  NOTHING_CARRIED,
  NO_CODES,
  numberClaimStatements,
  recordTouch,
  resolveCodes,
  touchStatement,
} from "./touches.ts";
import { visitorOfRef } from "./visitors.ts";

/** What a click-to-WhatsApp ad's first message says of the ad. */
export interface AdReferral {
  readonly ctwaClid: string | null;
  readonly sourceId: string | null;
  readonly sourceUrl: string | null;
}

/** The person who holds the number, where one does and is not erased. */
async function holderOf(db: D1Database, mobileE164: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM people WHERE mobile_e164 = ?1 AND erased_at IS NULL")
    .bind(mobileE164)
    .first<{ id: string }>();
  return row?.id ?? null;
}

/** Records the message's touch where it carries a reference or an ad's referral; nothing for any other message. */
export async function touchFromChat(
  db: D1Database,
  message: {
    readonly mobileE164: string;
    readonly text: string;
    readonly referral: AdReferral | null;
    readonly now: Date;
  },
): Promise<void> {
  const ref = refIn(message.text);
  const visitorId = ref === null ? null : await visitorOfRef(db, ref);
  const { referral } = message;
  if (visitorId === null && referral === null) return;
  const personId = await holderOf(db, message.mobileE164);
  if (personId !== null && visitorId !== null) await claimVisitor(db, visitorId, personId, message.now);
  await recordTouch(db, {
    at: message.now,
    via: "whatsapp",
    visitorId,
    personId,
    mobileE164: message.mobileE164,
    carried: {
      ...NOTHING_CARRIED,
      ctwa_clid: referral?.ctwaClid ?? null,
      ad_source_id: referral?.sourceId ?? null,
      ad_source_url: referral?.sourceUrl ?? null,
    },
    resolved: await resolveCodes(db, NO_CODES),
    declared: null,
    adConsent: null,
    userAgent: null,
    clientIp: null,
  });
}

/** The touch that brought a chat's writer: the first of the chat's own, theirs already or still by its number. */
const CHATS_OWN = `SELECT id FROM touches
  WHERE (person_id = ?1 AND via = 'whatsapp') OR (person_id IS NULL AND mobile_e164 = ?2) ORDER BY at, rowid LIMIT 1`;

/**
 * Runs `writes`, which make a chat's writer a lead, with the lead's touch: the ad's or the site visitor's that the chat
 * carried, the person's from now on with that visitor's own; else one of its own, its channel WhatsApp, from when they
 * first wrote.
 */
export async function writeWithChatTouch(
  db: D1Database,
  writes: readonly D1PreparedStatement[],
  lead: { readonly leadId: string; readonly personId: string; readonly mobileE164: string; readonly wroteAt: Date },
  now: Date,
): Promise<void> {
  const own = await db.prepare(CHATS_OWN).bind(lead.personId, lead.mobileE164).first<string>("id");
  const made =
    own !== null
      ? null
      : touchStatement(db, {
          at: lead.wroteAt,
          via: "whatsapp",
          visitorId: null,
          personId: lead.personId,
          mobileE164: null,
          carried: NOTHING_CARRIED,
          resolved: await resolveCodes(db, NO_CODES),
          declared: null,
          adConsent: null,
          userAgent: null,
          clientIp: null,
        });
  const touchId = own ?? made?.recorded.id ?? null;
  await withAttribution(
    db,
    lead.personId,
    [
      ...writes,
      ...(made === null ? [] : [made.statement]),
      ...numberClaimStatements(db, lead.personId),
      db.prepare("UPDATE leads SET touch_id = ?2 WHERE id = ?1").bind(lead.leadId, touchId),
    ],
    now,
  );
}
