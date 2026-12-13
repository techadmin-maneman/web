// A visit booked in our form inside WhatsApp to an address with no place on the map
// (docs/decisions/0383-an-address-with-no-place-on-the-map.md): once its confirmation has gone (./after-booking.ts), the
// chat asks for the building, which the app's own search finds.

import { CLIENT_ORIGIN } from "../../config/environments.ts";
import { FORM_WORDS } from "../../config/whatsapp-forms.ts";
import { keepAutoReply } from "../care/after-hours.ts";
import { buttonWords } from "../care/automatic-messages.ts";
import { currentAddress } from "../clients/profile.ts";
import type { BookedChat, BookedContext } from "./after-booking.ts";

/** Asks in the chat for the visit's building, and keeps it there; nothing where its place is known. */
export async function askForBuilding(
  { db, messaging, environment, log, now }: BookedContext,
  chat: BookedChat,
): Promise<void> {
  const address = await currentAddress(db, chat.person_id);
  if (address === null || address.pinned) return;
  const { text, find } = FORM_WORDS[chat.language].noPlace;
  const url = `${CLIENT_ORIGIN[environment]}/profile/address`;
  const message = { text, buttons: { kind: "link", title: find, url } } as const;
  const result = await messaging.buttons?.(chat.mobile_e164, message);
  if (result === undefined) return;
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
