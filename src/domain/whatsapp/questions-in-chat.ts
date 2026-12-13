// The questions before a visit in the chat (docs/decisions/0385-the-questions-before-a-visit.md): asked once a visit is
// booked in our form inside WhatsApp, and again by Answer here, pressed on the evening's message. The chat sends the form
// inside WhatsApp, or, where there is none or WhatsApp refuses it, the app's page.

import { CLIENT_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import { QUESTIONS_WORDS } from "../../config/questions-form.ts";
import type { Settings } from "../../config/settings.ts";
import { MENU_WORDS, type ChatLanguage, type NamedMessage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import type { HairQuestions } from "../../policy/hair-profile.ts";
import { isMessageHeldBack } from "../../policy/staging-test-records.ts";
import { MENU_MOST_A_DAY } from "../../policy/whatsapp-menu.ts";
import type { MessagingProvider, SendResult } from "../../providers/messaging/index.ts";
import { keepAutoReply } from "../care/after-hours.ts";
import { LOGIN_CODE } from "../care/automatic-messages.ts";
import { hairQuestionsFor } from "../clients/hair-profiles.ts";
import { hairQuestionsNow, isAskedBefore } from "../visits/hair-questions.ts";
import type { BookedChat, BookedContext } from "./after-booking.ts";
import { formToken } from "./form-token.ts";
import type { MenuContext, MenuForm } from "./menu.ts";
import { questionsFormOpens } from "./questions-form.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

/** What asking them in a chat needs. */
export interface AskContext {
  readonly db: D1Database;
  readonly now: Date;
  readonly environment: EnvironmentName;
  readonly messaging: MessagingProvider;
}

export interface QuestionsContext extends MenuContext {
  /** The questions' form inside WhatsApp; null where there is none for them. */
  readonly questionsForm: (mobileE164: string, language: ChatLanguage) => Promise<MenuForm | null>;
}

/** The questions' form inside WhatsApp, to send to a number; null where the environment has none. */
export async function questionsFormFor(
  settings: Settings,
  to: { readonly mobileE164: string; readonly language: ChatLanguage },
  now: Date,
): Promise<MenuForm | null> {
  const id = settings.messaging.msg91?.forms?.questions?.[to.language];
  if (id === undefined) return null;
  return { id, token: await formToken(settings.tryon.linkSigningKey, { form: "questions", ...to }, now) };
}

/** A press of Answer here: whose, and in the language the button is in. */
interface AnswerHere {
  readonly personId: string;
  readonly mobileE164: string;
  readonly language: ChatLanguage;
}

/** WhatsApp reports the press as the button's words. */
const LANGUAGE_OF_BUTTON: ReadonlyMap<string, ChatLanguage> = new Map([
  [QUESTIONS_WORDS.en.answerHere, "en"],
  [QUESTIONS_WORDS.hi.answerHere, "hi"],
]);

/** Answer here, where a message pressed it; null for any other, and from a number the questions were never sent to. */
export async function answerHerePressed(
  { db, messaging, messagingSettings: settings }: QuestionsContext,
  { mobileE164, text }: { readonly mobileE164: string; readonly text: string },
): Promise<AnswerHere | null> {
  const language = LANGUAGE_OF_BUTTON.get(text.trim());
  if (language === undefined || messaging.buttons === undefined || messaging.reply === undefined) return null;
  if (!settings.enabled) return null;
  const person = await db
    .prepare(
      `SELECT p.id, p.test_record FROM people p
       WHERE p.id = ${personOfNumberSql("?1")}
         AND EXISTS (SELECT 1 FROM appointments a JOIN outbound_messages m ON m.subject_id = a.id
           WHERE a.person_id = p.id AND m.kind IN ('hair_questions', 'visit_reminder') AND m.state = 'sent'
             AND ${isAskedBefore("a")})`,
    )
    .bind(mobileE164)
    .first<{ id: string; test_record: number }>();
  if (person === null) return null;
  if (isMessageHeldBack(settings, { automatic: true, testRecord: person.test_record === 1, mobileE164 })) return null;
  return { personId: person.id, mobileE164, language };
}

/** What the chat was sent. */
interface Sent {
  readonly text: string;
  readonly buttons: string[];
  readonly result: SendResult | undefined;
  readonly menu: NamedMessage;
}

/** The questions left, sent: the form, or the app's page. */
async function ask(
  { messaging, environment }: AskContext,
  { mobileE164, language }: Pick<AnswerHere, "mobileE164" | "language">,
  { left, form }: { readonly left: HairQuestions; readonly form: MenuForm | null },
): Promise<Sent> {
  const { chat } = QUESTIONS_WORDS[language];
  const page = `${CLIENT_ORIGIN[environment]}/questions`;
  if (form !== null) {
    const onComputer = MENU_WORDS[language].onComputer.replace("{page}", page.replace(/^https?:\/\//, ""));
    const text = `${chat.text}\n${onComputer}`;
    const opens = questionsFormOpens(left);
    const buttons = { kind: "form", title: chat.form, formId: form.id, token: form.token, ...opens } as const;
    const result = await messaging.buttons?.(mobileE164, { text, buttons });
    // One that may have gone is not followed by the page.
    if (result !== undefined && (result.ok || result.unconfirmed === true)) {
      return { text, buttons: [chat.form], result, menu: "questions" };
    }
  }
  const buttons = { kind: "link", title: chat.app, url: page } as const;
  const result = await messaging.buttons?.(mobileE164, { text: chat.text, buttons });
  return { text: chat.text, buttons: [chat.app], result, menu: "questions" };
}

/** What the press is answered with, sent: the questions left, or that we have all we need. */
async function answer(context: QuestionsContext, pressed: AnswerHere): Promise<Sent> {
  const { personId, mobileE164, language } = pressed;
  const left = await hairQuestionsFor(context.db, personId);
  if (left !== null) return ask(context, pressed, { left, form: await context.questionsForm(mobileE164, language) });
  const text = QUESTIONS_WORDS[language].chat.nothingLeft;
  return { text, buttons: [], result: await context.messaging.reply?.(mobileE164, text), menu: "no_questions" };
}

/** Keeps in the chat what it was sent, a moment after what it follows, so the chat reads in order. */
async function keep({ db, now }: AskContext, conversationId: string, sent: Sent): Promise<void> {
  const { text, buttons, result, menu } = sent;
  if (result === undefined) return;
  await keepAutoReply(db, { conversationId, text, buttons, result, at: new Date(now.getTime() + 1), menu });
}

/** Asks them in the chat a visit was booked in, where any is left; nothing for a visit they are not asked before. */
export async function askOnceBooked(context: BookedContext, chat: BookedChat): Promise<void> {
  const { db, now, settings, log } = context;
  const left = await hairQuestionsNow(db, chat.person_id, now);
  if (left === null) return;
  const to = { mobileE164: chat.mobile_e164, language: chat.language };
  const sent = await ask(context, to, { left, form: await questionsFormFor(settings, to, now) });
  if (sent.result?.ok === false) log.warn("questions_not_asked", { detail: sent.result.detail });
  await keep(context, chat.id, sent);
}

/** Answers the press, and keeps the answer in the chat; only so many a day, as the menu's are. */
export async function sendQuestions(context: QuestionsContext, pressed: AnswerHere): Promise<void> {
  const { db, now } = context;
  const chat = await db
    .prepare(
      `SELECT c.id FROM conversations c
       WHERE c.mobile_e164 = ?1
         AND (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id AND m.sent_at > ?2
                AND m.direction = 'out' AND m.menu <> '${LOGIN_CODE}') < ?3`,
    )
    .bind(pressed.mobileE164, new Date(now.getTime() - DAY_MS).toISOString(), MENU_MOST_A_DAY)
    .first<{ id: string }>();
  if (chat === null) return;
  await keep(context, chat.id, await answer(context, pressed));
}
