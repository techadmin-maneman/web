// What the chat says of a try-on's look asked for inside WhatsApp (docs/decisions/0379-the-try-on-inside-whatsapp.md), in the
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
  return sent + between + (days === 1 ? oncePer.day : oncePer.days.replace("{days}", String(days)));
};

/** In the chat, to someone who gets no look now: where theirs stands, or that they are out of tries; with Book and Talk to us. */
export function noLookWords(why: "sent" | "on_its_way" | "too_many", days: number, language: ChatLanguage) {
  const { way, tooMany } = LOOK_WORDS[language];
  const texts = {
    sent: onceEveryWords(days, language, "\n"),
    on_its_way: `${way.heading}\n${way.body}`,
    too_many: tooMany,
  };
  return { text: texts[why], replies: [menuReply("book", language), menuReply("talk", language)] };
}

/**
 * Why no look was made: a fault in the photograph, and the way to send another; or ours, with Book, and the way to try
 * again where trying may work. To a number out of tries for the day, that it is, with Book and Talk to us.
 */
export function failedWords(fault: LookFault, language: ChatLanguage, outOfTries: boolean) {
  const { failed, another, tooMany } = LOOK_WORDS[language];
  if (outOfTries && fault !== "unavailable") {
    const replies = [menuReply("book", language), menuReply("talk", language)];
    // A photograph refused is told of in its second line; its first asks for another.
    const why = failed[fault][fault === "refused" ? 1 : 0];
    return { text: `${why}\n${tooMany}`, replies };
  }
  const text = failed[fault].join("\n");
  if (PHOTO_FAULTS.includes(fault)) return { text, replies: [{ id: buttonId("look"), title: another }] };
  const book = menuReply("book", language);
  return { text, replies: fault === "unavailable" ? [book] : [menuReply("look", language), book] };
}
