// What ops may write of a kind of call (./call-kinds.ts), checked as a call's words are (./call-words.ts): no price, link
// or phone number, no detail but the first name, and each opening line in its own language.

import {
  LONGEST_NAME,
  nameRefusal,
  scriptRefusal,
  withoutName,
  textRefusal,
  type NameRefusal,
  type Refusal,
} from "./call-words.ts";
import type { CallKindShape, Find, Line } from "./call-kinds.ts";
import { nameKey } from "./word-checks.ts";

/** The longest each may be, in characters. */
export const LONGEST = { name: 60, opening: 400, brief: 6000, find: LONGEST_NAME, yes_when: 200 } as const;
/** The most a kind may find out, be scored by or never do, and the most choices of a list. */
export const MOST = 20;

/** An opening line somebody whose name we do not have could not be greeted by. */
interface UnreadOpening {
  readonly at: "opening_en" | "opening_hi";
  readonly why: "needs_name";
}
type ListRefusal = NameRefusal | "twice" | "too_many";
export type KindRefusal =
  | { readonly at: "opening_en" | "opening_hi" | "brief"; readonly why: Refusal | "language" }
  | UnreadOpening
  | { readonly at: "never"; readonly why: ListRefusal }
  /** `each` is the place in its list of what is refused, from 0; null where the list is too long. */
  | { readonly at: "finds"; readonly each: number; readonly box: "name" | "choices"; readonly why: ListRefusal }
  | {
      readonly at: "scorecard";
      readonly each: number;
      readonly box: "question" | "yes_when";
      readonly why: ListRefusal;
    }
  | { readonly at: "finds" | "scorecard"; readonly each: null; readonly why: "too_many" };

/** Whether two names read alike, so that nobody could tell one from the other. */
const isOneName = (one: string, other: string): boolean => nameKey(one) === nameKey(other);
const isTwice = (name: string, before: readonly string[]): boolean => before.some((other) => isOneName(name, other));

/** Why one line of a list is refused, beside those before it. */
function eachRefusal(name: string, before: readonly string[]): ListRefusal | null {
  return nameRefusal(name) ?? (isTwice(name, before) ? "twice" : null);
}

function listRefusal(names: readonly string[]): ListRefusal | null {
  if (names.length > MOST) return "too_many";
  for (const [at, name] of names.entries()) {
    const why = eachRefusal(name, names.slice(0, at));
    if (why !== null) return why;
  }
  return null;
}

function findsRefusal(finds: readonly Find[]): KindRefusal | null {
  if (finds.length > MOST) return { at: "finds", each: null, why: "too_many" };
  const names = finds.map(({ name }) => name);
  for (const [each, find] of finds.entries()) {
    const named = eachRefusal(find.name, names.slice(0, each));
    if (named !== null) return { at: "finds", each, box: "name", why: named };
    const listed = find.type === "one_of" ? listRefusal(find.options) : null;
    if (listed !== null) return { at: "finds", each, box: "choices", why: listed };
  }
  return null;
}

function scorecardRefusal(lines: readonly Line[]): KindRefusal | null {
  if (lines.length > MOST) return { at: "scorecard", each: null, why: "too_many" };
  const asked = lines.map(({ question }) => question);
  for (const [each, line] of lines.entries()) {
    const why = eachRefusal(line.question, asked.slice(0, each));
    if (why !== null) return { at: "scorecard", each, box: "question", why };
    const said = nameRefusal(line.yes_when, LONGEST.yes_when);
    if (said !== null) return { at: "scorecard", each, box: "yes_when", why: said };
  }
  return null;
}

/** The first opening line that cannot be read without a name; null where each can. */
export function unreadOpening(given: Partial<Pick<CallKindShape, "opening_en" | "opening_hi">>): UnreadOpening | null {
  const at = (["opening_en", "opening_hi"] as const).find((each) => withoutName(given[each] ?? "") === null);
  return at === undefined ? null : { at, why: "needs_name" };
}

/** The parts of a kind that hold words ops write. */
type Written = Partial<Pick<CallKindShape, "opening_en" | "opening_hi" | "brief" | "finds" | "scorecard" | "never">>;

/**
 * Why what a change gives may not be kept; null where it may. Only what is given is looked at, so a kind is written a
 * part at a time. The Hindi alone may be emptied, as the English is often written again first.
 */
export function kindRefusal(given: Written): KindRefusal | null {
  const { opening_en: en, opening_hi: hi, brief, finds, scorecard, never } = given;
  const texts = [
    { at: "opening_en", why: en === undefined ? null : scriptRefusal(en, "en", LONGEST.opening) },
    { at: "opening_hi", why: (hi ?? "").trim() === "" ? null : scriptRefusal(hi ?? "", "hi", LONGEST.opening) },
    { at: "brief", why: brief === undefined ? null : textRefusal(brief, LONGEST.brief) },
  ] as const;
  for (const { at, why } of texts) if (why !== null) return { at, why };
  const unread = unreadOpening(given);
  if (unread !== null) return unread;
  if (never !== undefined) {
    const why = never.length === 0 ? "empty" : listRefusal(never);
    if (why !== null) return { at: "never", why };
  }
  return findsRefusal(finds ?? []) ?? scorecardRefusal(scorecard ?? []);
}

/** The field a refusal names: "brief.price", "finds.1.choices.twice" or "scorecard.too_many". */
export function refusedField(refused: KindRefusal): string {
  if (!("each" in refused)) return `${refused.at}.${refused.why}`;
  if (refused.each === null) return `${refused.at}.${refused.why}`;
  return `${refused.at}.${String(refused.each)}.${refused.box}.${refused.why}`;
}

/** The kinds' names it may not take: a kind is chosen by its name, so no two are one. */
export function kindNameRefusal(name: string, taken: readonly string[]): ListRefusal | null {
  return nameRefusal(name, LONGEST.name) ?? (isTwice(name, taken) ? "twice" : null);
}

/** A key of its own from what ops wrote, which nothing before it had: "Day that suits" is "day_that_suits". */
function newKey(name: string, used: ReadonlySet<string>, otherwise: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  const own = words === "" ? otherwise : words;
  let key = own;
  for (let nth = 2; used.has(key); nth += 1) key = `${own}_${String(nth)}`;
  return key;
}

/** One of a list as it is given: with the key it has, or null where it is new. */
export type Given<Each extends { readonly key: string }> = Each extends unknown
  ? Omit<Each, "key"> & { readonly key: string | null }
  : never;

/**
 * A list as it is kept, each with its key. What a flow or a past call reads by a key stays that key's: a new one takes
 * none that `used`, every one the kind ever had, holds, but where it `isAgain` one taken out, which it then is. Null
 * where a key was given that the kind has never had, or twice.
 */
function withKeys<Each extends { readonly key: string }>(
  given: readonly Given<Each>[],
  used: readonly Each[],
  {
    nameOf,
    isAgain,
    otherwise,
  }: {
    readonly nameOf: (each: Given<Each>) => string;
    readonly isAgain: (each: Given<Each>, old: Each) => boolean;
    readonly otherwise: string;
  },
): Each[] | null {
  const taken = new Set(given.flatMap(({ key }) => key ?? []));
  const known = new Set(used.map(({ key }) => key));
  if (taken.size < given.filter(({ key }) => key !== null).length || [...taken].some((key) => !known.has(key))) {
    return null;
  }
  return given.map((each) => {
    if (each.key !== null) return each as unknown as Each;
    const again = used.findLast((old) => !taken.has(old.key) && isAgain(each, old));
    const key = again?.key ?? newKey(nameOf(each), new Set([...known, ...taken]), otherwise);
    taken.add(key);
    return { ...each, key } as unknown as Each;
  });
}

/** The answers to find out as they are kept: one of the same name and type as one taken out is that one again. */
export const findsWithKeys = (given: readonly Given<Find>[], used: readonly Find[]): Find[] | null =>
  withKeys<Find>(given, used, {
    nameOf: ({ name }) => name,
    isAgain: (find, old) => find.type === old.type && isOneName(find.name, old.name),
    otherwise: "answer",
  });

/** The scorecard's lines as they are kept: the same question as one taken out is that one again. */
export const linesWithKeys = (given: readonly Given<Line>[], used: readonly Line[]): Line[] | null =>
  withKeys<Line>(given, used, {
    nameOf: ({ question }) => question,
    isAgain: (line, old) => isOneName(line.question, old.question),
    otherwise: "line",
  });
