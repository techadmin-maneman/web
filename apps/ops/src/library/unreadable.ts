/**
 * A file whose text can't be read, and why: a password locks it, it is damaged, Word saved it the old way, or it is none
 * of the three sorts.
 */
export class Unreadable extends Error {
  readonly why: "locked" | "damaged" | "old" | "other";

  constructor(why: Unreadable["why"]) {
    super(`the file cannot be read: ${why}`);
    this.why = why;
  }
}

/** What of a file is not in its text: pages with none to read, or the headers, footers and footnotes around it. */
export type LeftOut = { readonly what: "pages"; readonly pages: readonly number[] } | { readonly what: "around" };

/** A file read: its text, and what the person who adds it should know is missing from it. */
export interface ReadText {
  readonly text: string;
  readonly leftOut: readonly LeftOut[];
}
