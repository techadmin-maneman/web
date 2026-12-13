// What an alert on Tasks says first: its first sentence, without the system IDs an engineer needs, which its Details
// keep with the rest of its words.

import { keptWhole } from "@maneman/web-kit/kept-whole";

/** A UUID, a vendor's long number, or a Razorpay ID. */
const ID = String.raw`(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b\d{12,}\b|\b(?:pay|rfnd|order|plink|inv|setl)_[A-Za-z0-9]+)`;

/** Brackets around an ID, with whatever else they say of it, or around a code's own name, as "(link_paid)". */
const BRACKETED_ID = new RegExp(String.raw`\s*\((?:[^()]*${ID}[^()]*|[a-z]+(?:_[a-z]+)+)\)`, "g");
const BARE_ID = new RegExp(String.raw`\s*${ID}`, "g");

/** A sentence's end: a stop and a space before a capital, but never the stop of "Rs." before an amount. */
const SENTENCE_END = /(?<!\bRs)[.!?]\s+(?=[A-Z])/g;

/** Whether every bracket opened so far is closed, as a vendor's own words in brackets may be several sentences. */
const closed = (words: string) => words.split("(").length === words.split(")").length;

/** A date as Meta writes one, "12-Dec-26", and the space after it: a line breaks there, never at a hyphen. */
const HYPHENED_DATE = /\b(\d{1,2})-([A-Z][a-z]{2})-(\d{2,4})\s/g;

/** A status before a vendor's code, "400 BAD_REQUEST_ERROR", which are too long together for a phone's column. */
const STATUS_THEN_CODE = /(\d)\u00a0(?=[A-Za-z]+_)/g;

/** An alert's words as drawn: values whole, and no line ending in "no" or "not", where it reads as its opposite. */
export const alertDrawn = (words: string): string =>
  keptWhole(words)
    .replace(/\b(no|not) (?=\S)/gi, "$1\u00a0")
    .replace(HYPHENED_DATE, "$1-\u2060$2-\u2060$3 ")
    .replace(STATUS_THEN_CODE, "$1 ");

export function headlineOf(message: string): string {
  const end = [...message.matchAll(SENTENCE_END)].find(({ index }) => closed(message.slice(0, index)));
  const first = end === undefined ? message : message.slice(0, end.index + 1);
  return first
    .replace(BRACKETED_ID, "")
    .replace(BARE_ID, "")
    .replace(/\s+([,.:;])/g, "$1")
    .replace(/\.{2,}$/, ".")
    .trim();
}
