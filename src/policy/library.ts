// The call library: what the AI calls answer from (docs/decisions/0454-the-call-library.md). What a file may be, and
// how long its original is kept.

import { DAY_MS } from "../lib/durations.ts";
import { need, type RouteNeed } from "./route-need.ts";
import { isReadable } from "./word-checks.ts";

/** Our own item, made from the site and Settings: read here, and changed on Words, Areas and Settings. */
export const OWN_ITEM = "mane_man";

export const LIBRARY_ROLES = ["knowledge", "prices", "script", "tone"] as const;
export type LibraryRole = (typeof LIBRARY_ROLES)[number];
/** Whether every kind of call has an item, picked or not: our own, and the brand's voice. */
export const isForEveryKind = ({ own, role }: { readonly own: boolean; readonly role: LibraryRole }): boolean =>
  own || role === "tone";

/** Whoever manages either team's calls may add, change and retire a file. */
export const CHANGING_THE_LIBRARY: RouteNeed = need(["growth", "clients_care"], "manage");
/** Who may read a price file's text and its original, and add, change or retire one. */
export const SEEING_PRICES: RouteNeed = need("settings_prices", "view");

/** The sorts of file a text is read from, each with what its original is served as. */
export const FILE_KINDS = {
  text: "text/plain; charset=utf-8",
  word: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
} as const;
export type FileKind = keyof typeof FILE_KINDS;

export const FILE_BYTES_AT_MOST = 10 * 1024 * 1024;
/** An agent slows down and misses things in more. */
export const PAGES_AT_MOST = 15;
export const TEXT_AT_MOST = 40_000;
/** The most a write may send as a file's text: past it there is nothing to clean or to count. */
export const TEXT_SENT_AT_MOST = 4 * TEXT_AT_MOST;
/** What one kind of call may use together, our own item included. */
export const TEXT_TOGETHER_AT_MOST = 2 * TEXT_AT_MOST;
export const NAME_AT_MOST = 60;
export const FILE_NAME_AT_MOST = 200;

/** How long after its last check a file is due another, until ops set it (`library_check_days`). */
export const LIBRARY_CHECK_DAYS = 90;

/** One no item takes, its record never written, is deleted after this. */
export const UNTAKEN_FILE_MS = DAY_MS;
/** An original replaced or retired is kept this long; its text stays. */
export const ORIGINAL_KEPT_MS = 365 * DAY_MS;

// eslint-disable-next-line no-control-regex -- finding them is what this is for
const CONTROLS = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\ufeff]/g;
// What ends a line, a page's end and a line's end inside a paragraph among them.
// eslint-disable-next-line no-control-regex -- the same
const LINE_ENDS = /\r\n?|[\u000b\u000c\u0085\u2028\u2029]/g;

/** A file's text as it is kept: its lines ended one way, no control characters, one blank line at most between two. */
export const evenedText = (text: string): string =>
  text
    .replace(LINE_ENDS, "\n")
    .replace(CONTROLS, "")
    .replaceAll("\u00a0", " ")
    .normalize("NFC")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** How long a text is as the database counts it: a letter JavaScript keeps in two halves is one. */
const lengthOf = (text: string): number => text.length - (text.match(/[\ud800-\udbff][\udc00-\udfff]/g)?.length ?? 0);

/** About how many pages so many characters are, as a person counts a file. */
export const pagesLong = (characters: number): number => Math.ceil((characters * PAGES_AT_MOST) / TEXT_AT_MOST);
export const pagesOf = (text: string): number => pagesLong(lengthOf(text));

/** The words of a text however they are spaced, which two copies of a file share. */
export const wordsOnly = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Why a text is refused: `empty` holds no letter or figure, as a scan. */
export function textRefusal(text: string): "empty" | "too_long" | null {
  if (!/[\p{L}\p{N}]/u.test(text)) return "empty";
  return lengthOf(text) > TEXT_AT_MOST ? "too_long" : null;
}

/** Why a name is refused: `empty` has nothing to read, or turns the words after it round. */
export function nameRefusal(name: string): "empty" | "too_long" | null {
  if (!isReadable(name)) return "empty";
  return name.length > NAME_AT_MOST ? "too_long" : null;
}

const startsWith = (bytes: Uint8Array, first: readonly number[]): boolean =>
  first.every((byte, index) => bytes[index] === byte);

/** A byte no text in Windows-1252 has: it drives a machine, or is no letter there. */
const isNoLetter = (byte: number): boolean =>
  byte < 0x09 || (byte > 0x0d && byte < 0x20) || [0x7f, 0x81, 0x8d, 0x8f, 0x90, 0x9d].includes(byte);

/**
 * How a text file is written: UTF-8; UTF-16, which says so at its start; or Windows-1252, as older Windows programs save
 * one. Null for what is no text.
 */
export function encodingOf(bytes: Uint8Array): "utf-8" | "utf-16le" | "utf-16be" | "windows-1252" | null {
  if (startsWith(bytes, [0xff, 0xfe])) return "utf-16le";
  if (startsWith(bytes, [0xfe, 0xff])) return "utf-16be";
  if (bytes.length === 0 || bytes.includes(0)) return null;
  try {
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    return "utf-8";
  } catch {
    return bytes.some(isNoLetter) ? null : "windows-1252";
  }
}

/** What a file is, by its own bytes and never its name: null for one that is no text, Word file or PDF. */
export function kindOfFile(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf";
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return "word";
  return encodingOf(bytes) === null ? null : "text";
}
