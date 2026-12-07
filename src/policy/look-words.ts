// What the chat says of a try-on's look asked for inside WhatsApp (docs/decisions/0378-the-try-on-inside-whatsapp.md), in the
// language of its form: the look itself, why there is none, or that they have had it.

import { LOOK_WORDS, PHOTO_FAULTS, type LookFault } from "../config/look-form.ts";
import type { PresetId } from "../config/presets.ts";
import { buttonId, MENU_WORDS, type ChatLanguage } from "../config/whatsapp-menu.ts";

/** Buttons to answer with: the menu's own, or one of them in other words. */
interface Reply {
  readonly id: string;
  readonly title: string;
}

const menuReply = (press: "book" | "look" | "talk", language: ChatLanguage): Reply => ({
  id: buttonId(press),
  title: MENU_WORDS[language].buttons[press],
});

/** With the look: its name, and Book and Talk to us. */
export const resultWords = (look: PresetId, language: ChatLanguage) => ({
  text: LOOK_WORDS[language].result.replace("{look}", LOOK_WORDS[language].looks.names[look]),
  replies: [menuReply("book", language), menuReply("talk", language)],
});

/** That the number has had its look, and how often it gets one. */
export const onceEveryWords = (days: number, language: ChatLanguage, between: " " | "\n"): string => {
  const { sent, oncePer } = LOOK_WORDS[language];
  return sent + between + oncePer.replace("{days}", String(days));
};

/** In the chat, to someone who asks for another look: where theirs stands, with Book and Talk to us. */
export function lookHadWords(had: "sent" | "on_its_way", days: number, language: ChatLanguage) {
  const { way } = LOOK_WORDS[language];
  return {
    text: had === "sent" ? onceEveryWords(days, language, "\n") : `${way.heading}\n${way.body}`,
    replies: [menuReply("book", language), menuReply("talk", language)],
  };
}

/**
 * Why no look was made: a fault in the photograph, and the way to send another; or ours, with Book, and the way to try
 * again where trying may work.
 */
export function failedWords(fault: LookFault, language: ChatLanguage) {
  const { failed, another } = LOOK_WORDS[language];
  const text = failed[fault].join("\n");
  if (PHOTO_FAULTS.includes(fault)) return { text, replies: [{ id: buttonId("look"), title: another }] };
  const book = menuReply("book", language);
  return { text, replies: fault === "unavailable" ? [book] : [menuReply("look", language), book] };
}
