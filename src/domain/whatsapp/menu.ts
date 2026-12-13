// The WhatsApp menu (docs/decisions/0375-the-whatsapp-menu.md): someone new who writes to our number chooses English or
// Hindi, then a button: book a consultation, see their new look, or talk to us. What they write is in the Care inbox
// all the same, and once Care have the chat the menu leaves it to them. Someone with a visit or a payment, or one of our
// technicians, never sees it.

import { isPersonName } from "@maneman/web-kit/names";
import { PUBLIC_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import type { MessagingSettings } from "../../config/settings.ts";
import {
  buttonId,
  CHOOSE_LANGUAGE,
  LANGUAGE_BUTTONS,
  MENU_PAGES,
  MENU_PICTURE,
  MENU_WORDS,
  type ChatLanguage,
  type MenuMessage,
  type MenuPress,
} from "../../config/whatsapp-menu.ts";
import type { CareHours } from "../../policy/care-hours.ts";
import { noLookWords } from "../../policy/look-words.ts";
import { isMessageHeldBack } from "../../policy/staging-test-records.ts";
import {
  cameFor,
  careHoursWords,
  languageChosen,
  MENU_MOST_A_DAY,
  MENU_ONCE_MS,
  menuAnswer,
  pressOf,
} from "../../policy/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import type { ButtonsMessage, MessagingProvider, SendResult } from "../../providers/messaging/index.ts";
import { keepAutoReply } from "../care/after-hours.ts";
import { buttonWords, LOGIN_CODE } from "../care/automatic-messages.ts";
import { careHaveIt } from "../care/chat-opened.ts";
import { bookingFormOpens } from "./booking-form.ts";
import { lookFormOpens } from "./look-form.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

/** What the menu needs: the database, the time, whether ops have it on, and the way to answer. */
export interface MenuContext {
  readonly db: D1Database;
  readonly now: Date;
  readonly environment: EnvironmentName;
  readonly messaging: MessagingProvider;
  readonly messagingSettings: MessagingSettings;
  readonly careHours: () => Promise<CareHours>;
  readonly menuOn: () => Promise<boolean>;
  /** The booking form inside WhatsApp; null where there is none for them. */
  readonly bookingForm: (mobileE164: string, language: ChatLanguage) => Promise<MenuForm | null>;
  /** The try-on form inside WhatsApp, or why they get no look now; null where there is neither. */
  readonly lookForm: (mobileE164: string, language: ChatLanguage) => Promise<MenuForm | NoLook | null>;
}

/** A form inside WhatsApp, by its ID, and the token to send it with. */
export interface MenuForm {
  readonly id: string;
  readonly token: string;
}

/** Why a number gets no look now, and the days between one look and the next. */
interface NoLook {
  readonly noLook: "sent" | "on_its_way" | "too_many";
  readonly days: number;
}

/** What the menu makes of a message from someone it is for. */
export interface MenuTurn {
  /** The button they pressed; null for words of their own. */
  readonly press: MenuPress | null;
  /** What to answer with; null where the chat is Care's. */
  readonly answer: MenuMessage | null;
  /** The language they chose, now or before; null until they do. */
  readonly language: ChatLanguage | null;
}

interface Sender {
  readonly known: number;
  readonly test_record: number;
  readonly language: ChatLanguage | null;
  readonly with_care: number;
  readonly menu_sent: string | null;
  /** What they last wrote; null where they last pressed a button, or never wrote. */
  readonly last_words: string | null;
}

/** Who is writing: whether they are a client or a technician, and how their chat stands. */
const senderOf = (db: D1Database, mobileE164: string) =>
  db
    .prepare(
      `SELECT (holder.client_since IS NOT NULL OR linked.client_since IS NOT NULL OR t.id IS NOT NULL) AS known,
         (COALESCE(holder.test_record, 0) = 1 OR COALESCE(linked.test_record, 0) = 1) AS test_record,
         c.language, c.menu_sent, COALESCE(${careHaveIt("c")}, 0) AS with_care,
         (SELECT CASE WHEN m.menu IS NULL THEN m.text END FROM chat_messages m
            WHERE m.conversation_id = c.id AND m.direction = 'in' ORDER BY m.sent_at DESC LIMIT 1) AS last_words
       FROM (SELECT ?1 AS mobile_e164) n
         LEFT JOIN conversations c ON c.mobile_e164 = n.mobile_e164
         LEFT JOIN people linked ON linked.id = c.person_id
         LEFT JOIN people holder ON holder.id = ${personOfNumberSql("n.mobile_e164")}
         LEFT JOIN technicians t ON t.mobile_e164 = n.mobile_e164 AND t.active = 1`,
    )
    .bind(mobileE164)
    .first<Sender>();

/** What the menu makes of a message, before it is filed; null where the menu is not for its sender, or cannot go. */
export async function menuTurn(
  context: MenuContext,
  written: { readonly mobileE164: string; readonly text: string; readonly button?: string | null },
): Promise<MenuTurn | null> {
  const { messaging, messagingSettings: settings } = context;
  if (messaging.buttons === undefined || messaging.reply === undefined || !settings.enabled) return null;
  if (!(await context.menuOn())) return null;
  const sender = await senderOf(context.db, written.mobileE164);
  if (sender === null || sender.known === 1) return null;
  const { mobileE164 } = written;
  if (isMessageHeldBack(settings, { automatic: true, testRecord: sender.test_record === 1, mobileE164 })) return null;
  const withCare = sender.with_care === 1;
  const press = pressOf(written, { withCare, menuSent: sender.menu_sent !== null });
  const reason = cameFor(press === null ? written.text : sender.last_words);
  return {
    press,
    answer: menuAnswer({ press, language: sender.language, withCare, cameFor: reason }),
    language: languageChosen(press) ?? sender.language,
  };
}

/** One of the menu's messages: its words, and its buttons; none for words alone. */
async function messageOf(
  context: MenuContext,
  answer: MenuMessage,
  chosen: ChatLanguage | null,
): Promise<Pick<ButtonsMessage, "text" | "picture"> & Partial<Pick<ButtonsMessage, "buttons">>> {
  if (answer === "language") {
    const replies = (["english", "hindi"] as const).map((press) => ({
      id: buttonId(press),
      title: LANGUAGE_BUTTONS[press],
    }));
    const text = chosen === null ? CHOOSE_LANGUAGE.first : CHOOSE_LANGUAGE.again;
    return { text, buttons: { kind: "replies", replies } };
  }
  const language = chosen ?? "en";
  const words = MENU_WORDS[language];
  if (answer === "talk") {
    return { text: words.talk.replace("{hours}", careHoursWords(await context.careHours(), language)) };
  }
  if (answer === "menu") {
    const replies = (["book", "look", "talk"] as const).map((press) => ({
      id: buttonId(press),
      title: words.buttons[press],
    }));
    return { text: words.menu, picture: MENU_PICTURE[context.environment], buttons: { kind: "replies", replies } };
  }
  const url = `${PUBLIC_ORIGIN[context.environment]}${MENU_PAGES[answer]}`;
  return { text: words[answer], buttons: { kind: "link", title: words.buttons[answer], url } };
}

/**
 * Book's or See your new look's answer inside WhatsApp: its form, with their name filled in; or why they get no look now.
 * Null where there is neither, and the answer is the site's page.
 */
async function insideMessage(
  context: MenuContext,
  { mobileE164, name }: Pick<MenuSend, "mobileE164" | "name">,
  answer: "book" | "look",
  language: ChatLanguage,
): Promise<ButtonsMessage | null> {
  const form = await (answer === "book" ? context.bookingForm : context.lookForm)(mobileE164, language);
  if (form === null) return null;
  if ("noLook" in form) {
    const { text, replies } = noLookWords(form.noLook, form.days, language);
    return { text, buttons: { kind: "replies", replies } };
  }
  const words = MENU_WORDS[language];
  const page = `${PUBLIC_ORIGIN[context.environment]}${MENU_PAGES[answer]}`.replace(/^https?:\/\//, "");
  const text = `${words[answer]}\n${words.onComputer.replace("{page}", page)}`;
  const known = name !== null && isPersonName(name) ? name.trim() : "";
  const opens = answer === "book" ? bookingFormOpens(known) : lookFormOpens(known);
  return {
    text,
    buttons: { kind: "form", title: words.buttons[answer], formId: form.id, token: form.token, ...opens },
  };
}

/** Says something in a chat, and keeps it there as automatic. */
export async function sayInChat(context: MenuContext, mobileE164: string, text: string): Promise<void> {
  const { db, messaging, messagingSettings } = context;
  if (messaging.reply === undefined || !messagingSettings.enabled) return;
  const chat = await db
    .prepare("SELECT id FROM conversations WHERE mobile_e164 = ?1")
    .bind(mobileE164)
    .first<{ id: string }>();
  if (chat === null) return;
  const result = await messaging.reply(mobileE164, text);
  await keepAutoReply(db, { conversationId: chat.id, text, result, at: context.now });
}

/** One of the menu's messages sent: as a form inside WhatsApp, or, where WhatsApp refuses that, as the site's page. */
async function send(
  context: MenuContext,
  menu: MenuSend,
): Promise<{ text: string; buttons: string[]; result: SendResult | undefined }> {
  const { messaging } = context;
  const { mobileE164, answer, language } = menu;
  const opensForm = answer === "book" || answer === "look";
  const inside = opensForm ? await insideMessage(context, menu, answer, language ?? "en") : null;
  const sent = inside === null ? undefined : await messaging.buttons?.(mobileE164, inside);
  // One that may have gone is not followed by the page.
  if (inside !== null && sent !== undefined && (sent.ok || sent.unconfirmed === true)) {
    return { text: inside.text, buttons: buttonWords(inside), result: sent };
  }
  const { text, picture, buttons } = await messageOf(context, answer, language);
  const result =
    buttons === undefined
      ? await messaging.reply?.(mobileE164, text)
      : await messaging.buttons?.(mobileE164, { text, buttons, ...(picture === undefined ? {} : { picture }) });
  return { text, buttons: buttons === undefined ? [] : buttonWords({ buttons }), result };
}

/** One of the menu's messages, to send: to whom, and in which language. */
interface MenuSend {
  readonly mobileE164: string;
  /** Their name on WhatsApp, where it is known. */
  readonly name: string | null;
  readonly answer: MenuMessage;
  readonly language: ChatLanguage | null;
}

/**
 * Sends one of the menu's messages and keeps it in the chat. Once in a while, so several messages written at once get
 * one answer, and only so many a day.
 */
export async function sendMenu(context: MenuContext, menu: MenuSend): Promise<void> {
  const { db, now } = context;
  const { mobileE164, answer, language } = menu;
  const chat = await db
    .prepare(
      `UPDATE conversations SET menu_sent = ?2, menu_sent_at = ?3
       WHERE mobile_e164 = ?1 AND (menu_sent IS NOT ?2 OR menu_sent_at <= ?4)
         AND (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = conversations.id AND m.sent_at > ?5
                AND m.direction = 'out' AND m.menu <> '${LOGIN_CODE}') < ?6
       RETURNING id`,
    )
    .bind(
      mobileE164,
      `${answer}:${language ?? ""}`,
      now.toISOString(),
      new Date(now.getTime() - MENU_ONCE_MS).toISOString(),
      new Date(now.getTime() - DAY_MS).toISOString(),
      MENU_MOST_A_DAY,
    )
    .first<{ id: string }>();
  if (chat === null) return;
  const { text, buttons, result } = await send(context, menu);
  if (result === undefined) return;
  // A moment after what it answers, so the chat reads in order.
  const at = new Date(now.getTime() + 1);
  await keepAutoReply(db, { conversationId: chat.id, text, buttons, result, at, menu: answer });
}
