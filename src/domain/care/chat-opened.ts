// The chat a client's words open (docs/decisions/0129-the-care-inbox.md): a message from them on WhatsApp, and a
// report, an update or a photograph from the app. A button pressed, of the WhatsApp menu or on the questions
// before a visit, moves it without opening it (docs/decisions/0375-the-whatsapp-menu.md).

import { languageChosen } from "../../policy/whatsapp-menu.ts";
import type { ChatPress } from "../../config/whatsapp-menu.ts";
import { goneNumberSql, hasNumberSql } from "../../lib/mobile.ts";
import { numbersOfSql, personOfNumberSql, recordsOfSql } from "../../lib/second-numbers.ts";

/**
 * The author of the client's words written in the app, a report, an update or a reopening, beside "client" for their
 * WhatsApp messages: Care's reply clock counts both, WhatsApp's reply window only the latter.
 */
export const FROM_APP = "app";

/** That they have written in the chat `c` on WhatsApp since `since`: within a day, it takes a message that is no template. */
export const wroteSince = (c: string, since: string): string =>
  `EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = ${c}.id AND m.direction = 'in'
     AND m.author <> '${FROM_APP}' AND m.sent_at > ${since})`;

/**
 * That a member of staff has written in the chat `c`, and it went: since it opened or the menu last sent anything in it,
 * or, in one that is closed, since it was.
 */
const careWroteIn = (c: string): string =>
  `EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = ${c}.id AND m.direction = 'out'
     AND m.author NOT IN ('system', 'auto') AND COALESCE(m.delivery, 'sent') = 'sent'
     AND m.sent_at >= CASE ${c}.state WHEN 'closed' THEN COALESCE(${c}.closed_at, ${c}.opened_at)
                        ELSE MIN(${c}.opened_at, COALESCE(${c}.menu_sent_at, '')) END)`;

/** That the chat `c` is Care's to answer: they wrote in it, or its person asked for one since it opened. */
export const careHaveIt = (c: string): string =>
  `((${c}.state <> 'closed' AND COALESCE(${c}.asked_for_person_at, '') >= ${c}.opened_at) OR ${careWroteIn(c)})`;

/**
 * What the chat `c` holds once off the number `number`: a mark that names the change of its person's that took them off
 * it, which keeps the number, so that the issue log still reads whose each word was (./issue-log.ts).
 */
export const leftNumberSql = (c: string, number: string): string =>
  goneNumberSql(
    "released",
    `COALESCE((SELECT n.id FROM number_change_requests n
       WHERE n.person_id IN ${recordsOfSql(`${c}.person_id`)} AND n.state = 'confirmed' AND n.replaced_mobile_e164 = ${number}
       ORDER BY n.decided_at DESC LIMIT 1), ${c}.id)`,
  );

/**
 * The chat on a number whose person no longer has it, closed and off the number, written before the one that opens there:
 * its words stay theirs, and whoever has the number now gets a chat of their own.
 */
export const chatLeavesNumber = (db: D1Database, mobileE164: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE conversations AS c SET mobile_e164 = ${leftNumberSql("c", "?1")}, state = 'closed',
         closed_at = COALESCE(c.closed_at, ?2), updated_at = ?2
       WHERE c.mobile_e164 = ?1 AND ${hasNumberSql("c.mobile_e164")} AND c.person_id IS NOT NULL
         AND c.mobile_e164 NOT IN ${numbersOfSql("c.person_id")}`,
    )
    .bind(mobileE164, at);

/**
 * The chat on a number opened by the client's words at `at`, or open again: Care's reply clock runs from the last of
 * them, whichever is filed last.
 * WhatsApp's reply window is read from their WhatsApp messages alone (./replies.ts).
 */
export const chatOpened = (db: D1Database, mobileE164: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
         created_at, updated_at)
       VALUES (?1, ${personOfNumberSql("?2")}, ?2, 'open', ?3, ?3, ?3, ?3, ?3)
       ON CONFLICT (mobile_e164) DO UPDATE SET
         person_id = COALESCE(conversations.person_id, excluded.person_id),
         state = 'open',
         opened_at = CASE WHEN conversations.state = 'closed' THEN excluded.opened_at ELSE conversations.opened_at END,
         closed_at = NULL,
         closed_by = NULL,
         last_message_at = MAX(conversations.last_message_at, excluded.last_message_at),
         last_inbound_at = MAX(COALESCE(conversations.last_inbound_at, ''), excluded.last_inbound_at),
         updated_at = excluded.updated_at`,
    )
    .bind(crypto.randomUUID(), mobileE164, at);

/**
 * The chat on a number where a button was pressed at `at`: it moves up the list, and stays as it stood. One
 * it begins is closed until they write, with nothing in it for Care to answer.
 */
const chatMoved = (db: D1Database, mobileE164: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at)
       VALUES (?1, ${personOfNumberSql("?2")}, ?2, 'closed', ?3, ?3, ?3, ?3)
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
  press: ChatPress | null,
): D1PreparedStatement =>
  press === null || press === "talk" ? chatOpened(db, mobileE164, at) : chatMoved(db, mobileE164, at);

/**
 * What a button pressed leaves on the chat, once its message `messageId` is filed: the language it chose, or that they
 * asked for a person.
 */
export const pressLeaves = (
  db: D1Database,
  pressed: { readonly mobileE164: string; readonly press: ChatPress; readonly messageId: string; readonly at: string },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE conversations AS c SET
         language = COALESCE(?3, c.language),
         asked_for_person_at = CASE WHEN ?4 = 'talk' THEN ?5 ELSE c.asked_for_person_at END
       WHERE c.mobile_e164 = ?1 AND EXISTS (SELECT 1 FROM chat_messages filed WHERE filed.id = ?2)`,
    )
    .bind(pressed.mobileE164, pressed.messageId, languageChosen(pressed.press), pressed.press, pressed.at);
