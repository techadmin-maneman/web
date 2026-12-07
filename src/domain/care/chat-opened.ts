// The chat a client's words open (docs/decisions/0129-the-care-inbox.md): a message from them on WhatsApp, and a
// report, an update or a photograph from the app. A button of the WhatsApp menu pressed moves it without opening it
// (docs/decisions/0374-the-whatsapp-menu.md).

import { languageChosen } from "../../policy/whatsapp-menu.ts";
import type { MenuPress } from "../../config/whatsapp-menu.ts";

/**
 * The author of the client's words written in the app, a report, an update or a reopening, beside "client" for their
 * WhatsApp messages: Care's reply clock counts both, WhatsApp's reply window only the latter.
 */
export const FROM_APP = "app";

/** That a member of staff has written back in the chat `c` since it opened, and it went. */
const careWroteIn = (c: string): string =>
  `EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = ${c}.id AND m.direction = 'out'
     AND m.author NOT IN ('system', 'auto') AND m.sent_at >= ${c}.opened_at AND COALESCE(m.delivery, 'sent') = 'sent')`;

/** That the chat `c` is Care's to answer: not closed, and its person asked for one, or Care wrote back, since it opened. */
export const careHaveIt = (c: string): string =>
  `(${c}.state <> 'closed' AND (COALESCE(${c}.asked_for_person_at, '') >= ${c}.opened_at OR ${careWroteIn(c)}))`;

/**
 * The chat on a number opened by the client's words at `at`, or open again: Care's reply clock runs from them.
 * WhatsApp's reply window is read from their WhatsApp messages alone (./replies.ts). One the menu alone has answered,
 * waiting on the client with nothing from Care, begins again as a closed one does.
 */
export const chatOpened = (db: D1Database, mobileE164: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
         created_at, updated_at)
       VALUES (?1, (SELECT id FROM people WHERE mobile_e164 = ?2 AND erased_at IS NULL), ?2, 'open', ?3, ?3, ?3, ?3, ?3)
       ON CONFLICT (mobile_e164) DO UPDATE SET
         person_id = COALESCE(conversations.person_id, excluded.person_id),
         state = 'open',
         opened_at = CASE WHEN conversations.state = 'closed'
             OR (conversations.state = 'waiting' AND NOT ${careWroteIn("conversations")})
           THEN excluded.opened_at ELSE conversations.opened_at END,
         closed_at = NULL,
         closed_by = NULL,
         last_message_at = MAX(conversations.last_message_at, excluded.last_message_at),
         last_inbound_at = excluded.last_inbound_at,
         updated_at = excluded.updated_at`,
    )
    .bind(crypto.randomUUID(), mobileE164, at);

/**
 * The chat on a number where a button of the menu was pressed at `at`: it moves up the list, and stays as it stood, with
 * nothing in it for Care to answer.
 */
const chatMoved = (db: D1Database, mobileE164: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at)
       VALUES (?1, (SELECT id FROM people WHERE mobile_e164 = ?2 AND erased_at IS NULL), ?2, 'waiting', ?3, ?3, ?3, ?3)
       ON CONFLICT (mobile_e164) DO UPDATE SET
         person_id = COALESCE(conversations.person_id, excluded.person_id),
         last_message_at = MAX(conversations.last_message_at, excluded.last_message_at),
         updated_at = excluded.updated_at`,
    )
    .bind(crypto.randomUUID(), mobileE164, at);

/** What a message does to its number's chat: words, and Talk to us, open it; any other button only moves it. */
export const chatTakes = (
  db: D1Database,
  mobileE164: string,
  at: string,
  press: MenuPress | null,
): D1PreparedStatement =>
  press === null || press === "talk" ? chatOpened(db, mobileE164, at) : chatMoved(db, mobileE164, at);

/**
 * What a button pressed leaves on the chat, once its message `messageId` is filed: the language it chose, that they
 * asked for a person, or, for Book or See your new look, a chat waiting on them rather than us, unless it is Care's.
 */
export const pressLeaves = (
  db: D1Database,
  pressed: { readonly mobileE164: string; readonly press: MenuPress; readonly messageId: string; readonly at: string },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE conversations AS c SET
         language = COALESCE(?3, c.language),
         asked_for_person_at = CASE WHEN ?4 = 'talk' THEN ?5 ELSE c.asked_for_person_at END,
         state = CASE WHEN ?4 IN ('book', 'look') AND c.state = 'open' AND NOT ${careHaveIt("c")}
           THEN 'waiting' ELSE c.state END
       WHERE c.mobile_e164 = ?1 AND EXISTS (SELECT 1 FROM chat_messages filed WHERE filed.id = ?2)`,
    )
    .bind(pressed.mobileE164, pressed.messageId, languageChosen(pressed.press), pressed.press, pressed.at);
