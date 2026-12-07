// The Care inbox (docs/decisions/0129-the-care-inbox.md): one thread for each number that writes to us, matched to
// its client where we know the number, and every message in it. A client who writes reopens their thread. A thread
// reads our automatic messages from outbound_messages beside the chat, so nothing is copied.

import { idWithinReach } from "../clients/places.ts";
import { replyBy, type CareHours } from "../../policy/care-hours.ts";
import { refusalOf } from "../../policy/message-refusals.ts";
import { AUTO_REPLY } from "./after-hours.ts";
import { archivedMessages } from "./chat-archive.ts";
import { giveCarePerson } from "./care-people.ts";
import { chatTakes, FROM_APP, pressLeaves } from "./chat-opened.ts";
import { openReportsOf } from "./issue-log.ts";
import type { ProblemCategory } from "../../policy/problems.ts";
import { MENU_MESSAGES, MENU_PRESSES, type MenuMessage, type MenuPress } from "../../config/whatsapp-menu.ts";
import { read, readAll } from "../../lib/read-all.ts";
import { CLOSE_REASON_OF, type CloseReason } from "./replies.ts";

/** A message a client wrote to our number, as the bridge or MSG91 reports it, or their words from the app. */
export interface Inbound {
  readonly mobileE164: string;
  readonly text: string;
  /** WhatsApp's ID for it: a message reported twice is filed once. */
  readonly providerMessageId: string | null;
  readonly at: Date;
  /** Written in the app, not on WhatsApp: Care's reply clock runs from it, WhatsApp's reply window does not. */
  readonly fromApp?: true;
  /** The button of the WhatsApp menu they pressed (docs/decisions/0375-the-whatsapp-menu.md); left out for words. */
  readonly press?: MenuPress | null;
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
  const { mobileE164, press = null } = inbound;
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

/** How many threads a page of a view lists, newest first. */
export const PAGE_THREADS = 50;

interface ConversationRow {
  readonly id: string;
  readonly person: { readonly id: string; readonly name: string } | null;
  readonly mobile: string;
  readonly state: "open" | "waiting" | "closed";
  /** The client's Care person, by e-mail; null for a number we don't know, or a client not given one. */
  readonly care_person: string | null;
  /** The first name clients know the Care person by, once a manager has set it; null until then. */
  readonly care_name: string | null;
  /** Who covers the Care person today, while they are off (src/domain/care/cover.ts); null while they are on. */
  readonly covered_by: string | null;
  /** One of our technicians, by their number on record; Operations answer them. Null for anyone else. */
  readonly technician: { readonly id: string; readonly name: string } | null;
  readonly last_message_at: string;
  /** Whether they asked for a person, with Talk to us, and wait on one still. */
  readonly asked_for_person: boolean;
  /** The last thing said in the chat, ours or theirs, or else pressed; null where only our automatic messages went. */
  readonly last_line: string | null;
  /** When the client last wrote, unanswered since; null when nothing waits on us. */
  readonly waiting_since: string | null;
  /** When our reply is due, by the Care hours (src/policy/care-hours.ts); null when nothing waits on us. */
  readonly reply_by: string | null;
}

interface ListRow {
  readonly id: string;
  readonly person_id: string | null;
  readonly name: string | null;
  readonly mobile_e164: string;
  readonly state: ConversationRow["state"];
  readonly care_person: string | null;
  readonly care_name: string | null;
  readonly technician_id: string | null;
  readonly technician_name: string | null;
  readonly last_message_at: string;
  readonly opened_at: string;
  readonly asked_for_person_at: string | null;
  readonly last_inbound_at: string | null;
  readonly last_line: string | null;
  readonly last_reply_at: string | null;
}

/** When the client last wrote, unanswered since; null when nothing waits on us. */
const waitingSince = (row: ListRow): string | null =>
  row.state === "open" && row.last_inbound_at !== null && (row.last_reply_at ?? "") < row.last_inbound_at
    ? row.last_inbound_at
    : null;

/** Whether a chat waiting on us asked for a person since it opened, with no reply of ours since. */
const askedForPerson = (row: ListRow): boolean => {
  const asked = row.asked_for_person_at ?? "";
  return waitingSince(row) !== null && asked >= row.opened_at && asked > (row.last_reply_at ?? "");
};

/** What the inbox reads each chat against: the Care hours, and who covers whom today. */
export interface InboxContext {
  readonly hours: CareHours;
  readonly cover: ReadonlyMap<string, string>;
}

function rowOf(row: ListRow, { hours, cover }: InboxContext): ConversationRow {
  const since = waitingSince(row);
  return {
    id: row.id,
    person: row.person_id === null ? null : { id: row.person_id, name: row.name ?? "" },
    mobile: row.mobile_e164,
    state: row.state,
    care_person: row.care_person,
    care_name: row.care_name,
    covered_by: row.care_person === null ? null : (cover.get(row.care_person) ?? null),
    technician: row.technician_id === null ? null : { id: row.technician_id, name: row.technician_name ?? "" },
    last_message_at: row.last_message_at,
    asked_for_person: askedForPerson(row),
    last_line: row.last_line,
    waiting_since: since,
    reply_by: since === null ? null : replyBy(new Date(since), hours).toISOString(),
  };
}

/** A page of a view, asked for: by whom, the client's name or number searched for, and where the last page ended. */
export interface InboxAsked {
  readonly view: InboxView;
  readonly me: string;
  readonly search?: string | undefined;
  /** The thread the last page ended on, as `nextBefore` gave it. */
  readonly before?: string | undefined;
  /**
   * The cities whose clients' threads alone are listed: the caller's reach, narrowed to a city asked for; every
   * thread when left out. A stranger's thread, in no city, only then.
   */
  readonly cities?: readonly string[] | undefined;
}

/** How many the chips count: waiting on us, the caller's own still open, and waiting on the client. */
export interface InboxCounts {
  readonly open: number;
  readonly mine: number;
  readonly waiting: number;
}

/**
 * The chips' counts, over the chats still open and the same search and city the list asks; a closed chat, and every
 * chat, are left uncounted, as the redesign draws them.
 */
export async function countConversations(
  db: D1Database,
  { me, search = "", cities }: Omit<InboxAsked, "view" | "before">,
  context: InboxContext,
): Promise<InboxCounts> {
  const covered = [...context.cover].filter(([, by]) => by === me).map(([off]) => off);
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(c.state = 'open'), 0) AS open, COALESCE(SUM(c.state = 'waiting'), 0) AS waiting,
         COALESCE(SUM(o.email IN (SELECT value FROM json_each(?1))), 0) AS mine
       FROM conversations c LEFT JOIN people p ON p.id = c.person_id LEFT JOIN care_owners o ON o.person_id = c.person_id
       WHERE c.state IN ('open', 'waiting')
         AND (?2 = '' OR instr(lower(p.name), lower(?2)) > 0 OR (?3 <> '' AND instr(c.mobile_e164, ?3) > 0))
         AND ${idWithinReach("client", "c.person_id", "?4")}`,
    )
    .bind(
      JSON.stringify([me, ...covered]),
      search.trim(),
      search.replace(/\D/g, ""),
      cities === undefined ? null : JSON.stringify(cities),
    )
    .first<InboxCounts>();
  return row ?? { open: 0, mine: 0, waiting: 0 };
}

interface InboxPage {
  readonly conversations: ConversationRow[];
  /** Where the next page starts; null when this one is the last. */
  readonly nextBefore: string | null;
}

/** A thread's place in the list: when it last moved, then its id, for two that moved at the same moment. */
const placeOf = (row: ListRow) => `${row.last_message_at}_${row.id}`;

/**
 * A page of the threads of a view, the latest first; "mine" is the open and waiting threads of `me`'s clients, and of
 * the clients of whoever `me` covers today. A search finds a client's name, or a number, anywhere in it.
 */
export async function listConversations(
  db: D1Database,
  { view, me, search = "", before, cities }: InboxAsked,
  context: InboxContext,
): Promise<InboxPage> {
  const covered = [...context.cover].filter(([, by]) => by === me).map(([off]) => off);
  const [beforeAt = null, beforeId = null] = before === undefined ? [] : before.split("_");
  const digits = search.replace(/\D/g, "");
  const { results } = await db
    .prepare(
      `SELECT c.id, c.person_id, p.name, c.mobile_e164, c.state, o.email AS care_person,
         (SELECT n.name FROM care_names n WHERE n.email = o.email) AS care_name, t.id AS technician_id,
         t.name AS technician_name, c.last_message_at, c.opened_at, c.asked_for_person_at,
         c.last_inbound_at,
         COALESCE(
           (SELECT m.text FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction <> 'note'
              AND m.author <> ?4 AND m.menu IS NULL ORDER BY m.sent_at DESC LIMIT 1),
           (SELECT m.text FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction = 'in'
              ORDER BY m.sent_at DESC LIMIT 1)) AS last_line,
         (SELECT MAX(m.sent_at) FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction = 'out'
            AND m.author <> ?4 AND COALESCE(m.delivery, 'sent') = 'sent') AS last_reply_at
       FROM conversations c LEFT JOIN people p ON p.id = c.person_id LEFT JOIN care_owners o ON o.person_id = c.person_id
         LEFT JOIN technicians t ON t.mobile_e164 = c.mobile_e164 AND t.active = 1
       WHERE (?1 = 'all' OR c.state = ?1
           OR (?1 = 'mine' AND o.email IN (SELECT value FROM json_each(?3)) AND c.state <> 'closed'))
         AND (?5 = '' OR instr(lower(p.name), lower(?5)) > 0 OR (?6 <> '' AND instr(c.mobile_e164, ?6) > 0))
         AND (?7 IS NULL OR (c.last_message_at, c.id) < (?7, ?8))
         AND ${idWithinReach("client", "c.person_id", "?9")}
       ORDER BY c.last_message_at DESC, c.id DESC LIMIT ?2`,
    )
    .bind(
      view,
      PAGE_THREADS + 1,
      JSON.stringify([me, ...covered]),
      AUTO_REPLY,
      search.trim(),
      digits,
      beforeAt,
      beforeId,
      cities === undefined ? null : JSON.stringify(cities),
    )
    .all<ListRow>();
  const page = results.slice(0, PAGE_THREADS);
  const last = page.at(-1);
  return {
    conversations: page.map((row) => rowOf(row, context)),
    nextBefore: results.length > PAGE_THREADS && last !== undefined ? placeOf(last) : null,
  };
}

/** One entry of a thread: a chat message, or one of our automatic messages to the client. */
type ThreadItem =
  | {
      readonly kind: "in" | "out" | "note";
      readonly at: string;
      readonly author: string;
      readonly text: string | null;
      /** For a reply: sent, or failed; null for the client's messages and notes. */
      readonly delivery: "sent" | "failed" | null;
      /** For a reply, when WhatsApp delivered it and when the client read it; null until then, and for the rest. */
      readonly delivered_at: string | null;
      readonly read_at: string | null;
      /** For a reply WhatsApp refused after it was sent, its code; null for the rest. */
      readonly refusal: { readonly code: string | null } | null;
    }
  | {
      /** A button of the WhatsApp menu, pressed. */
      readonly kind: "press";
      readonly at: string;
      readonly button: MenuPress;
    }
  | {
      readonly kind: "auto";
      readonly at: string;
      /** The message's kind, as outbound_messages names it, "visit_reminder", or which of the menu's it was. */
      readonly message: string;
      readonly state: string;
      readonly delivered_at: string | null;
      readonly read_at: string | null;
    };

/** What the client wrote, our reply or a note. */
type SaidItem = Extract<ThreadItem, { kind: "in" | "out" | "note" }>;

/** The WhatsApp menu's messages, as a thread names each. */
const MENU_MESSAGE_KINDS: Readonly<Record<MenuMessage, string>> = {
  language: "language_buttons",
  menu: "menu",
  book: "book_consultation",
  look: "see_your_new_look",
  talk: "talk_to_us",
};

/** A chat message as its thread shows it: words, or the WhatsApp menu's message or button that `menu` says it was. */
function itemOf(message: Omit<SaidItem, "refusal"> & { failure: string | null; menu: string | null }): ThreadItem {
  const { failure, menu, ...item } = message;
  const button = MENU_PRESSES.find((each) => each === menu);
  if (item.kind === "in" && button !== undefined) return { kind: "press", at: item.at, button };
  const sent = MENU_MESSAGES.find((each) => each === menu);
  if (item.kind === "out" && sent !== undefined) {
    const { at, delivered_at, read_at } = item;
    return {
      kind: "auto",
      at,
      message: MENU_MESSAGE_KINDS[sent],
      state: item.delivery ?? "sent",
      delivered_at,
      read_at,
    };
  }
  return { ...item, refusal: refusalOf(failure) };
}

export interface Thread {
  readonly conversation: ConversationRow;
  readonly items: ThreadItem[];
  /**
   * The reason Care's close opens on: the latest report the issue log of the client on the chat's number reads open, by
   * its category; null for none.
   */
  readonly close_reason: CloseReason | null;
  /**
   * That report's category where it is about the hair system the client wears, which the close asks whether it failed
   * (docs/decisions/0273-why-a-hair-system-failed.md); null for none.
   */
  readonly piece_report: PieceReport | null;
}

/** The reports about the hair system itself, which may mean it failed. */
export const PIECE_REPORTS = ["edges_lifting", "shedding", "colour"] as const satisfies readonly ProblemCategory[];
type PieceReport = (typeof PIECE_REPORTS)[number];

const isPieceReport = (category: ProblemCategory | null | undefined): category is PieceReport =>
  PIECE_REPORTS.some((each) => each === category);

/** Whether the client wears a hair system now: one on record fitted, and neither failed nor replaced. */
const wearsOne = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 FROM pieces WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL AND replaced_at IS NULL
         AND fitted_at IS NOT NULL LIMIT 1`,
    )
    .bind(personId)
    .first()) !== null;

/** How far back a thread reads, so a long-standing client's opens quickly. */
const THREAD_ITEMS = 300;

/**
 * A thread with its chat and our automatic messages to the client, in order; null for one we do not have. A thread
 * quiet a year has its older messages in its archive file (./chat-archive.ts), read with the rows.
 */
export async function conversationThread(
  db: D1Database,
  archive: R2Bucket,
  id: string,
  context: InboxContext,
): Promise<Thread | null> {
  const row = await db
    .prepare(
      `SELECT c.id, c.person_id, p.name, c.mobile_e164, c.state, o.email AS care_person,
         (SELECT n.name FROM care_names n WHERE n.email = o.email) AS care_name, t.id AS technician_id,
         t.name AS technician_name, c.last_message_at, c.opened_at, c.asked_for_person_at, c.archive_key,
         c.last_inbound_at, NULL AS last_line,
         (SELECT holder.id FROM people holder WHERE holder.mobile_e164 = c.mobile_e164) AS holder_id,
         (SELECT MAX(m.sent_at) FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction = 'out'
            AND m.author <> ?2 AND COALESCE(m.delivery, 'sent') = 'sent') AS last_reply_at
       FROM conversations c LEFT JOIN people p ON p.id = c.person_id LEFT JOIN care_owners o ON o.person_id = c.person_id
         LEFT JOIN technicians t ON t.mobile_e164 = c.mobile_e164 AND t.active = 1
       WHERE c.id = ?1`,
    )
    .bind(id, AUTO_REPLY)
    .first<ListRow & { archive_key: string | null; holder_id: string | null }>();
  if (row === null) return null;
  const { chat, auto } = await readAll(db, {
    chat: read<Omit<SaidItem, "refusal"> & { id: string; failure: string | null; menu: string | null }>(
      db
        .prepare(
          `SELECT id, direction AS kind, sent_at AS at, author, text, delivery, delivered_at, read_at, failure, menu
         FROM chat_messages WHERE conversation_id = ?1
         ORDER BY sent_at DESC LIMIT ?2`,
        )
        .bind(id, THREAD_ITEMS),
    ),
    auto: read<ThreadItem>(
      db
        .prepare(
          `SELECT 'auto' AS kind, COALESCE(sent_at, queued_at) AS at, kind AS message, state, delivered_at, read_at
         FROM outbound_messages WHERE person_id = ?1
           AND (state IN ('sent', 'queued') OR (state = 'failed' AND provider_message_id IS NOT NULL))
         ORDER BY created_at DESC LIMIT ?2`,
        )
        .bind(row.person_id, THREAD_ITEMS),
    ),
  });
  const inD1 = new Set(chat.map((message) => message.id));
  const archived = (await archivedMessages(archive, row.archive_key))
    .filter((message) => !inD1.has(message.id))
    .map(({ direction, sent_at, author, text, delivery, failure, menu }) =>
      itemOf({
        kind: direction,
        at: sent_at,
        author,
        text,
        delivery,
        delivered_at: null,
        read_at: null,
        failure,
        menu,
      }),
    );
  const said = chat.map(({ id: _id, ...message }) => itemOf(message));
  const items = [...archived, ...said, ...auto]
    .sort((one, other) => one.at.localeCompare(other.at))
    .slice(-THREAD_ITEMS);
  const { archive_key: _key, holder_id: holder, ...listed } = row;
  const [latest] = holder === null ? [] : await openReportsOf(db, holder);
  const closeReason =
    latest?.category === undefined || latest.category === null ? null : CLOSE_REASON_OF[latest.category];
  const category = latest?.category;
  const pieceReport = isPieceReport(category) && holder !== null && (await wearsOne(db, holder)) ? category : null;
  return {
    conversation: rowOf({ ...listed, last_line: null }, context),
    items,
    close_reason: closeReason,
    piece_report: pieceReport,
  };
}
