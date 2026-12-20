// The WhatsApp menu's words, in English and Hindi (docs/decisions/0375-the-whatsapp-menu.md): two language buttons, then
// a picture with three buttons, and what each of those three answers. WhatsApp takes at most three buttons a message,
// and 20 characters a button.

import type { EnvironmentName } from "./environments.ts";

/** English or Hindi. */
export type ChatLanguage = "en" | "hi";

/** Our messages: the language buttons, the menu, and what each of the menu's buttons answers. */
const MENU_MESSAGES = ["language", "menu", "book", "look", "talk"] as const;
export type MenuMessage = (typeof MENU_MESSAGES)[number];

/**
 * Our messages a chat keeps by name beside their words: the menu's, the one that asks for a client's building, and what
 * Answer here on the questions before a visit is answered with.
 */
export const NAMED_MESSAGES = [...MENU_MESSAGES, "building", "questions", "no_questions"] as const;
export type NamedMessage = (typeof NAMED_MESSAGES)[number];

/** What someone pressed; "language" is the word typed to have the language buttons again. */
export const MENU_PRESSES = ["english", "hindi", "book", "look", "talk", "language"] as const;
export type MenuPress = (typeof MENU_PRESSES)[number];

/** What a chat keeps by name of theirs: a press of the menu's, or of Answer here. */
export const CHAT_PRESSES = [...MENU_PRESSES, "questions"] as const;
export type ChatPress = (typeof CHAT_PRESSES)[number];

/** A button's ID, which WhatsApp sends back when it is pressed. */
export const buttonId = (press: MenuPress): string => `menu_${press}`;

/** The words that bring the language buttons back. */
export const LANGUAGE_WORDS: readonly string[] = ["language", "भाषा"];

/** Each language in its own words, on its button. */
export const LANGUAGE_BUTTONS = { english: "English", hindi: "हिंदी" } as const;

/** The language a language button chooses. */
export const LANGUAGE_OF = { english: "en", hindi: "hi" } as const satisfies Record<
  keyof typeof LANGUAGE_BUTTONS,
  ChatLanguage
>;

/** The language buttons' message: in both languages, since neither is chosen yet. Shorter when they are asked for again. */
export const CHOOSE_LANGUAGE = {
  first: "Welcome to Mane Man. Choose your language.\nअपनी भाषा चुनें।",
  again: "Choose your language.\nअपनी भाषा चुनें।",
} as const;

/** What Book said before it booked a service of their own patch too: still on the buttons sent by then, and still typed. */
export const BOOK_BEFORE: readonly string[] = ["Book consultation", "कंसल्टेशन बुक करें"];

interface MenuWords {
  readonly menu: string;
  readonly buttons: Readonly<Record<"book" | "look" | "talk", string>>;
  readonly book: string;
  /** Beneath Book's words where it opens a form, which WhatsApp on a computer does not: "{page}" is the site's. */
  readonly onComputer: string;
  readonly look: string;
  /** "{hours}" is when Care are on. */
  readonly talk: string;
}

export const MENU_WORDS: Readonly<Record<ChatLanguage, MenuWords>> = {
  en: {
    menu: "Hair patches of 100% real human hair, fitted at home in Gurgaon.\n\nWhat would you like to do?",
    buttons: { book: "Book a visit", look: "See your new look", talk: "Talk to us" },
    book: "Demos are free, 60 minutes at your home.",
    onComputer: "On a computer? {page}",
    look: "See yourself with a full head of hair.\nFree. Deleted after 14 days. Never used to train AI.",
    talk: "Ask away. Our team replies here, {hours}.",
  },
  hi: {
    menu: "100% असली इंसानी बालों से बना हेयर पैच, गुड़गांव में आपके घर पर फ़िट।\n\nआप क्या करना चाहेंगे?",
    buttons: { book: "विज़िट बुक करें", look: "अपना नया लुक देखें", talk: "हमसे बात करें" },
    book: "डेमो मुफ़्त है, आपके घर पर 60 मिनट।",
    onComputer: "कंप्यूटर पर हैं? {page}",
    look: "खुद को घने बालों के साथ देखें।\nमुफ़्त। 14 दिन बाद डिलीट। AI को सिखाने में कभी इस्तेमाल नहीं।",
    talk: "अपना सवाल लिखें। हमारी टीम यहीं जवाब देगी, {hours}।",
  },
};

/**
 * The answer outside Care's hours, to someone who chose Hindi; English's is a template (care_after_hours_v1,
 * ./message-templates.ts). "{back}" is when Care are back, "{answered}" when they will have replied.
 */
export const AFTER_HOURS_HINDI = "आपके संदेश के लिए धन्यवाद।\nहम {back} वापस आएंगे और {answered} तक जवाब देंगे।";

/**
 * The messages an ad has ready to send, by what its sender came for (docs/decisions/0376-booking-inside-whatsapp.md):
 * each is answered with that, once a language is chosen, in the menu's place. A button's own words do the same.
 */
export const READY_MESSAGES = {
  book: "Hi, I’d like to book a demo.",
  look: "Hi, I’d like to see my new look.",
} as const;

/** Book's ready message as the ads already running have it, answered the same. */
export const READY_TO_BOOK_BEFORE = "Hi, I’d like to book a consultation.";

/** Where the menu's Book and See your new look open, on the site. */
export const MENU_PAGES = { book: "/book", look: "/try" } as const;

const PICTURE_FILE = "images/whatsapp-menu.jpg";

/**
 * The menu's picture, the before and after, where WhatsApp can fetch it. Staging's and a laptop's site are closed to
 * WhatsApp, so they give the public repository's copy of the same file.
 */
export const MENU_PICTURE: Readonly<Record<EnvironmentName, string>> = {
  local: `https://raw.githubusercontent.com/techadmin-maneman/web/main/site/public/${PICTURE_FILE}`,
  staging: `https://raw.githubusercontent.com/techadmin-maneman/web/main/site/public/${PICTURE_FILE}`,
  production: `https://maneman.in/${PICTURE_FILE}`,
};
