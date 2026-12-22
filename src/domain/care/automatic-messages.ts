// Our automatic messages in a client's chat (docs/decisions/0388-every-message-in-the-chat.md): a client we have written
// to has a chat before they write, closed until they do, and a login code's going is a line of it, never the code.

import { DAY_MS } from "../../lib/durations.ts";
import { goneNumberSql } from "../../lib/mobile.ts";
import type { ButtonsMessage } from "../../providers/messaging/index.ts";
import { AUTO_REPLY } from "./after-hours.ts";
import { chatLeavesNumber, leftNumberSql } from "./chat-opened.ts";
import { numbersOfSql, personOfNumber } from "../../lib/second-numbers.ts";

/** What a chat names a login code by, and all it says of one. */
export const LOGIN_CODE = "login_code";
const LOGIN_CODE_SENT = "Login code sent";

/** That nobody has ever written in the chat `c`, nor pressed a button in it. */
export const neverWrittenIn = (c: string): string =>
  `(${c}.last_inbound_at IS NULL AND ${c}.archive_key IS NULL
     AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = ${c}.id AND m.direction = 'in'))`;

/**
 * The chat on the client's number, or on the second one of theirs given, where a message of ours went at `at`. Written
 * after chatLeavesNumber, so that it is never a chat the number's last holder left there. One they
 * have never written in moves up the list with each; one they have stays where their words left it. None where the number
 * given is theirs no more.
 */
export const messageInChat = (
  db: D1Database,
  personId: string,
  at: string,
  number: string | null = null,
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, archived_through,
         created_at, updated_at)
       SELECT ?1, p.id, COALESCE(?4, p.mobile_e164), 'closed', ?3, ?3, ?3, ?3, ?3 FROM people p WHERE p.id = ?2 AND p.erased_at IS NULL
         AND (?4 IS NULL OR ?4 IN ${numbersOfSql("p.id")})
       ON CONFLICT (mobile_e164) DO UPDATE SET
         person_id = COALESCE(conversations.person_id, excluded.person_id),
         last_message_at = iif(conversations.last_inbound_at IS NULL,
           MAX(conversations.last_message_at, excluded.last_message_at), conversations.last_message_at),
         -- With nothing in the chat itself to archive, there still is nothing.
         archived_through = iif(conversations.last_inbound_at IS NULL
             AND conversations.archived_through IS conversations.last_message_at,
           MAX(conversations.last_message_at, excluded.last_message_at), conversations.archived_through),
         updated_at = excluded.updated_at
       WHERE conversations.last_inbound_at IS NULL OR conversations.person_id IS NULL`,
    )
    .bind(crypto.randomUUID(), personId, at, number);

/** How many days a number given up rests before anyone new has it, by TRAI's rule. */
const NUMBER_RESTS_DAYS = 90;

/** That the chat `c` is with a record that gave its number up, and all said in it came since `since`. */
const givenUpSince = (c: string, since: string): string =>
  `(${c}.archive_key IS NULL
     AND EXISTS (SELECT 1 FROM people gave WHERE gave.id = ${c}.person_id
       AND gave.mobile_e164 = ${goneNumberSql("released", "gave.id")})
     AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = ${c}.id AND m.direction = 'in'
       AND m.sent_at < ${since}))`;

/**
 * The chats of a client who moves to a new number, written once a record that held it has given it up and while they
 * still have the old one. The chat there is theirs where nobody wrote in it, or where what was written is recent enough
 * to be their own. Any other is closed, lets the number go and keeps its words, under whoever wrote them. Their own
 * chat, where they never wrote in it, moves there, or is let go for the one they found: whoever has the old number next
 * gets a chat of their own.
 */
export const chatsFollowNumber = (
  db: D1Database,
  change: { readonly personId: string; readonly newMobileE164: string },
  now: Date,
): D1PreparedStatement[] => [
  db
    .prepare(
      `UPDATE conversations AS c SET person_id = ?1
       WHERE c.mobile_e164 = ?2 AND (${neverWrittenIn("c")} OR ${givenUpSince("c", "?3")})`,
    )
    .bind(change.personId, change.newMobileE164, new Date(now.getTime() - NUMBER_RESTS_DAYS * DAY_MS).toISOString()),
  // A task that left the board while such a chat was nobody's kept the number, which goes with it.
  db
    .prepare(
      `UPDATE task_exits SET subject = NULL, facts = NULL
       WHERE person_id IS NULL AND task_group IN ('unanswered_chat', 'lead_chat')
         AND subject_id IN (SELECT id FROM conversations WHERE mobile_e164 = ?2 AND person_id <> ?1)`,
    )
    .bind(change.personId, change.newMobileE164),
  db
    .prepare(
      `UPDATE conversations AS c SET mobile_e164 = ${leftNumberSql("c", "?2")}, state = 'closed',
         closed_at = COALESCE(c.closed_at, ?3), updated_at = ?3
       WHERE c.mobile_e164 = ?2 AND c.person_id <> ?1`,
    )
    .bind(change.personId, change.newMobileE164, now.toISOString()),
  db
    .prepare(
      `UPDATE conversations AS c SET mobile_e164 = iif(
         EXISTS (SELECT 1 FROM conversations taken WHERE taken.mobile_e164 = ?2 AND taken.id <> c.id),
         ${goneNumberSql("released", "c.id")}, ?2)
       WHERE c.mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = ?1) AND c.person_id = ?1 AND ${neverWrittenIn("c")}`,
    )
    .bind(change.personId, change.newMobileE164),
];

/** Keeps in the client's chat that a login code went to their number on WhatsApp. Nothing for a number of no client's. */
export async function keepLoginCode(
  db: D1Database,
  sent: { readonly mobileE164: string; readonly providerMessageId: string | null; readonly at: Date },
): Promise<void> {
  const at = sent.at.toISOString();
  const personId = await personOfNumber(db, sent.mobileE164);
  if (personId === null) return;
  await db.batch([
    chatLeavesNumber(db, sent.mobileE164, at),
    messageInChat(db, personId, at, sent.mobileE164),
    db
      .prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, provider_message_id, sent_at,
           created_at, delivery, menu)
         SELECT ?1, id, 'out', ?3, ?7, ?4, ?5, ?5, 'sent', ?6 FROM conversations WHERE mobile_e164 = ?2
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), sent.mobileE164, AUTO_REPLY, sent.providerMessageId, at, LOGIN_CODE, LOGIN_CODE_SENT),
  ]);
}

/** The words on a message's buttons, as its chat keeps them. */
export function buttonWords({ buttons }: Pick<ButtonsMessage, "buttons">): string[] {
  return buttons.kind === "replies" ? buttons.replies.map((reply) => reply.title) : [buttons.title];
}
