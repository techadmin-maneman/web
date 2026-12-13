// Answer here, pressed on the questions the evening before a visit (docs/decisions/0385-the-questions-before-a-visit.md):
// the chat answers with the form inside WhatsApp, or, where there is none or WhatsApp refuses it, with the app's page.

import { CLIENT_ORIGIN } from "../../config/environments.ts";
import { QUESTIONS_WORDS } from "../../config/questions-form.ts";
import { MENU_WORDS, type ChatLanguage, type NamedMessage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { isMessageHeldBack } from "../../policy/staging-test-records.ts";
import { MENU_MOST_A_DAY } from "../../policy/whatsapp-menu.ts";
import type { SendResult } from "../../providers/messaging/index.ts";
import { keepAutoReply } from "../care/after-hours.ts";
import { LOGIN_CODE } from "../care/automatic-messages.ts";
import { hairQuestionsFor } from "../clients/hair-profiles.ts";
import type { MenuContext, MenuForm } from "./menu.ts";
import { questionsFormOpens } from "./questions-form.ts";

export interface QuestionsContext extends MenuContext {
  /** The questions' form inside WhatsApp; null where there is none for them. */
  readonly questionsForm: (mobileE164: string, language: ChatLanguage) => Promise<MenuForm | null>;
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
       WHERE p.mobile_e164 = ?1 AND p.erased_at IS NULL
         AND EXISTS (SELECT 1 FROM appointments a JOIN outbound_messages m ON m.subject_id = a.id
           WHERE a.person_id = p.id AND m.kind = 'hair_questions' AND m.state = 'sent')`,
    )
    .bind(mobileE164)
    .first<{ id: string; test_record: number }>();
  if (person === null) return null;
  if (isMessageHeldBack(settings, { automatic: true, testRecord: person.test_record === 1, mobileE164 })) return null;
  return { personId: person.id, mobileE164, language };
}

/** What the press is answered with, sent: the form, or the app's page; or that we have all we need. */
async function send(
  context: QuestionsContext,
  { personId, mobileE164, language }: AnswerHere,
): Promise<{
  readonly text: string;
  readonly buttons: string[];
  readonly result: SendResult | undefined;
  readonly menu: NamedMessage;
}> {
  const { db, messaging, environment } = context;
  const { chat } = QUESTIONS_WORDS[language];
  const left = await hairQuestionsFor(db, personId);
  if (left === null) {
    const result = await messaging.reply?.(mobileE164, chat.nothingLeft);
    return { text: chat.nothingLeft, buttons: [], result, menu: "no_questions" };
  }
  const page = `${CLIENT_ORIGIN[environment]}/questions`;
  const form = await context.questionsForm(mobileE164, language);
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
  const { text, buttons, result, menu } = await send(context, pressed);
  if (result === undefined) return;
  // A moment after what it answers, so the chat reads in order.
  const at = new Date(now.getTime() + 1);
  await keepAutoReply(db, { conversationId: chat.id, text, buttons, result, at, menu });
}
