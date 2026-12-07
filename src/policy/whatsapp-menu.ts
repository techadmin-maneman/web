// What the WhatsApp menu answers, and how it says a time (docs/decisions/0375-the-whatsapp-menu.md).

import {
  buttonId,
  LANGUAGE_BUTTONS,
  LANGUAGE_OF,
  LANGUAGE_WORDS,
  MENU_PRESSES,
  MENU_WORDS,
  type ChatLanguage,
  type MenuMessage,
  type MenuPress,
} from "../config/whatsapp-menu.ts";
import { timeOfDay } from "../lib/time-range.ts";
import { clockOf, type CareHours } from "./care-hours.ts";

/** Whether new people who write to us get the menu. Off until ops turn it on in Settings. */
export const WHATSAPP_MENU_KEYS = ["new_people"] as const;
export const WHATSAPP_MENU_CHOICES = ["on", "off"] as const;
export const WHATSAPP_MENU: Readonly<Record<(typeof WHATSAPP_MENU_KEYS)[number], string>> = { new_people: "off" };

/** How long one message of the menu's answers for: several messages sent at once get one answer. */
export const MENU_ONCE_MS = 20_000;

/** The most of the menu's messages a chat gets in a day, so nothing that answers every message of ours goes on for ever. */
export const MENU_MOST_A_DAY = 30;

const spoken = (text: string): string => text.trim().toLowerCase();

/** Every button's words, in both languages, and the words typed for the language buttons. */
const PRESS_BY_WORDS: ReadonlyMap<string, MenuPress> = new Map<string, MenuPress>([
  [spoken(LANGUAGE_BUTTONS.english), "english"],
  [spoken(LANGUAGE_BUTTONS.hindi), "hindi"],
  ...Object.values(MENU_WORDS).flatMap(({ buttons }) =>
    (["book", "look", "talk"] as const).map((press): [string, MenuPress] => [spoken(buttons[press]), press]),
  ),
  ...LANGUAGE_WORDS.map((word): [string, MenuPress] => [word, "language"]),
]);

/**
 * The button a message pressed: by its ID, or by its words alone, as a press may be reported; null for anything else
 * they wrote. In a chat Care have, a button's words may be an answer to Care, so only its ID counts; "Language" still
 * asks for the language buttons.
 */
export function pressOf(
  message: { readonly text: string; readonly button?: string | null },
  withCare = false,
): MenuPress | null {
  const byId = MENU_PRESSES.find((press) => buttonId(press) === message.button);
  if (byId !== undefined) return byId;
  const byWords = PRESS_BY_WORDS.get(spoken(message.text)) ?? null;
  return withCare && byWords !== "language" ? null : byWords;
}

/** The language a press chooses; null for any other. */
export const languageChosen = (press: MenuPress | null): ChatLanguage | null =>
  press === "english" || press === "hindi" ? LANGUAGE_OF[press] : null;

/**
 * What to answer someone with: a press its own message, and anything written the menu, or first the language buttons.
 * Null where Care have the chat, so what they wrote is Care's to answer.
 */
export function menuAnswer(written: {
  readonly press: MenuPress | null;
  readonly language: ChatLanguage | null;
  readonly withCare: boolean;
}): MenuMessage | null {
  const { press } = written;
  if (press === "english" || press === "hindi") return "menu";
  if (press !== null) return press;
  if (written.withCare) return null;
  return written.language === null ? "language" : "menu";
}

/** Hindi's parts of the day, each with the hour it ends before. */
const HINDI_DAY_PARTS: readonly (readonly [number, string])[] = [
  [4, "रात"],
  [12, "सुबह"],
  [16, "दोपहर"],
  [20, "शाम"],
  [24, "रात"],
];

/** Which part of the day a time falls in: "सुबह", the morning. */
const dayPart = (minute: number): string => HINDI_DAY_PARTS.find(([before]) => minute < before * 60)?.[1] ?? "";

/** A time without its part of the day: "9:30", "7". */
function clockWords(minute: number): string {
  const [hour, past] = [Math.floor(minute / 60) % 12, minute % 60];
  return `${String(hour === 0 ? 12 : hour)}${past === 0 ? "" : `:${String(past).padStart(2, "0")}`}`;
}

/** "सुबह 9:30", "शाम 7". */
const hindiTime = (minute: number): string => `${dayPart(minute)} ${clockWords(minute)}`;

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
    answered: `${dayPart(opens) === dayPart(by) ? clockWords(by) : hindiTime(by)} बजे`,
  };
}
