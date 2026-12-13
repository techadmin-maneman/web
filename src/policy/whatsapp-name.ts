// The name a person gave themselves on WhatsApp, as we keep it. They may have put anything there: emoji, styled
// letters, a number, a link. Our messages greet people by name, so what is kept is letters alone, as a form takes one
// (packages/web-kit/names.ts).

import { isPersonName, MOST_NAME_LENGTH } from "@maneman/web-kit/names";

/** What draws nothing: the joiners and selectors inside an emoji, and those some scripts hold between two letters. */
const UNDRAWN = /\p{Default_Ignorable_Code_Point}/gu;
/** What no name holds, and a mark left behind by a symbol that went. */
const NOT_OF_A_NAME = /[^\p{L}\p{M}'’. -]+|(?<![\p{L}\p{M}])\p{M}+/gu;
/** A dot, hyphen or apostrophe with no letter before it, or a hyphen or apostrophe with none after. */
const STRAY = /(?<![\p{L}\p{M}])['’.-]+|['’-]+(?!\p{L})/gu;
/** A dot inside a word, as a web address has: a name starts a new word after one. */
const INNER_DOT = /\.(?=\S)/g;

/** The whole words of a name, as many as a form would take. */
function shortened(name: string): string {
  if (name.length <= MOST_NAME_LENGTH) return name;
  const cut = name.slice(0, MOST_NAME_LENGTH + 1);
  return cut.includes(" ") ? cut.slice(0, cut.lastIndexOf(" ")) : cut.slice(0, MOST_NAME_LENGTH);
}

/** "🔥 𝓡𝓪𝓱𝓾𝓵 Mehta 🔥" → "Rahul Mehta"; "" where what they put there holds no letter, or they gave none. */
export function nameFromWhatsapp(given: string | null): string {
  const letters = (given ?? "")
    .normalize("NFKC")
    .replace(UNDRAWN, "")
    .replace(NOT_OF_A_NAME, " ")
    .replace(STRAY, " ")
    .replace(INNER_DOT, ". ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.$/, "");
  const name = shortened(letters);
  return isPersonName(name) ? name : "";
}
