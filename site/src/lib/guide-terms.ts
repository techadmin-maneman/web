// The terms a guide's section explains, a paragraph each: "Single knot: one small knot…", "80%, light: the scalp
// shows…". The page sets each in bold. One colon alone is a sentence ("Two things: the hair patch, and…"), so terms
// come two or more to a section. "The crown: …" counts beside others that open with The, never beside plain terms,
// where it is the sentence that leads into them.

export interface GuideTerm {
  readonly term: string;
  readonly rest: string;
}

/** Up to five words, then a colon and the rest. */
const NAMED = /^([A-Z\d][\w%,-]*(?:\s[\w%.,-]+){0,4}): (.+)$/;
const OPENS_WITH_THE = /^(?:The|A) /;

/** For each paragraph, its term and the rest, or null where it is a sentence. */
export function termsIn(paragraphs: readonly string[]): readonly (GuideTerm | null)[] {
  const found = paragraphs.map((paragraph) => {
    const [, term, rest] = NAMED.exec(paragraph) ?? [];
    return term === undefined || rest === undefined ? null : { term, rest };
  });
  const alike = (one: GuideTerm) =>
    found.filter((other) => other !== null && OPENS_WITH_THE.test(other.term) === OPENS_WITH_THE.test(one.term));
  return found.map((one) => (one !== null && alike(one).length > 1 ? one : null));
}
