// What the tests of a message's new words (docs/decisions/0442-new-wording-goes-to-whatsapp.md) share: what they add to a
// text to change it, in each language, and a version of new words as WhatsApp's answers left it. All made up.

import { env } from "cloudflare:workers";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import { NOW } from "../basics.ts";

export const ENDING: Record<ChatLanguage, string> = { en: "See you soon.", hi: "जल्द मिलते हैं।" };

/** A text with one more line; a first Hindi one, which begins from the English, with its words put in Hindi. */
export const changed = (text: string, language: ChatLanguage): string =>
  `${language === "hi" && !/[\u0900-\u097F]/.test(text) ? text.replace(/[A-Za-z][A-Za-z' ]*/g, "नमस्ते ") : text}\n${ENDING[language]}`;

interface Words {
  readonly message?: TemplateName;
  readonly version?: number;
  readonly en?: string;
  readonly hi?: string;
  readonly category?: string;
  readonly buttons?: string;
  readonly takes?: string;
}

/** A version of a message's new words, each language where WhatsApp has it; its name is the message's and the version. */
export async function words(given: Words = {}): Promise<string> {
  const { message = "consultation_booked_v1", version = 1, en = "passed", hi = "passed", category = "utility" } = given;
  const { buttons = "[]", takes = "[1]" } = given;
  const name = `${message}_w${String(version)}_abc`;
  const text = (language: string, body: string, status: string) =>
    env.DB.prepare(
      `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    ).bind(name, language, body, takes, buttons, status);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO message_wordings (id, message, version, name, category, image_header, revision, created_at)
       VALUES (?1, ?2, ?3, ?1, ?4, 0, ?1, ?5)`,
    ).bind(name, message, version, category, NOW.toISOString()),
    text("en", `New ${String(version)}, {{1}}.`, en),
    text("hi", `नया ${String(version)}, {{1}}.`, hi),
  ]);
  return name;
}
