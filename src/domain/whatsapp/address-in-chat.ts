// A visit booked in our form inside WhatsApp to an address with no place on the map
// (docs/decisions/0383-an-address-with-no-place-on-the-map.md): once its confirmation has gone, the chat asks for the
// building, which the app's own search finds.

import { CLIENT_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import { FORM_WORDS } from "../../config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import type { MessagingProvider } from "../../providers/messaging/index.ts";
import { keepAutoReply } from "../care/after-hours.ts";
import { buttonWords } from "../care/automatic-messages.ts";
import { wroteSince } from "../care/chat-opened.ts";
import { currentAddress } from "../clients/profile.ts";

/** Asks in the chat for the visit's building, and keeps it there; nothing where its place is known, or it was booked elsewhere. */
export async function askForBuilding(
  context: {
    readonly db: D1Database;
    readonly messaging: MessagingProvider;
    readonly environment: EnvironmentName;
    readonly log: Logger;
    readonly now: Date;
  },
  visitId: string,
): Promise<void> {
  const { db, messaging, environment, log, now } = context;
  if (messaging.buttons === undefined) return;
  const chat = await db
    .prepare(
      `SELECT c.id, COALESCE(c.language, 'en') AS language, p.id AS person_id, p.mobile_e164
       FROM slot_holds h JOIN people p ON p.id = h.person_id JOIN conversations c ON c.mobile_e164 = p.mobile_e164
       WHERE h.appointment_id = ?1 AND h.booked_from = 'whatsapp' AND ${wroteSince("c", "?2")}`,
    )
    .bind(visitId, new Date(now.getTime() - DAY_MS).toISOString())
    .first<{ id: string; language: ChatLanguage; person_id: string; mobile_e164: string }>();
  if (chat === null) return;
  const address = await currentAddress(db, chat.person_id);
  if (address === null || address.pinned) return;
  const { text, find } = FORM_WORDS[chat.language].noPlace;
  const url = `${CLIENT_ORIGIN[environment]}/profile/address`;
  const message = { text, buttons: { kind: "link", title: find, url } } as const;
  const result = await messaging.buttons(chat.mobile_e164, message);
  if (!result.ok) log.warn("building_not_asked_for", { detail: result.detail });
  await keepAutoReply(db, {
    conversationId: chat.id,
    text,
    result,
    at: now,
    menu: "building",
    buttons: buttonWords(message),
  });
}
