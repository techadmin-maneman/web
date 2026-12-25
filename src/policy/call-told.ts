// What the agent of a call is told of its person (docs/decisions/0461-what-a-call-is-told.md): the details its kind picks,
// in one text, and nothing else of them. What somebody wrote goes marked as theirs, and a note or message goes whole or
// not at all. Nothing here reads a table: src/domain/calls/ gives it what it found.

import { DETAILS, type Detail } from "./call-kinds.ts";
import { NO_NAME } from "./call-words.ts";
import { namesAnother, wordsIn, wordsNaming } from "./names-in-text.ts";
import { holdsPrice } from "./price-figures.ts";

/** A staff note or a message of a chat. */
export interface Written {
  /** The day it was written, as it is said. */
  readonly on: string;
  readonly by: "client" | "staff";
  readonly text: string;
}
type Lists = "staff_notes" | "chats";
/** What was found of a person; a detail missing, null or blank is not known. */
export type Theirs = Readonly<Partial<Record<Exclude<Detail, Lists>, string | null>>> &
  Readonly<Partial<Record<Lists, readonly Written[] | null>>>;

/** The most characters all of it may be, and one detail or one note or message of it. */
export const TOLD_AT_MOST = 8000;
export const DETAIL_AT_MOST = 400;
/** How many messages of a chat go, the newest. */
export const CHATS_AT_MOST = 50;

const NAMED: Readonly<Record<Detail, string>> = {
  first_name: "First name",
  full_name: "Full name",
  language: "Language",
  lead_or_client: "Lead or client",
  area: "Area",
  area_served: "Whether we serve their area",
  address: "Address",
  visit_day: "Day of their visit",
  visit_time: "Time of their visit",
  technician_first_name: "Technician's first name",
  fit_date: "Date of their fit",
  patch_range: "Hair patch range they wear",
  service_due: "Next service due",
  hair_profile: "Hair profile",
  amount_due: "Amount due",
  last_payment: "Last paid",
  bought: "What they bought",
  staff_notes: "Our notes, oldest first",
  chats: "Recent chat, oldest first",
};
/** The details somebody typed, which a stranger may have. */
const TYPED: ReadonlySet<Detail> = new Set<Detail>(["first_name", "full_name", "area", "address"]);
const isList = (detail: Detail): detail is Lists => detail === "staff_notes" || detail === "chats";

/**
 * The words that tell of an allergy or a skin condition, in English, in Hindi and in Hindi as it is typed. "Skin" alone is
 * a base of a patch, so it is not one.
 */
const HEALTH = new RegExp(
  [
    "allerg|elerg[iy]|alerg|rash|itch|eczema|psoria|dermat|dandruff|seborr|fung(?:al|us)|infect|irritat|inflam|blister",
    "swell(?:ing|s)|swollen|redness|hives|sores?\\b|burning|steroid|skin (?:condition|problem|issue|disease|reaction)",
    "sensitive (?:skin|scalp)|react(?:s|ed|ion)|khujli|khujali|kharish|daane|chakatt|rusi\\b|jalan",
    "एलर्ज|ऐलर्ज|अलर्ज|खुजली|खारिश|दाने|चकत्त|रूसी|जलन|सूजन|संक्रमण|एक्ज़?िमा|सोरायसिस|फंगल|इन्फ़?ेक्शन|त्वचा",
  ].join("|"),
  "iu",
);
const evened = (text: string): string => text.normalize("NFC");
/** Whether a text tells of an allergy or a skin condition, by a list of words: one put another way is not caught. */
export const tellsOfHealth = (text: string): boolean =>
  HEALTH.test(evened(text)) || HEALTH.test(text.normalize("NFKC").replace(/\s+/g, " "));

/** On one line, with no brace or quote of its own: a provider reads braces as places for what a call brings. */
const plain = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(/[{}<>#`]/g, " ")
    .replace(/["“”„«»]/g, "'")
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, (gap) => (/^[\u200c\u200d]+$/.test(gap) ? gap : " "))
    .trim();

function cut(text: string): string {
  const all = Array.from(text);
  return all.length <= DETAIL_AT_MOST
    ? text
    : `${all
        .slice(0, DETAIL_AT_MOST - 1)
        .join("")
        .trimEnd()}…`;
}
const quoted = (text: string): string => `"${cut(plain(text))}"`;

const BY = { client: "They wrote", staff: "We wrote" } as const;
const lineOf = ({ on, by, text }: Written): string => `  - ${plain(on)}. ${BY[by]}: ${quoted(text)}`;

/** The notes or messages that may go: none that tells of their skin, names somebody else or says a price. */
const mayGo = (all: readonly Written[], others: ReadonlySet<string>, known: ReadonlySet<string>): string[] =>
  all
    .filter(({ text }) => plain(text) !== "")
    .filter(({ text }) => !tellsOfHealth(text) && !holdsPrice(text) && !namesAnother(text, others, known))
    .map(lineOf);

const NOT_KNOWN = "not known";

const ASK_NAME =
  "We do not have their name. Ask for it once, early and in passing, in the language you are speaking, and use it from then on. If they would rather not say, go on without it and do not ask again.";
const LEAVE_OUT = `Where your words have ${NO_NAME}, leave the name out.`;

/** What an agent is told of somebody beside `told`, by the name we have and whether it is given that. */
export const withTheirName = (told: string, { isHeld, isGiven }: { isHeld: boolean; isGiven: boolean }): string =>
  [told, ...(isHeld ? [] : [ASK_NAME]), ...(isGiven ? [] : [LEAVE_OUT])].filter((part) => part !== "").join("\n");

/** What each call is told of its person, by the details its kind `told` picks. Oldest first in each list given. */
export function toldOfThem(
  told: readonly Detail[],
  theirs: Theirs,
  /** The names of anybody else a note or a message may say. */
  others: readonly string[] = [],
): string {
  const picked = DETAILS.filter((detail) => told.includes(detail));
  const own = `${theirs.full_name ?? ""} ${theirs.first_name ?? ""}`;
  const names = wordsNaming(others, own);
  const { area, address, patch_range: range, bought } = theirs;
  const known = new Set([own, area, address, range, bought].flatMap((text) => wordsIn(text ?? "")));
  const lists: Record<Lists, string[]> = {
    staff_notes: picked.includes("staff_notes") ? mayGo(theirs.staff_notes ?? [], names, known) : [],
    chats: picked.includes("chats") ? mayGo(theirs.chats ?? [], names, known).slice(-CHATS_AT_MOST) : [],
  };
  const inOne = (): string =>
    picked
      .map((detail) => {
        if (isList(detail)) {
          const lines = lists[detail];
          return lines.length === 0 ? `- ${NAMED[detail]}: ${NOT_KNOWN}` : [`- ${NAMED[detail]}:`, ...lines].join("\n");
        }
        const given = plain(theirs[detail] ?? "");
        const said = TYPED.has(detail) ? quoted(given) : cut(given);
        return `- ${NAMED[detail]}: ${given === "" ? NOT_KNOWN : said}`;
      })
      .join("\n");
  let all = inOne();
  // The newest matters most, and the chat goes before the notes.
  while (Array.from(all).length > TOLD_AT_MOST && lists.chats.length + lists.staff_notes.length > 0) {
    (lists.chats.length > 0 ? lists.chats : lists.staff_notes).shift();
    all = inOne();
  }
  return all;
}
