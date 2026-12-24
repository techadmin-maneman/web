// The text of a file chosen for the call library, read in the browser (docs/decisions/0454-the-call-library.md). What it
// is, its own bytes say, never its name; the server looks at them again (src/policy/library.ts).

import { kindOfFile } from "@rules/policy/library.ts";
import { Unreadable } from "./unreadable.ts";

/** How a Word file a password locks begins: an older kind of container, with the locked file inside. */
const LOCKED = [0xd0, 0xcf, 0x11, 0xe0];

/** A file's text; throws `Unreadable`, with why. Each reader is loaded only for a file of its sort. */
export async function readFile(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (LOCKED.every((byte, index) => bytes[index] === byte)) throw new Unreadable("locked");
  switch (kindOfFile(bytes)) {
    case "text":
      return new TextDecoder().decode(bytes);
    case "word":
      return (await import("./read-word.ts")).readWord(bytes);
    case "pdf":
      return (await import("./read-pdf.ts")).readPdf(bytes);
    case null:
      throw new Unreadable("other");
  }
}
