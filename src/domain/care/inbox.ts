// The Care inbox (docs/decisions/0129-the-care-inbox.md): one thread for each number that writes to us or that we have
// written to, matched to its client where we know the number. A client who writes reopens their thread. Those waiting on
// us come first, priority ones at the top (docs/decisions/0388-every-message-in-the-chat.md). One thread is
// ./chat-thread.ts.

import { askedNotSql } from "../../lib/asked-not.ts";
import { leadSql } from "../clients/leads.ts";
import { notAClientSql, onlyWroteSql } from "../clients/not-a-client.ts";
import { idWithinReach } from "../clients/places.ts";
import { replyBy, type CareHours } from "../../policy/care-hours.ts";
import { priorityOn, type PriorityReason } from "../../policy/message-alerts.ts";
import { AUTO_REPLY } from "./after-hours.ts";
import { neverWrittenIn } from "./automatic-messages.ts";
import { giveCarePerson } from "./care-people.ts";
import { photoComes } from "./chat-photos.ts";
import { chatTakes, FROM_APP, pressLeaves } from "./chat-opened.ts";
import { priorityColumns, priorityFacts, visitBounds, waitsOnUs, type PriorityRow } from "./waiting-chats.ts";
import type { ChatPress } from "../../config/whatsapp-menu.ts";

/** A message a client wrote to our number, as the bridge or MSG91 reports it, or their words from the app. */
export interface Inbound {
  readonly mobileE164: string;
  readonly text: string;
  /** WhatsApp's ID for it: a message reported twice is filed once. */
  readonly providerMessageId: string | null;
  readonly at: Date;
  /** Written in the app, not on WhatsApp: Care's reply clock runs from it, WhatsApp's reply window does not. */
  readonly fromApp?: true;
  /** The button they pressed, one of the WhatsApp menu's (docs/decisions/0375-the-whatsapp-menu.md) or Answer here; left out for words. */
  readonly press?: ChatPress | null;
  /** A photograph they sent, by the ID it is kept under and where the provider holds it; left out for none. */
  readonly photo?: { readonly id: string; readonly url: string } | null;
}

/** Whether a message is in its thread already. */
const isFiled = async (db: D1Database, providerMessageId: string | null): Promise<boolean> =>
  providerMessageId !== null &&
  (await db.prepare("SELECT 1 FROM chat_messages WHERE provider_message_id = ?1").bind(providerMessageId).first()) !==
    null;

/**
 * Files a client's message in their thread, opening the thread or reopening it; once, however often it is reported.
 * A client with no Care person yet is given one (./care-people.ts). False for a message filed before: a report sent
 * again, or replayed, which nothing should act on twice.
 */
export async function fileInbound(db: D1Database, inbound: Inbound): Promise<boolean> {
  if (await isFiled(db, inbound.providerMessageId)) return false;
  const at = inbound.at.toISOString();
  const { mobileE164, press = null, photo = null } = inbound;
  const messageId = crypto.randomUUID();
  const [, message] = await db.batch([
    chatTakes(db, mobileE164, at, press),
    db
      .prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, provider_message_id, sent_at,
           created_at, menu)
         SELECT ?1, id, 'in', ?6, ?3, ?4, ?5, ?5, ?7 FROM conversations WHERE mobile_e164 = ?2
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        messageId,
        mobileE164,
        inbound.text,
        inbound.providerMessageId,
        at,
        inbound.fromApp === true ? FROM_APP : "client",
        press,
      ),
    ...(press === null ? [] : [pressLeaves(db, { mobileE164, press, messageId, at })]),
    ...(photo === null ? [] : [photoComes(db, { ...photo, messageId, at })]),
  ]);
  const filed = await db
    .prepare("SELECT person_id FROM conversations WHERE mobile_e164 = ?1")
    .bind(mobileE164)
    .first<{ person_id: string | null }>();
  if (filed !== null && filed.person_id !== null) await giveCarePerson(db, filed.person_id, inbound.at);
  return message?.meta.changes === 1;
}

export const INBOX_VIEWS = ["mine", "open", "waiting", "closed", "all"] as const;
type InboxView = (typeof INBOX_VIEWS)[number];

/** How many threads a page of a view lists, newest first, after those waiting on us. */
export const PAGE_THREADS = 50;

export interface ConversationRow {
  readonly id: string;
  readonly person: { readonly id: string; readonly name: string } | null;
  readonly mobile: string;
  /** Whether it is on a number of the client's beside the one they sign in with, which has a chat of its own. */
  readonly second_number: boolean;
  readonly state: "open" | "waiting" | "closed";
  /**
   * Who answers the client, by e-mail: their Care person, or their owner in Growth while they are a lead (`lead`); null
   * for a number we don't know, or someone given neither.
   */
  readonly care_person: string | null;
  /** Whether it is a lead's, whose owner in Growth answers it (docs/decisions/0413-leads-for-growth.md). */
  readonly lead: boolean;
  /** The first name clients know the Care person by, once a manager has set it; null until then. */
  readonly care_name: string | null;
  /** Who covers the Care person today, while they are off (src/domain/care/cover.ts); null while they are on. */
  readonly covered_by: string | null;
  /** Whether Care marked them not a client (../clients/not-a-client.ts); null for anyone who has done more than write. */
  readonly not_a_client: boolean | null;
  /** One of our technicians, by their number on record; Operations answer them. Null for anyone else. */
  readonly technician: { readonly id: string; readonly name: string } | null;
  readonly last_message_at: string;
  /** Why it comes first among those waiting on us; null where it does not. */
  readonly priority: PriorityReason | null;
  /** Whether we have only ever written to them: nothing of ours but a template reaches them, so Care call. */
  readonly never_wrote: boolean;
  /** Whether they asked us not to contact them, and it stands: the chat asks for no call to them. */
  readonly no_contact: boolean;
  /** The last thing said or pressed in the chat; where nobody has, our latest automatic message. */
  readonly last_line: string | null;
  /** The kind of our latest automatic message, where the list has no words to show. */
  readonly last_message: string | null;
  /** When the client last wrote, unanswered since; null when nothing waits on us. */
  readonly waiting_since: string | null;
  /** When our reply is due, by the Care hours (src/policy/care-hours.ts); null when nothing waits on us. */
  readonly reply_by: string | null;
}

/** A chat as ChatColumns reads it. */
export interface ChatRow extends PriorityRow {
  readonly id: string;
  readonly person_id: string | null;
  readonly name: string | null;
  readonly mobile_e164: string;
  readonly on_second: number;
  readonly state: ConversationRow["state"];
  readonly care_person: string | null;
  readonly growth_has: number;
  readonly care_name: string | null;
  readonly only_wrote: number | null;
  readonly marked: number | null;
  readonly technician_id: string | null;
  readonly technician_name: string | null;
  readonly last_message_at: string;
  readonly never_wrote: number;
  readonly no_contact: number;
  readonly waiting_since: string | null;
  readonly last_line: string | null;
  readonly last_message: string | null;
}

/** What the inbox reads each chat against: the India date, the Care hours, and who covers whom today. */
export interface InboxContext {
  readonly today: string;
  readonly hours: CareHours;
  readonly cover: ReadonlyMap<string, string>;
}

/** Who answers the client of a chat `c`, beside their record `p`: Growth's owner of a lead first, then Care's person. */
const ANSWERED_BY = `LEFT JOIN care_owners o ON o.person_id = c.person_id
  LEFT JOIN lead_owners had ON had.person_id = c.person_id AND had.email IS NOT NULL AND ${leadSql("p")}`;
const ANSWERS = "COALESCE(had.email, o.email)";

/** Who a chat `c` is with, and where it stands. */
export const CHAT_COLUMNS = `c.id, c.person_id, p.name, c.mobile_e164, c.state, ${ANSWERS} AS care_person,
  had.email IS NOT NULL AS growth_has,
  (SELECT n.name FROM care_names n WHERE had.email IS NULL AND n.email = o.email) AS care_name,
  ${onlyWroteSql("p")} AS only_wrote, ${notAClientSql("p")} AS marked, t.id AS technician_id,
  t.name AS technician_name, c.last_message_at, ${neverWrittenIn("c")} AS never_wrote,
  ${askedNotSql("c.person_id")} AS no_contact,
  EXISTS (SELECT 1 FROM second_numbers s WHERE s.mobile_e164 = c.mobile_e164) AS on_second,
  iif(${waitsOnUs("c")}, c.last_inbound_at, NULL) AS waiting_since`;
export const CHATS = `conversations c LEFT JOIN people p ON p.id = c.person_id ${ANSWERED_BY}
  LEFT JOIN technicians t ON t.mobile_e164 = c.mobile_e164 AND t.active = 1`;

/**
 * The last thing said in a chat; else the last button they pressed; else our latest automatic message, by its words,
 * and by its kind for one kept before them.
 */
const LAST_LINE = `COALESCE(
    (SELECT m.text FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction <> 'note'
       AND m.author <> '${AUTO_REPLY}' AND m.menu IS NULL ORDER BY m.sent_at DESC LIMIT 1),
    (SELECT m.text FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction = 'in'
       ORDER BY m.sent_at DESC LIMIT 1),
    (SELECT s.text FROM outbound_messages s WHERE s.person_id = c.person_id AND s.state = 'sent' AND s.text IS NOT NULL
       ORDER BY s.sent_at DESC LIMIT 1),
    (SELECT m.text FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction <> 'note'
       ORDER BY m.sent_at DESC LIMIT 1)) AS last_line,
  (SELECT s.kind FROM outbound_messages s WHERE s.person_id = c.person_id AND s.state = 'sent'
     ORDER BY s.sent_at DESC LIMIT 1) AS last_message`;

export function rowOf(row: ChatRow, { today, hours, cover }: InboxContext): ConversationRow {
  const since = row.waiting_since;
  return {
    id: row.id,
    person: row.person_id === null ? null : { id: row.person_id, name: row.name ?? "" },
    mobile: row.mobile_e164,
    second_number: row.on_second === 1,
    state: row.state,
    care_person: row.care_person,
    lead: row.growth_has === 1,
    care_name: row.care_name,
    covered_by: row.care_person === null || row.growth_has === 1 ? null : (cover.get(row.care_person) ?? null),
    not_a_client: row.person_id !== null && row.only_wrote === 1 ? row.marked === 1 : null,
    technician: row.technician_id === null ? null : { id: row.technician_id, name: row.technician_name ?? "" },
    last_message_at: row.last_message_at,
    priority: since === null || row.technician_id !== null ? null : priorityOn(today, priorityFacts(row)),
    never_wrote: row.never_wrote === 1,
    no_contact: row.no_contact === 1,
    last_line: row.last_line,
    last_message: row.last_line === null ? row.last_message : null,
    waiting_since: since,
    reply_by: since === null ? null : replyBy(new Date(since), hours).toISOString(),
  };
}

/** A page of a view, asked for: by whom, the client's name or number searched for, and where the last page ended. */
export interface InboxAsked {
  readonly view: InboxView;
  readonly me: string;
  readonly search?: string | undefined;
  /** One client's chats alone, by their ID, those whose number is theirs no more included. */
  readonly person?: string | undefined;
  /** The thread the last page ended on, as `nextBefore` gave it. */
  readonly before?: string | undefined;
  /**
   * The cities whose clients' threads alone are listed: the caller's reach, narrowed to a city asked for; every
   * thread when left out. A thread with someone in no city, only then.
   */
  readonly cities?: readonly string[] | undefined;
}

/** How many the chips count: waiting on us, the caller's own still open, and waiting on the client. */
export interface InboxCounts {
  readonly open: number;
  readonly mine: number;
  readonly waiting: number;
}

/** Whose clients "mine" is: the caller's, and those of whoever they cover today. */
const answeredFor = (me: string, { cover }: InboxContext): string =>
  JSON.stringify([me, ...[...cover].filter(([, by]) => by === me).map(([off]) => off)]);

/**
 * That a chat is one searched for, by its client's name or part of its number, in the cities asked for, and the one
 * client's asked for: ?2 to ?5.
 */
const FOUND = `(?2 = '' OR instr(lower(p.name), lower(?2)) > 0 OR (?3 <> '' AND instr(c.mobile_e164, ?3) > 0))
  AND ${idWithinReach("client", "c.person_id", "?4")} AND (?5 IS NULL OR c.person_id = ?5)`;

const foundBy = ({ search = "", cities, person }: Pick<InboxAsked, "search" | "cities" | "person">) => [
  search.trim(),
  search.replace(/\D/g, ""),
  cities === undefined ? null : JSON.stringify(cities),
  person ?? null,
];

/**
 * The chips' counts, over the chats still open and the same search and city the list asks; a closed chat, and every
 * chat, are left uncounted, as the redesign draws them.
 */
export async function countConversations(
  db: D1Database,
  asked: Omit<InboxAsked, "view" | "before">,
  context: InboxContext,
): Promise<InboxCounts> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(c.state = 'open'), 0) AS open, COALESCE(SUM(c.state = 'waiting'), 0) AS waiting,
         COALESCE(SUM(${ANSWERS} IN (SELECT value FROM json_each(?1))), 0) AS mine
       FROM conversations c LEFT JOIN people p ON p.id = c.person_id ${ANSWERED_BY}
       WHERE c.state IN ('open', 'waiting') AND ${FOUND}`,
    )
    .bind(answeredFor(asked.me, context), ...foundBy(asked))
    .first<InboxCounts>();
  return row ?? { open: 0, mine: 0, waiting: 0 };
}

interface InboxPage {
  readonly conversations: ConversationRow[];
  /** Where the next page starts; null when this one is the last. */
  readonly nextBefore: string | null;
}

/** A thread's place in the list: when it last moved, then its id, for two that moved at the same moment. */
const placeOf = (row: ChatRow) => `${row.last_message_at}_${row.id}`;

/**
 * That a chat is in the view ?6. One nobody has written in is listed only while its number is its client's: not once
 * they are erased, nor once a change of number has left it behind (chatsFollowNumber, ./automatic-messages.ts).
 */
const IN_VIEW = `(?6 = 'all' OR c.state = ?6
    OR (?6 = 'mine' AND ${ANSWERS} IN (SELECT value FROM json_each(?1)) AND c.state <> 'closed'))
  AND (p.id IS NULL OR c.mobile_e164 = p.mobile_e164 OR NOT ${neverWrittenIn("c")})`;

const WAITING_ON_US = `SELECT ${CHAT_COLUMNS}, ${LAST_LINE}, ${priorityColumns("c", "?7", "?8")}
  FROM ${CHATS} WHERE ${waitsOnUs("c")} AND ${IN_VIEW} AND ${FOUND} ORDER BY c.last_inbound_at, c.id`;

const THE_REST = `SELECT ${CHAT_COLUMNS}, ${LAST_LINE}, 0 AS asked_for_person, 0 AS problem, NULL AS visit_days
  FROM ${CHATS} WHERE NOT ${waitsOnUs("c")} AND ${IN_VIEW} AND ${FOUND}
    AND (?7 IS NULL OR (c.last_message_at, c.id) < (?7, ?8))
  ORDER BY c.last_message_at DESC, c.id DESC LIMIT ${String(PAGE_THREADS + 1)}`;

/**
 * A page of the threads of a view: on the first, every one waiting on us, priority ones first and the longest waiting
 * first in each; then the rest, the latest first. "mine" is the open and waiting threads of `me`'s clients and leads, and
 * of the clients of whoever `me` covers today. A search finds a client's name, or a number, anywhere in it.
 */
export async function listConversations(db: D1Database, asked: InboxAsked, context: InboxContext): Promise<InboxPage> {
  const { view, me, before } = asked;
  const binds = [answeredFor(me, context), ...foundBy(asked), view];
  const [beforeAt = null, beforeId = null] = before === undefined ? [] : before.split("_");
  const [waiting, rest] = await Promise.all([
    before === undefined
      ? db
          .prepare(WAITING_ON_US)
          .bind(...binds, ...visitBounds(context.today))
          .all<ChatRow>()
      : { results: [] },
    db
      .prepare(THE_REST)
      .bind(...binds, beforeAt, beforeId)
      .all<ChatRow>(),
  ]);
  const first = waiting.results
    .map((row) => rowOf(row, context))
    .sort((one, other) => Number(one.priority === null) - Number(other.priority === null));
  const page = rest.results.slice(0, PAGE_THREADS);
  const last = page.at(-1);
  return {
    conversations: [...first, ...page.map((row) => rowOf(row, context))],
    nextBefore: rest.results.length > PAGE_THREADS && last !== undefined ? placeOf(last) : null,
  };
}
