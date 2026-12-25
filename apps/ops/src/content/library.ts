// The words of Settings · Calls · Library: the list, adding and replacing a file, and an item's drawer.

import { indiaClock, indiaDate, listDate } from "@maneman/web-kit/dates";
import type { components } from "../api-schema.ts";
import type { WordPart } from "../library/unreadable.ts";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { atTime } from "./when.ts";

type Role = components["schemas"]["LibraryItem"]["role"];

/** A day in a list or a line: "Today", "19 Dec", and its year where that is another. */
const day = (at: string, today: string): string => {
  const date = indiaDate(at);
  return date === today ? "Today" : listDate(date, Number(today.slice(0, 4)));
};
const dayWithin = (at: string, today: string): string => day(at, today).replace("Today", "today");

const listed = (words: readonly string[]): string =>
  new Intl.ListFormat("en-GB", { type: "conjunction" }).format(words);
const pagesNamed = (pages: readonly number[]): string =>
  `${pages.length === 1 ? "Page" : "Pages"} ${listed(pages.map(String))}`;
const PARTS: Readonly<Record<WordPart, readonly string[]>> = {
  around: ["headers", "footers", "footnotes"],
  pictures: ["pictures"],
  formulas: ["formulas"],
  numbers: ["list numbers"],
};

export const library = {
  title: "Library",
  columns: { name: "Name", role: "Role", checked: "Last checked", retired: "Retired" },
  roles: {
    knowledge: "Knowledge",
    prices: "Prices",
    script: "Script suggestions",
    tone: "Brand tone",
  } satisfies Record<Role, string>,
  none: "None yet.",
  retiredTitle: "Retired",
  open: (name: string) => `Open ${name}`,
  /** The kinds of call that use an item: a tick under each in the table, and in a phone's line how many. */
  uses: {
    used: "Used",
    not: "Not used",
    none: "Not used by any kind",
    every: "Every kind",
    kinds: (many: number) => `${String(many)} kinds`,
  },
  due: "Check due",
  /** Who last checked an item, or retired one: "19 Dec, Neha Kapoor". */
  dayBy: (at: string, today: string, who: string) => `${day(at, today)}, ${who}`,
  itself: "by itself",
  checkedOn: (at: string, today: string) => `checked ${dayWithin(at, today)}`,

  add: "Add file",
  added: "Added.",
  file: "File",
  pick: "Choose a text, Word or PDF file",
  choose: "Choose a file.",
  name: "Name",
  role: "Role",
  text: "Text",
  /** Of a file chosen, on its box. */
  refused: {
    empty: "This file has no text to read.",
    locked: "This file is locked with a password. Save it without one and choose it again.",
    damaged: "This file is damaged. Save it again and choose it.",
    old: "Save it as .docx or PDF first.",
    other: "This isn’t a text, Word or PDF file.",
    too_big: "This file is over 10 MB. Choose a smaller one.",
    failed: "We couldn’t read this file. Choose it again.",
    too_long: (pages: number, most: number) =>
      `This file is too long: about ${String(pages)} pages of text, and ${String(most)} is the most.`,
    twice: "This file is here already",
    as: ", as ",
    /** The same words as the file this one would take the place of. */
    in_use: "This is the file in use.",
  },
  /** What of a file is not in the text shown, before it is added. */
  leftOut: {
    pages: (pages: readonly number[]) => `${pagesNamed(pages)} ${pages.length === 1 ? "has" : "have"} no text to read.`,
    cut: (pages: readonly number[]) => `${pagesNamed(pages)} can’t be read in full.`,
    /** What a Word file has that its text has not: "Pictures and list numbers are left out." */
    parts: (parts: readonly WordPart[]) => {
      const named = listed(parts.flatMap((part) => PARTS[part]));
      return `${named.charAt(0).toUpperCase()}${named.slice(1)} are left out.`;
    },
  },
  reading: "Read its text first.",
  addErrors: {
    name: "Name the file.",
    taken: "There is a file called that already.",
    too_long: "Give it a shorter name.",
    busy: "That’s as many files as one day takes. Add it tomorrow.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },

  /** Under an item's name: when it was last checked, made or retired. */
  checked: (at: string, today: string, who: string) => `Checked ${dayWithin(at, today)} by ${who}`,
  made: (at: string, today: string) => `Made ${dayWithin(at, today)}, ${indiaClock(at)}, from the site`,
  retiredOn: (at: string, today: string, who: string) => `Retired ${dayWithin(at, today)} by ${who}`,
  hidden: "Shown to those who may see Prices.",
  notMade: "Not made yet.",
  showAll: (pages: number) => (pages > 1 ? `Show all, ${String(pages)} pages` : "Show all"),
  /** Asked before a file leaves Prices. */
  openUp: {
    asks: "Move it out of Prices?",
    body: "Everyone who sees the library can read it.",
    yes: "Move it",
    no: "Not now",
  },
  usedBy: { title: "Used by", none: "No kind yet" },
  changedOn: "Changed on",
  download: "Download",
  downloadLabel: (name: string) => `Download ${name}`,
  fileMissing: (isUsed: boolean) =>
    isUsed ? "The file is missing. Calls still use its text." : "The file is missing.",
  missing: "This file isn’t in the library.",
  history: {
    title: "History",
    by: (who: string, at: string, today: string) => `${who}, ${dayWithin(at, today)}`,
    use: "Use again",
    useLabel: (by: string) => `Use again: ${by}`,
    asks: "Go back to the file before?",
    body: (isUsed: boolean) =>
      `${isUsed ? "Calls use its text in a few minutes. " : ""}The one there now stays in History.`,
    /** The same, of a price file put back in an item that is one no more. */
    opens: (isUsed: boolean) =>
      `It was a price file. ${isUsed ? "Calls use its text in a few minutes, and everyone" : "Everyone"} who sees the library can read it.`,
    yes: "Go back",
    no: "Not now",
  },

  stillRight: {
    button: "Still right",
    done: (dueAt: string | null, today: string) =>
      dueAt === null ? "Checked." : `Checked. Due again on ${listDate(indiaDate(dueAt), Number(today.slice(0, 4)))}.`,
  },
  replace: {
    button: "Replace",
    title: "Replace file",
    new: "New",
    now: "In use now",
    nowFrom: (who: string) => `In use now, from ${who}`,
    done: (isUsed: boolean) => (isUsed ? "Replaced. Calls use it in a few minutes." : "Replaced."),
  },
  retire: {
    button: "Retire",
    asks: (name: string) => `Retire ${name}?`,
    body: "It leaves the list. Its versions stay, and it can be brought back.",
    no: "Keep it",
    done: "Retired.",
    /** After the names of the kinds of call that use it. */
    used: (many: number) =>
      many === 1 ? " uses this file. Take it out of it first." : " use this file. Take it out of them first.",
  },
  restore: { button: "Bring back", done: "Brought back." },
  /** What somebody did first. */
  first: {
    replaced: (who: string, at: string, today: string) => `${who} replaced this file first, ${atTime(at, today)}.`,
    replaceAgain: "Read theirs, then replace it again to put yours in its place.",
    readIt: "Read theirs before you go on.",
    retired: (who: string) => `${who} retired this file first.`,
    prices: "It’s a price file now, for those who may see Prices.",
    opened: "It isn’t a price file any more. Everyone who sees the library can read it.",
    changed: "Someone changed this first. Look again before you go on.",
  },
  errors: {
    name: "Name the file.",
    empty: "Name the file.",
    taken: "There is a file called that already.",
    too_long: "Give it a shorter name.",
    twice: "Another file here has the same words.",
    not_found: "This file isn’t in the library.",
    not_changeable: "This file can’t be changed.",
    not_permitted: NOT_PERMITTED,
    busy: "That’s as many files as one day takes. Replace it tomorrow.",
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  } as Readonly<Record<string, string | undefined>>,
};
