// What a step that reaches a client says, by WhatsApp or by phone, in English and Hindi: the words going out now and the
// new ones, and what is filled in for each client, "{first name}" in the box and "Rohan" as it reads.

import type { ReactNode } from "react";
import { said as copy } from "../content/said.ts";

export type Language = keyof typeof copy.languages;
export type Version = keyof typeof copy.versions;

export const LANGUAGES = [
  ["en", copy.languages.en],
  ["hi", copy.languages.hi],
] as const satisfies readonly (readonly [Language, string])[];

/** What is filled in for each client: its mark in the words as they are kept, its name, and what it might say. */
export interface Detail {
  /** "{{1}}": two braces and a number. */
  readonly mark: string;
  readonly name: string;
  readonly en: string;
  readonly hi: string;
}

type InBoth<Value> = Readonly<Record<Language, Value>>;

export interface StepSaid {
  /** Read, as in a chat, or heard, as on a call. */
  readonly look: "read" | "heard";
  readonly details: readonly Detail[];
  /** The longest a text may be, in characters as it is kept. */
  readonly longest: number;
  /** The words going out; null in a language not written, and in both for a step nobody has had yet. */
  readonly now: InBoth<string | null>;
  /** The new words, a language carried over included; null where there are none. */
  readonly next: InBoth<string | null> | null;
  /** The languages the new words change, a button included. */
  readonly changed: InBoth<boolean>;
  /** What stands in place of a Hindi that is not written. */
  readonly noHindi: string;
  readonly note: { readonly tone: "info" | "warning"; readonly words: string } | null;
  /** The language opened first: the one that needs someone. */
  readonly opensOn?: Language;
  /** Keeps new words in a language: null once kept, else why not. Null where they may not be changed. */
  readonly keep: ((language: Language, text: string) => Promise<string | null>) | null;
  /**
   * The rows beneath the words, as a button; they only read in the approval, which asks for
   * those the new words change apart from the rest. Null where there are none of those asked for.
   */
  readonly rows?: (language: Language, version: Version, mayChange: boolean, which?: Which) => ReactNode;
  /** What both languages share and the new words change, after them in the approval; under the step's own name or not. */
  readonly shared?: (isNamed: boolean) => ReactNode;
}

/** Of a step's rows, those that read otherwise in the new words than in the ones going out, or those that do not. */
export type Which = "changed" | "same";

/** Words a step has had, in one language. */
export interface Past {
  /** Null for the words the app came with, which nobody here approved. */
  readonly approved: { readonly by: string; readonly at: string } | null;
  /** The words as they are typed; null where they were not written in this language. */
  readonly text: string | null;
  /** What both languages share, in English under either, where the versions differ in it. */
  readonly shared?: readonly string[];
}

const TYPED = /\{([^{}]+)\}/g;
const MARK = /\{\{\d+\}\}/g;
const nameOf = (typed: string): string => typed.trim().replace(/\s+/g, " ").replaceAll("'", "’").toLowerCase();

const filled = (text: string, details: readonly Detail[], as: (detail: Detail) => string): string =>
  text.replace(MARK, (mark) => {
    const detail = details.find((each) => each.mark === mark);
    return detail === undefined ? mark : as(detail);
  });

/** As its reader gets it. */
export const readAs = (text: string, details: readonly Detail[], language: Language): string =>
  filled(text, details, (detail) => detail[language]);

/** As the box holds it: "{first name}". */
export const typedFrom = (text: string, details: readonly Detail[]): string =>
  filled(text, details, ({ name }) => `{${name}}`);

/** As it is kept: each name typed in braces by its mark. One that names no detail stays as it was typed. */
export const keptFrom = (typed: string, details: readonly Detail[]): string =>
  typed.replace(TYPED, (whole, name: string) => details.find((each) => each.name === nameOf(name))?.mark ?? whole);

const timesIn = (text: string, mark: string): number => text.split(mark).length - 1;

/** The details the words before had more often than these; of first words, which have none before, each not said. */
export const lacking = (kept: string, before: string | null, details: readonly Detail[]): readonly Detail[] =>
  details.filter(({ mark }) => timesIn(kept, mark) < (before === null ? 1 : timesIn(before, mark)));

/** Why words may not be kept for what they fill in; null where that is what the words before filled in. */
export function detailsRefusal(kept: string, before: string | null, details: readonly Detail[]): string | null {
  // A brace left once the details are out is a name nobody knows, a number typed by hand, or one never closed.
  const known = new Set(details.map(({ mark }) => mark));
  const rest = kept.replace(MARK, (mark) => (known.has(mark) ? "" : mark));
  const [stray] = /\{+[^{}]*\}*|\}+/.exec(rest) ?? [];
  if (stray !== undefined) return copy.unknown(stray.trim());
  if (before === null) return null;
  const gone = lacking(kept, before, details);
  if (gone.length > 0) return copy.keep(gone.map(({ name }) => `{${name}}`));
  const extra = details.find(({ mark }) => timesIn(kept, mark) > timesIn(before, mark));
  return extra === undefined ? null : copy.once(`{${extra.name}}`);
}

/**
 * The words a language's new ones answer to: those going out, or the English's where it has none yet. Null for a step's
 * first words of all, which say any of its details or none.
 */
export const writtenOver = ({ now, next }: StepSaid, language: Language): string | null =>
  now[language] ?? now.en ?? (language === "en" ? null : (next?.en ?? null));

/** Whether it has reached nobody yet, so nothing older goes out meanwhile. */
export const isFirst = ({ now }: StepSaid): boolean => now.en === null && now.hi === null;

/** Whether new words wait on a language nobody has written. */
export const lacksOne = ({ next }: StepSaid): boolean => next !== null && (next.en === null || next.hi === null);

/** A step whose words are ours to approve: a message by its template, a call by its flow and step. */
export type ToApprove = { readonly name: string } & (
  { readonly template: string } | { readonly call: { readonly id: string; readonly step: string } }
);
