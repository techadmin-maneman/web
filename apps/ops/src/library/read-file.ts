// The text of a file chosen for the call library, read in the browser (docs/decisions/0454-the-call-library.md). What it
// is, its own bytes say, never its name; the server looks at them again (src/policy/library.ts).

import { encodingOf, kindOfFile } from "@rules/policy/library.ts";
import { Unreadable, type ReadText } from "./unreadable.ts";

/** How the older kind of Office file begins: what Word saved before .docx, and what a locked .docx is kept in. */
const OLDER = [0xd0, 0xcf, 0x11, 0xe0];
/** The part of it a locked file is in, named in letters of two bytes. */
const LOCKED_PART = "EncryptedPackage";
/** How a rich text file begins: text to a program, but its codes stand among its words. */
const RICH_TEXT = [0x7b, 0x5c, 0x72, 0x74, 0x66];
const beginsWith = (bytes: Uint8Array, first: readonly number[]): boolean =>
  first.every((byte, index) => bytes[index] === byte);
const isLocked = (bytes: Uint8Array): boolean => new TextDecoder("utf-16le").decode(bytes).includes(LOCKED_PART);

/** A file's text; throws `Unreadable`, with why. Each reader is loaded only for a file of its sort. */
export async function readFile(bytes: Uint8Array<ArrayBuffer>): Promise<ReadText> {
  if (beginsWith(bytes, OLDER)) throw new Unreadable(isLocked(bytes) ? "locked" : "old");
  if (beginsWith(bytes, RICH_TEXT)) throw new Unreadable("old");
  switch (kindOfFile(bytes)) {
    case "text":
      return { text: new TextDecoder(encodingOf(bytes) ?? "utf-8").decode(bytes), leftOut: [] };
    case "word":
      return (await import("./read-word.ts")).readWord(bytes);
    case "pdf":
      return (await import("./read-pdf.ts")).readPdf(bytes);
    case null:
      throw new Unreadable("other");
  }
}
