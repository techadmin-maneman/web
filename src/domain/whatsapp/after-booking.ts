// What the chat says once the confirmation of a visit booked in our form inside WhatsApp has gone: that its building is
// to be found, where the address has no place on the map (./address-in-chat.ts), then the questions before it, where any
// is left to ask (./questions-in-chat.ts; docs/decisions/0395-the-questions-once-booked.md).

import type { Settings } from "../../config/settings.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import { wroteSince } from "../care/chat-opened.ts";
import { askForBuilding } from "./address-in-chat.ts";
import { askOnceBooked, type AskContext } from "./questions-in-chat.ts";
import { numbersOfSql } from "../../lib/second-numbers.ts";

/** The chat a visit was booked in. */
export interface BookedChat {
  readonly id: string;
  readonly language: ChatLanguage;
  readonly person_id: string;
  readonly mobile_e164: string;
}

export interface BookedContext extends AskContext {
  readonly settings: Settings;
  readonly log: Logger;
}

/** The chat the visit was booked in, the one they last wrote in; null where it was booked elsewhere, or they last wrote more than a day ago. */
const chatBookedIn = ({ db, now }: BookedContext, visitId: string): Promise<BookedChat | null> =>
  db
    .prepare(
      `SELECT c.id, COALESCE(c.language, 'en') AS language, p.id AS person_id, c.mobile_e164
       FROM slot_holds h JOIN people p ON p.id = h.person_id JOIN conversations c ON c.mobile_e164 IN ${numbersOfSql("p.id")}
       WHERE h.appointment_id = ?1 AND h.booked_from = 'whatsapp' AND ${wroteSince("c", "?2")}
       ORDER BY c.last_inbound_at DESC LIMIT 1`,
    )
    .bind(visitId, new Date(now.getTime() - DAY_MS).toISOString())
    .first<BookedChat>();

/** Says in the chat what follows the confirmation of the visit; nothing for one booked elsewhere. */
export async function afterConfirmation(context: BookedContext, visitId: string): Promise<void> {
  if (context.messaging.buttons === undefined) return;
  const chat = await chatBookedIn(context, visitId);
  if (chat === null) return;
  await askForBuilding(context, chat);
  await askOnceBooked(context, chat);
}
