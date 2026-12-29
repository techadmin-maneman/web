// One thread of the Care inbox (docs/decisions/0129-the-care-inbox.md): what the client wrote and the buttons they
// pressed, our replies and notes, and every automatic message of ours in full beside them, read from outbound_messages
// so nothing is copied (docs/decisions/0388-every-message-in-the-chat.md); with the calls they made to us among them
// (docs/decisions/0470-calls-to-us.md).

import { z } from "zod";
import { AUTO_REPLY } from "./after-hours.ts";
import { archivedMessages } from "./chat-archive.ts";
import { photosByMessage, photosOfMessages, type PhotoShown } from "./chat-photos.ts";
import { LOGIN_CODE } from "./automatic-messages.ts";
import { CHAT_COLUMNS, CHATS, rowOf, type ChatRow, type ConversationRow, type InboxContext } from "./inbox.ts";
import { openReportsOf } from "./issue-log.ts";
import { CLOSE_REASON_OF, type CloseReason } from "./replies.ts";
import { priorityColumns, visitBounds } from "./waiting-chats.ts";
import { CHAT_PRESSES, NAMED_MESSAGES, type ChatPress, type NamedMessage } from "../../config/whatsapp-menu.ts";
import { cameOfCall, type CameOfCall, type CameOfCallRow, cameOfCallSql, toldLateOf } from "../calls/came-of-calls.ts";
import { toldToUs, toldToUsSql, type CallToUs, type ToldToUsRow } from "../calls/told-of-calls.ts";
import { instagramAccountOf } from "../../lib/instagram-account.ts";
import { read, readAll } from "../../lib/read-all.ts";
import { captionOf } from "../../policy/chat-photos.ts";
import { refusalOf, UNCONFIRMED } from "../../policy/message-refusals.ts";
import type { ProblemCategory } from "../../policy/problems.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

/** One entry of a thread: a chat message, one of our automatic messages to the client, or a call they made to us. */
type ThreadItem =
  | {
      readonly kind: "in" | "out" | "note";
      readonly at: string;
      readonly author: string;
      readonly text: string | null;
      /** For a reply: sent, failed, or "unconfirmed" where no answer came, so it may have gone; null for the rest. */
      readonly delivery: "sent" | "failed" | "unconfirmed" | null;
      /** For a reply, when WhatsApp delivered it and when the client read it; null until then, and for the rest. */
      readonly delivered_at: string | null;
      readonly read_at: string | null;
      /** For a reply WhatsApp refused after it was sent, its code; null for the rest. */
      readonly refusal: { readonly code: string | null } | null;
      /** The photograph in it: once kept, the text is its caption alone, "" for none. Null for words alone. */
      readonly photo: PhotoShown | null;
    }
  | {
      /** A button pressed: one of the WhatsApp menu's, or Answer here. */
      readonly kind: "press";
      readonly at: string;
      readonly button: ChatPress;
      /** The button's words, as they read on the client's phone; null once erased. */
      readonly text: string | null;
    }
  | {
      readonly kind: "auto";
      readonly at: string;
      /** The message's kind, as outbound_messages names it, "visit_reminder", or the thread's own name for one. */
      readonly message: string;
      /** Its words as they went; null for one not gone yet, one sent before its words were kept, and once erased. */
      readonly text: string | null;
      /** The words on its buttons. */
      readonly buttons: string[];
      readonly state: string;
      readonly delivered_at: string | null;
      readonly read_at: string | null;
    }
  | (CallToUs & CameOfCall & { readonly kind: "call_to_us"; readonly id: string; readonly at: string });

/** What the client wrote, our reply or a note. */
type SaidItem = Extract<ThreadItem, { kind: "in" | "out" | "note" }>;
type AutoItem = Extract<ThreadItem, { kind: "auto" }>;

/** The WhatsApp menu's messages, by the kind a thread gives each. */
const NAMED_MESSAGE_KINDS: Readonly<Record<NamedMessage, string>> = {
  language: "language_buttons",
  menu: "menu",
  book: "book_consultation",
  look: "see_your_new_look",
  talk: "talk_to_us",
  building: "building_asked_for",
  questions: "questions_to_answer",
  no_questions: "no_questions_left",
};

/** The kind of an automatic message kept in the chat itself: the menu's, a login code's, or the after-hours answer. */
function kindOf(menu: string | null): string {
  if (menu === LOGIN_CODE) return LOGIN_CODE;
  const sent = NAMED_MESSAGES.find((each) => each === menu);
  return sent === undefined ? "after_hours" : NAMED_MESSAGE_KINDS[sent];
}

const buttonsOf = (kept: string | null): string[] =>
  kept === null ? [] : z.array(z.string()).catch([]).parse(JSON.parse(kept));

interface ChatMessage extends Omit<SaidItem, "refusal" | "photo" | "delivery"> {
  readonly delivery: "sent" | "failed" | null;
  readonly failure: string | null;
  readonly menu: string | null;
  readonly buttons: string | null;
}

/**
 * A chat message as its thread shows it: words, with the photograph that came or went with them; a button pressed; or an
 * automatic message of ours.
 */
function itemOf({ failure, menu, buttons, ...item }: ChatMessage, photo: PhotoShown | null): ThreadItem {
  const { at, text, delivered_at, read_at } = item;
  const button = CHAT_PRESSES.find((each) => each === menu);
  if (item.kind === "in" && button !== undefined) return { kind: "press", at, button, text };
  // One of ours with neither a name nor words was erased, and reads as any other does.
  if (item.kind === "out" && (menu !== null || (item.author === AUTO_REPLY && text !== null))) {
    return {
      kind: "auto",
      at,
      message: kindOf(menu),
      text,
      buttons: buttonsOf(buttons),
      state: item.delivery ?? "sent",
      delivered_at,
      read_at,
    };
  }
  // The line that says a photograph came stays until there is one to show.
  const caption = photo?.state === "kept" && text !== null ? captionOf(text) : null;
  const delivery = failure?.startsWith(UNCONFIRMED) === true ? "unconfirmed" : item.delivery;
  return { ...item, delivery, text: caption ?? text, refusal: refusalOf(failure), photo };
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

/** When the tasks a call led to are read, and the days one lapses after. */
interface AsOf {
  readonly now: Date;
  readonly lapseDays: number;
}
type CallRow = ToldToUsRow & CameOfCallRow & { readonly at: string };

/** The calls they made to us, each saying what the Timeline says of it. */
async function callsSaid(db: D1Database, personId: string | null, calls: readonly CallRow[], asOf: AsOf) {
  if (personId === null || calls.length === 0) return [];
  const told = await toldLateOf(db, personId, asOf);
  return calls.map((call) => ({
    ...{ kind: "call_to_us" as const, id: call.id, at: call.at },
    ...toldToUs(call),
    ...cameOfCall(call, told),
  }));
}

/**
 * A thread with its chat and our automatic messages to the client, in order; null for one we do not have. A thread
 * quiet a year has its older messages in its archive file (./chat-archive.ts), read with the rows.
 */
export async function conversationThread(
  db: D1Database,
  archive: R2Bucket,
  id: string,
  context: InboxContext & AsOf,
): Promise<Thread | null> {
  const row = await db
    .prepare(
      `SELECT ${CHAT_COLUMNS}, NULL AS last_line, NULL AS last_message, ${priorityColumns("c", "?2", "?3")}, c.archive_key,
         ${personOfNumberSql("c.mobile_e164")} AS holder_id
       FROM ${CHATS} WHERE c.id = ?1`,
    )
    .bind(id, ...visitBounds(context.today))
    .first<ChatRow & { archive_key: string | null; holder_id: string | null }>();
  if (row === null) return null;
  const { chat, auto, calls, photographs } = await readAll(db, {
    photographs: photosOfMessages(db, id),
    chat: read<ChatMessage & { id: string }>(
      db
        .prepare(
          `SELECT id, direction AS kind, sent_at AS at, author, text, delivery, delivered_at, read_at, failure, menu,
             buttons
         FROM chat_messages WHERE conversation_id = ?1
         ORDER BY sent_at DESC, rowid DESC LIMIT ?2`,
        )
        .bind(id, THREAD_ITEMS),
    ),
    auto: read<Omit<AutoItem, "buttons"> & { buttons: string | null }>(
      db
        .prepare(
          `SELECT 'auto' AS kind, COALESCE(sent_at, queued_at) AS at, kind AS message, text, buttons, state,
             delivered_at, read_at
         FROM outbound_messages WHERE person_id = ?1
           AND (state IN ('sent', 'queued') OR (state = 'failed' AND provider_message_id IS NOT NULL))
         ORDER BY created_at DESC LIMIT ?2`,
        )
        // They go on WhatsApp, and stand in the chat there.
        .bind(instagramAccountOf(row.mobile_e164) === null ? row.person_id : null, THREAD_ITEMS),
    ),
    calls: read<CallRow>(
      db
        .prepare(
          `SELECT c.id, c.placed_at AS at, ${toldToUsSql("c")}, ${cameOfCallSql("c")} FROM calls c
           WHERE c.person_id = ?1 AND c.made_to_us = 1 ORDER BY c.placed_at DESC LIMIT ?2`,
        )
        .bind(row.person_id, THREAD_ITEMS),
    ),
  });
  const photos = photosByMessage(photographs);
  const inD1 = new Set(chat.map((message) => message.id));
  const archived = (await archivedMessages(archive, row.archive_key))
    .filter((message) => !inD1.has(message.id))
    .map(({ id: own, direction: kind, sent_at: at, author, text, delivery, failure, menu, buttons }) =>
      itemOf(
        { kind, at, author, text, delivery, delivered_at: null, read_at: null, failure, menu, buttons },
        photos.get(own) ?? null,
      ),
    );
  // Turned to the order they were kept in: their message and our answer to it share an instant, theirs first.
  const said = chat.map(({ id: own, ...message }) => itemOf(message, photos.get(own) ?? null)).reverse();
  const automatic = auto.map((message): AutoItem => ({ ...message, buttons: buttonsOf(message.buttons) }));
  const calledUs = await callsSaid(db, row.person_id, calls, context);
  const items = [...archived, ...said, ...automatic, ...calledUs]
    .sort((one, other) => one.at.localeCompare(other.at))
    .slice(-THREAD_ITEMS);
  const { archive_key: _key, holder_id: holder, ...listed } = row;
  const [latest] = holder === null ? [] : await openReportsOf(db, holder);
  const closeReason =
    latest?.category === undefined || latest.category === null ? null : CLOSE_REASON_OF[latest.category];
  const category = latest?.category;
  const pieceReport = isPieceReport(category) && holder !== null && (await wearsOne(db, holder)) ? category : null;
  return {
    conversation: rowOf(listed, context),
    items,
    close_reason: closeReason,
    piece_report: pieceReport,
  };
}
