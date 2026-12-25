// A line whose hyphenated words never break at a hyphen: "no-shows", "MM-ESS-0000001-B", "2026-08-01". The fonts draw
// no non-breaking hyphen, and a joining character would ride along into a copied code, so each such word stands in a
// span that does not wrap; the line breaks between words. One too long for a phone's line, as an ID, is left to break.
// For what a screen draws: the words read and copy as written.
//
//   <WholeWords text={copy.notHeld(labels)} />

import styles from "./whole-words.module.css";

/** A run of letters and figures with a hyphen inside it, and any mark it ends with. */
const HYPHENATED = /(\S*\w-\w\S*)/u;

/** The most characters a list row's line holds on the narrowest phone, beside the figure at its end. */
const LINE = 24;

export function WholeWords({ text }: { readonly text: string }) {
  const parts = text.split(HYPHENATED);
  if (parts.length === 1) return text;
  // split keeps each hyphenated word at an odd place, between the words around it. In one span, so a line laid out in
  // parts, as a phone's card is, takes it as one.
  return (
    <span>
      {parts.map((part, at) =>
        at % 2 === 1 && part.length <= LINE ? (
          <span key={at} className={styles.whole}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}
