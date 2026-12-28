// What the agent of a call is told of its person (docs/decisions/0461-what-a-call-is-told.md): the details its kind picks,
// in one text, and nothing else of them. What somebody wrote goes marked as theirs, and a note or message goes whole or
// not at all. Nothing here reads a table: src/domain/calls/ gives it what it found.

import { firstNameOf } from "../lib/names.ts";
import { DETAILS, type Detail } from "./call-kinds.ts";
import { NO_NAME } from "./call-words.ts";
import { mayBeTold } from "./free-text.ts";
import { namesOf, type Names } from "./names-in-text.ts";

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
const TYPED: ReadonlySet<Detail> = new Set<Detail>(["first_name", "full_name", "address"]);
/** Whom we call, when we come and what is due: never cut, however long. */
const WHOLE: ReadonlySet<Detail> = new Set<Detail>([
  ...(["first_name", "full_name", "visit_day", "visit_time", "technician_first_name"] as const),
  ...(["amount_due", "last_payment"] as const),
]);
const isList = (detail: Detail): detail is Lists => detail === "staff_notes" || detail === "chats";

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
const quoted = (text: string): string => `"${text}"`;

const BY = { client: "They wrote", staff: "We wrote" } as const;
const lineOf = ({ on, by, text }: Written): string => `  - ${plain(on)}. ${BY[by]}: ${quoted(plain(text))}`;

/** The notes or messages that may go, each whole: one longer than a detail may be is left out, as its end may be the point. */
const mayGo = (all: readonly Written[] | null | undefined, others: Names, own: Names): string[] =>
  (all ?? [])
    .filter(({ text }) => {
      const { length } = Array.from(plain(text));
      return length > 0 && length <= DETAIL_AT_MOST && mayBeTold(text, others, own);
    })
    .map(lineOf);

const NOT_KNOWN = "not known";

/** The question an agent asks for a name by, which ./said-names.ts knows for one. */
export const NAME_QUESTIONS = ["May I know your name?", "क्या मैं आपका नाम जान सकती हूँ?"] as const;
const ASK_NAME = `We do not have their name. Ask for it once, early and in passing, in the language you are speaking, in these very words: "${NAME_QUESTIONS[0]}" or "${NAME_QUESTIONS[1]}" Use it from then on. If they would rather not say, go on without it and do not ask again. If somebody answers for them, do not ask.`;
const LEAVE_OUT = `Where your words have ${NO_NAME}, leave the name out.`;

/** What an agent is told of somebody beside `told`, by the name we have and whether it is given that. */
export const withTheirName = (told: string, { isHeld, isGiven }: { isHeld: boolean; isGiven: boolean }): string =>
  [told, ...(isHeld ? [] : [ASK_NAME]), ...(isGiven ? [] : [LEAVE_OUT])].filter((part) => part !== "").join("\n");

/** Whom the agent is told is calling, before anything else it may know of them (docs/decisions/0472-the-main-line-answered.md). */
const CALLER = {
  known: "We know who is calling: greet them, and go straight to what they called about.",
  isNew: "They are new to us.",
  hidden:
    "Their number is hidden. If there is anything for us to do after this call, ask for a number to reach them on, and say it back to them.",
  /** Not found out in time. */
  late: "We could not look up who is calling. Never say whether we know them, and do not ask who they are.",
} as const;
type Caller =
  | { readonly is: "known"; readonly told: string; readonly isHeld: boolean; readonly isGiven: boolean }
  | { readonly is: "isNew" | "hidden" | "late" };

export function callerTold(caller: Caller): string {
  if (caller.is === "known") return [CALLER.known, withTheirName(caller.told, caller)].filter(Boolean).join("\n");
  const nameless = withTheirName("", { isHeld: caller.is === "late", isGiven: false });
  return `${CALLER[caller.is]}\n${nameless}`;
}

/** What each call is told of its person, by the details its kind `told` picks. Oldest first in each list given. */
export function toldOfThem(
  told: readonly Detail[],
  theirs: Theirs,
  /** The names we hold of anybody else whom a note or a message may say. */
  others: readonly string[] = [],
): string {
  const picked = DETAILS.filter((detail) => told.includes(detail));
  // Their own first name may stand in what was written, where this call is told it.
  const isNamedToo = told.includes("first_name") || told.includes("full_name");
  const own = namesOf(isNamedToo ? [firstNameOf(theirs.first_name ?? theirs.full_name ?? "")] : []);
  const names = namesOf(others);
  const lists: Record<Lists, string[]> = {
    staff_notes: picked.includes("staff_notes") ? mayGo(theirs.staff_notes, names, own) : [],
    chats: picked.includes("chats") ? mayGo(theirs.chats, names, own).slice(-CHATS_AT_MOST) : [],
  };
  const inOne = (): string =>
    picked
      .map((detail) => {
        if (isList(detail)) {
          const lines = lists[detail];
          return lines.length === 0 ? `- ${NAMED[detail]}: ${NOT_KNOWN}` : [`- ${NAMED[detail]}:`, ...lines].join("\n");
        }
        const given = plain(theirs[detail] ?? "");
        const all = WHOLE.has(detail) ? given : cut(given);
        const said = TYPED.has(detail) ? quoted(all) : all;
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
