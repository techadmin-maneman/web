// The short reference a site visitor's WhatsApp message carries, "(code M7K2Q9XP)", which ties the chat to where the
// visit came from (docs/decisions/0288-attribution-and-conversions.md). The API gives each visitor one; the site puts it at the
// end of the words the chat opens with, and the WhatsApp webhook reads it back. Its letters are those no one misreads.

export const REF_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Eight: too many to guess a visitor's by messaging guesses, still short enough to read. */
export const REF_LENGTH = 8;

/** A reference on its own, as the API gives it. */
export const REF_PATTERN = new RegExp(`^[${REF_ALPHABET}]{${String(REF_LENGTH)}}$`);

/** The line the message ends with: in brackets, as a code the visitor leaves alone. */
export const refLine = (ref: string): string => `(code ${ref})`;

const CODE = `([${REF_ALPHABET}]{${String(REF_LENGTH)}})`;
/** The space between the word and the code, with its ":" if any: one way to read it, so spaces cost no retries. */
const BETWEEN = String.raw`\s*(?:[:#-]\s*)?`;
/** "(code M7K2Q9XP)", in its brackets: a client's own "code", as a discount's, is not one. */
const IN_BRACKETS = new RegExp(String.raw`\(\s*code${BETWEEN}${CODE}\s*\)`, "i");
/** "Ref M7K2Q9XP", the line before it, which a page opened before the change still sends. */
const AS_BEFORE = new RegExp(String.raw`\bref${BETWEEN}${CODE}\b`, "i");

/** A message without the reference at its end: what its sender has to say. */
export const withoutRef = (text: string): string => text.replace(IN_BRACKETS, "").trim();

/** The reference a message carries, in capitals, or null; a client who retypes it in small letters is still read. */
export function refIn(text: string): string | null {
  const upper = text.toUpperCase();
  return (IN_BRACKETS.exec(upper) ?? AS_BEFORE.exec(upper))?.[1] ?? null;
}
