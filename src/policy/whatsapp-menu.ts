// What the WhatsApp menu answers, and how it says a time (docs/decisions/0375-the-whatsapp-menu.md).

import {
  BOOK_BEFORE,
  buttonId,
  LANGUAGE_BUTTONS,
  LANGUAGE_OF,
  LANGUAGE_WORDS,
  MENU_PRESSES,
  MENU_WORDS,
  READY_MESSAGES,
  READY_TO_BOOK_BEFORE,
  type ChatLanguage,
  type ChatPress,
  type MenuMessage,
  type MenuPress,
} from "../config/whatsapp-menu.ts";
import { LOOK_WORDS } from "../config/look-form.ts";
import { withoutRef } from "../config/ref-tokens.ts";
import { timeOfDay } from "../lib/time-range.ts";
import { clockOf, type CareHours } from "./care-hours.ts";
import { hindiTime, hindiTimeAfter } from "./hindi-dates.ts";

/** Whether new people who write to us get the menu. Off until ops turn it on in Settings. */
export const WHATSAPP_MENU_KEYS = ["new_people"] as const;
export const WHATSAPP_MENU_CHOICES = ["on", "off"] as const;
export const WHATSAPP_MENU: Readonly<Record<(typeof WHATSAPP_MENU_KEYS)[number], string>> = { new_people: "off" };

/** How long one message of the menu's answers for: several messages sent at once get one answer. */
export const MENU_ONCE_MS = 20_000;

/** The most of the menu's messages a chat gets in a day, so nothing that answers every message of ours goes on for ever. */
export const MENU_MOST_A_DAY = 30;

const spoken = (text: string): string => text.trim().toLowerCase().replaceAll("’", "'");

/** Every button's words, in both languages, and the words typed for the language buttons. */
const PRESS_BY_WORDS: ReadonlyMap<string, MenuPress> = new Map<string, MenuPress>([
  [spoken(LANGUAGE_BUTTONS.english), "english"],
  [spoken(LANGUAGE_BUTTONS.hindi), "hindi"],
  ...Object.values(MENU_WORDS).flatMap(({ buttons }) =>
    (["book", "look", "talk"] as const).map((press): [string, MenuPress] => [spoken(buttons[press]), press]),
  ),
  ...Object.values(LOOK_WORDS).map(({ another }): [string, MenuPress] => [spoken(another), "look"]),
  ...BOOK_BEFORE.map((word): [string, MenuPress] => [spoken(word), "book"]),
  ...LANGUAGE_WORDS.map((word): [string, MenuPress] => [word, "language"]),
]);

/** How a chat stands when a message comes. */
export interface ChatStanding {
  /** Whether Care have it. */
  readonly withCare: boolean;
  /** Whether the menu has sent anything in it. */
  readonly menuSent: boolean;
}

/**
 * The button a message pressed: by its ID, or by its words alone, as a press may be reported; null for anything else
 * they wrote. Before the menu has sent a button its words are only words. In a chat Care have, they may be an answer to
 * Care, so only the ID counts; "Language" still asks for the language buttons.
 */
export function pressOf(
  message: { readonly text: string; readonly button?: string | null },
  { withCare, menuSent }: ChatStanding,
): MenuPress | null {
  const byId = MENU_PRESSES.find((press) => buttonId(press) === message.button);
  if (byId !== undefined) return byId;
  const byWords = menuSent ? (PRESS_BY_WORDS.get(spoken(message.text)) ?? null) : null;
  return withCare && byWords !== "language" ? null : byWords;
}

/** What words written to us came for: an ad's ready message, or a button's words; null for any others. */
export function cameFor(text: string | null): "book" | "look" | null {
  const said = spoken(withoutRef(text ?? ""));
  const ready = (["book", "look"] as const).find((each) => spoken(READY_MESSAGES[each]) === said);
  const before = said === spoken(READY_TO_BOOK_BEFORE) ? "book" : undefined;
  const press = ready ?? before ?? PRESS_BY_WORDS.get(said);
  return press === "book" || press === "look" ? press : null;
}

/** The language a press chooses; null for any other. */
export const languageChosen = (press: ChatPress | null): ChatLanguage | null =>
  press === "english" || press === "hindi" ? LANGUAGE_OF[press] : null;

/**
 * What to answer someone with: a press its own message, and anything written the menu, or first the language buttons;
 * where they wrote what they came for, that in the menu's place. Null where Care have the chat, so what they wrote is
 * Care's to answer.
 */
export function menuAnswer(written: {
  readonly press: MenuPress | null;
  readonly language: ChatLanguage | null;
  readonly withCare: boolean;
  /** What they came for, by these words, or by those before the language pressed. */
  readonly cameFor: "book" | "look" | null;
}): MenuMessage | null {
  const { press } = written;
  if (press === "english" || press === "hindi") return written.cameFor ?? "menu";
  if (press !== null) return press;
  if (written.withCare) return null;
  return written.language === null ? "language" : (written.cameFor ?? "menu");
}

/** When Care are on: "9:30 am to 7 pm", "सुबह 9:30 से शाम 7 बजे तक". */
export const careHoursWords = (hours: CareHours, language: ChatLanguage): string =>
  language === "hi"
    ? `${hindiTime(hours.opens)} से ${hindiTime(hours.closes)} बजे तक`
    : `${timeOfDay(clockOf(hours.opens))} to ${timeOfDay(clockOf(hours.closes))}`;

/**
 * When Care are back and will have replied, in Hindi: "कल सुबह 9:30 बजे" and "10 बजे", tomorrow unless they open later
 * today.
 */
export function hindiAfterHours(
  hours: CareHours,
  opensToday: boolean,
): { readonly back: string; readonly answered: string } {
  const { opens, answered_by: by } = hours;
  return {
    back: `${opensToday ? "" : "कल "}${hindiTime(opens)} बजे`,
    answered: `${hindiTimeAfter(opens, by)} बजे`,
  };
}
