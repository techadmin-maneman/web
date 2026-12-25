/**
 * A file whose text can't be read, and why: a password locks it, it is damaged, it is a sort Word opens and saves again
 * as one read here (`old`), or it is none of the three sorts.
 */
export class Unreadable extends Error {
  readonly why: "locked" | "damaged" | "old" | "other";

  constructor(why: Unreadable["why"]) {
    super(`the file cannot be read: ${why}`);
    this.why = why;
  }
}

/** What a Word file may have that is not in its text: `around` is its headers, footers and footnotes. */
export type WordPart = "around" | "pictures" | "formulas" | "numbers";

/** What of a file is not in its text: pages with none to read, pages whose words are cut short, or a Word file's parts. */
export type LeftOut =
  | { readonly what: "pages" | "cut"; readonly pages: readonly number[] }
  | { readonly what: "parts"; readonly parts: readonly WordPart[] };

/** A file read: its text, and what the person who adds it should know is missing from it. */
export interface ReadText {
  readonly text: string;
  readonly leftOut: readonly LeftOut[];
}
