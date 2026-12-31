// A line as drawn, each value in it kept on one line: a figure with the word after it ("60 minutes", "11:05 am",
// "22 Aug", "2 घंटे"), a month or a short weekday with the figure after it ("Aug 2027", "Sun 19"), "Rs." or "+91" with
// its figure, a percentage with what it is of ("20% grey"), a size ("8 × 10"), and a phone number's groups, masked too. A narrow
// line then breaks between words, never inside a value; a weekday written whole may stand on the line above its date
// ("Monday / 7 December"), as a heading at 130% text needs. Only for what a screen draws: a message, a record or an
// export keeps its plain spaces, so the formatters themselves do not use it.

const NAMED =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|" +
  "Nov(?:ember)?|Dec(?:ember)?|Mon|Tue|Wed|Thu|Fri|Sat|Sun)";
const NAMED_THEN_FIGURE = new RegExp(`\\b(${NAMED}) (?=\\d)`, "g");

export const keptWhole = (line: string): string =>
  line
    .replace(/(\d) (?=[\p{L}%])/gu, "$1 ")
    .replace(NAMED_THEN_FIGURE, "$1 ")
    .replace(/(Rs\.|₹|\+91) (?=\d)/g, "$1 ")
    .replace(/(\d) (?=\d)/g, "$1 ")
    .replace(/(\d) × (?=\d)/g, "$1 × ")
    .replace(/(\dxxx) (?=x\d{4})/g, "$1 ")
    .replace(/(\d%) (?=\p{L})/gu, "$1 ");

/** As keptWhole, an amount in two units ("14 bottles + 60 ml") on one line too: for a row wide enough to hold one. */
export const amountsWhole = (line: string): string => keptWhole(line).replace(/(\p{L}) \+ (?=\d)/gu, "$1\u00a0+\u00a0");

/** A code as drawn ("ESS-2611"), its hyphens no place to break a line. */
export const codeWhole = (code: string): string => code.replaceAll("-", "-\u2060");

/** A drawn line as it leaves the page, for a search result or a shared link's card: its spaces plain again. */
export const plainSpaces = (line: string): string => line.replaceAll(" ", " ");

/** An area's name as drawn, each word kept with the figure after it ("Sec 12", "DLF 3"), as a line of prose need not. */
export const areaWhole = (area: string): string => area.replace(/(\p{L}\.?) (?=\d)/gu, "$1 ");

/** A line as WhatsApp draws it in a form: its values whole, and its last word kept with the one before, never alone. */
export const formLine = (line: string): string => areaWhole(keptWhole(line)).replace(/ (?=\S+$)/, " ");

/**
 * A link's words with its first two and its last two kept together ("Open Devansh Kohli" whole), so neither "Open" nor a
 * surname stands alone on a line, while a long name may still break between its middle words.
 */
export const joinedEnds = (words: string): string => words.replace(/ /, "\u00a0").replace(/ (?=\S+$)/, "\u00a0");

/** A line of parts as drawn, "Lead · Gurgaon", each dot kept with the part before it: a wrapped line starts with a word. */
export const dotsKept = (line: string): string => line.replaceAll(" · ", " · ");

/** Parts drawn on a line with dots between, those given. */
export const dotted = (...parts: readonly (string | null | undefined)[]): string =>
  dotsKept(parts.filter((part) => part !== null && part !== undefined && part !== "").join(" · "));

/** As dotted, the parts never parted from each other: a time, and what became of the message sent then. */
export const dottedWhole = (...parts: readonly (string | null | undefined)[]): string =>
  dotted(...parts).replaceAll("\u00a0· ", "\u00a0·\u00a0");

/** A message's own words as drawn: its values whole, a range of times or dates ("4–4:30 pm") among them. */
export const messageWhole = (words: string): string => keptWhole(words).replace(/–(?=\d)/g, "–\u2060");
