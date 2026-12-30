// A kind of call (docs/decisions/0453-kinds-of-call.md): what ops set up for it on the console, a version at a time. Its
// words are checked in ./call-kind-words.ts, and its calls are scored by ./call-scores.ts. Nothing here names who
// places a call.

import { z } from "zod";
import type { Area } from "./areas.ts";
import { ASK_TYPES } from "./flow-asks.ts";
import { inOwnPlaces, need, type RouteNeed } from "./route-need.ts";

const Key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);

/** Who reviews a kind's calls, and changes and approves the kind. */
export const TEAMS = ["growth", "care"] as const;
export type Team = (typeof TEAMS)[number];

const AREA_OF: Readonly<Record<Team, Area>> = { growth: "growth", care: "clients_care" };
/** What changing or approving a team's kind asks: managing that team's area, everywhere. */
export const managingKindsOf = (team: Team): RouteNeed => need(AREA_OF[team], "manage");
/** What reading or reviewing the calls of a team's kinds asks, in each of the caller's own places. */
export const callsOf = (team: Team, level: "view" | "act"): RouteNeed => inOwnPlaces(AREA_OF[team], level);

/** What an answer may be: what a step's own copy of it may. */
export const FIND_TYPES = ASK_TYPES;
const Find = z.discriminatedUnion("type", [
  z.strictObject({ key: Key, name: z.string().min(1), type: z.enum(["yes_no", "day", "time", "number", "words"]) }),
  z.strictObject({
    key: Key,
    name: z.string().min(1),
    type: z.literal("one_of"),
    options: z.array(z.string().min(1)).min(2),
  }),
]);
export type Find = z.infer<typeof Find>;

/**
 * The person's details a kind may be told, in the groups the console shows. Skin, allergies, and any card or bank
 * detail are not among them, so no kind can pick one.
 */
export const DETAIL_GROUPS = {
  person: ["first_name", "full_name", "language", "lead_or_client"],
  home: ["area", "area_served", "address"],
  visit: ["visit_day", "visit_time", "technician_first_name"],
  patch: ["fit_date", "patch_range", "service_due", "hair_profile"],
  money: ["amount_due", "last_payment", "bought"],
  notes: ["staff_notes", "chats"],
} as const;
export type Detail = (typeof DETAIL_GROUPS)[keyof typeof DETAIL_GROUPS][number];
export const DETAILS: readonly Detail[] = Object.values(DETAIL_GROUPS).flat();

/** Whether its calls may book a demo, move a visit, or both. */
export const BOOKS = ["none", "demo", "move", "both"] as const;
type Books = (typeof BOOKS)[number];
export const booksDemos = (books: Books): boolean => books === "demo" || books === "both";
export const movesVisits = (books: Books): boolean => books === "move" || books === "both";
/** Both is kept as a demo and a mark beside it, so that a release that does not have it can read the kind. */
export const booksKept = (books: Books) =>
  ({ books: books === "both" ? "demo" : books, moves_too: books === "both" ? 1 : 0 }) as const;
export const booksRead = (kept: Books, movesToo: number): Books => (kept === "demo" && movesToo === 1 ? "both" : kept);
/** The voices and models to choose from, each by our own name for it; a new kind begins with the first of each. */
export const VOICES = ["sia", "asha", "meera"] as const;
export const MODELS = ["model_1", "model_2"] as const;
type Voice = (typeof VOICES)[number];
/** The first voice is kept as none, which a release that does not have it can read. */
export const voiceKept = (voice: Voice | null): Voice | null => (voice === VOICES[0] ? null : voice);
export const voiceRead = (kept: Voice | null): Voice => kept ?? VOICES[0];

const Line = z.strictObject({ key: Key, question: z.string().min(1), yes_when: z.string().min(1) });
/** One question a call is scored by, and what makes it a yes. */
export type Line = z.infer<typeof Line>;

/** What a version of a kind holds. Its text is empty until someone gives it. */
export const CallKindShape = z.strictObject({
  /** Who reviews its calls from when it is approved. */
  team: z.enum(TEAMS),
  opening_en: z.string(),
  opening_hi: z.string(),
  brief: z.string(),
  finds: z.array(Find),
  scorecard: z.array(Line),
  /** What a call must never do: one of them makes its score 0. */
  never: z.array(z.string().min(1)),
  /** The answer that says a call worked, `true` or `false` for a yes or a no; null until one is chosen. */
  worked: z.union([z.strictObject({ key: Key, is: z.string().min(1) }), z.null()]),
  /** A score below this is low. */
  low_below: z.number().int().min(1).max(100),
  told: z.array(z.enum(DETAILS)),
  /** The library files it uses, by ID and in the order of those; our own item goes to every kind, so it is not here. */
  library: z.array(Key),
  books: z.enum(BOOKS),
  model: z.union([z.enum(MODELS), z.null()]),
  voice: z.union([z.enum(VOICES), z.null()]),
});
export type CallKindShape = z.infer<typeof CallKindShape>;

/** The kind that answers our line, so it is never retired. */
export const ANSWERS_OUR_LINE = "calls_to_us";

/** A kind just added: what every kind begins with, and nothing written. */
export const newKind = (team: Team): CallKindShape => ({
  team,
  opening_en: "",
  opening_hi: "",
  brief: "",
  finds: [],
  scorecard: [
    { key: "facts_right", question: "Were its facts right?", yes_when: "All it said is in its brief or the library" },
  ],
  never: ["Said a price", "Claimed a cure", "Claimed to be a person"],
  worked: null,
  low_below: 70,
  told: ["first_name", "language"],
  library: [],
  books: "none",
  model: MODELS[0],
  voice: VOICES[0],
});

/** The answer that says a call worked, while its kind still finds it out; null once that answer or that choice is gone. */
export function workedStill({ worked, finds }: Pick<CallKindShape, "worked" | "finds">): CallKindShape["worked"] {
  return workedChoices(finds).some(({ key, is }) => key === worked?.key && is === worked.is) ? worked : null;
}

/** Every answer that may say a call worked, of those a kind finds out: a yes, a no, or one of a list. */
export const workedChoices = (finds: CallKindShape["finds"]): NonNullable<CallKindShape["worked"]>[] =>
  finds.flatMap((find) => {
    const listed = find.type === "one_of" ? find.options : [];
    return (find.type === "yes_no" ? ["true", "false"] : listed).map((is) => ({ key: find.key, is }));
  });

/** The same in words: "Wants a demo", "Wants to move it: No", or "What they needed: Service"; null for none. */
export function workedWhen({ worked, finds }: Pick<CallKindShape, "worked" | "finds">): string | null {
  const find = finds.find(({ key }) => key === worked?.key);
  if (worked === null || find === undefined) return null;
  if (find.type !== "yes_no") return `${find.name}: ${worked.is}`;
  return worked.is === "true" ? find.name : `${find.name}: No`;
}

/** What a kind cannot be approved without, in the order it is asked for. */
export const NEEDED = ["brief", "opening_en", "opening_hi", "scorecard", "model", "voice"] as const;
export type Needed = (typeof NEEDED)[number];

/** What a kind still needs before it can be approved; none once it may be. */
export const missingFrom = (shape: CallKindShape): Needed[] =>
  NEEDED.filter((part) => {
    const held = shape[part];
    return typeof held === "string" ? held.trim() === "" : held === null || held.length === 0;
  });

/** One thing a version changed of the one before it. An answer or a line is named as it now reads, or as it last did. */
export type KindChange =
  | { readonly part: "opening_en" | "opening_hi" | "brief" | "never" | "low_below" | "worked" }
  | { readonly part: "told" | "library" | "books" | "model" | "voice" | "team" }
  | {
      readonly part: "finds" | "scorecard";
      readonly key: string;
      readonly name: string;
      readonly how: "added" | "changed" | "removed";
    };

const ONE_VALUE = ["never", "low_below", "worked", "told", "library", "books", "model", "voice", "team"] as const;
const isEven = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other);

interface Keyed {
  readonly key: string;
}
function listChanges<Each extends Keyed>(
  part: "finds" | "scorecard",
  before: readonly Each[],
  now: readonly Each[],
  nameOf: (each: Each) => string,
): KindChange[] {
  const was = new Map(before.map((each) => [each.key, each]));
  const kept = new Set(now.map(({ key }) => key));
  return [
    ...now.flatMap((each): KindChange[] => {
      const old = was.get(each.key);
      if (old !== undefined && isEven(old, each)) return [];
      return [{ part, key: each.key, name: nameOf(each), how: old === undefined ? "added" : "changed" }];
    }),
    ...before
      .filter(({ key }) => !kept.has(key))
      .map((each): KindChange => ({ part, key: each.key, name: nameOf(each), how: "removed" })),
  ];
}

/** What differs between two versions, in the order a kind's page has it; none where they are the same. */
export const changesBetween = (before: CallKindShape, now: CallKindShape): KindChange[] => [
  ...(["opening_en", "opening_hi", "brief"] as const)
    .filter((part) => before[part] !== now[part])
    .map((part) => ({ part })),
  ...listChanges("finds", before.finds, now.finds, ({ name }) => name),
  ...listChanges("scorecard", before.scorecard, now.scorecard, ({ question }) => question),
  ...ONE_VALUE.filter((part) => !isEven(before[part], now[part])).map((part) => ({ part })),
];

interface Lost {
  readonly key: string;
  readonly choices: string[] | null;
}
/**
 * The answers a flow's branch could lose by a version: those taken out, given another type, or left with fewer
 * choices, each with the choices it no longer has (none where the whole answer is lost). A new name loses nothing.
 */
export function answersLost(before: CallKindShape, now: CallKindShape): Lost[] {
  const next = new Map(now.finds.map((find) => [find.key, find]));
  return before.finds.flatMap((find): Lost[] => {
    const is = next.get(find.key);
    if (is?.type !== find.type) return [{ key: find.key, choices: null }];
    if (find.type !== "one_of" || is.type !== "one_of") return [];
    const choices = find.options.filter((choice) => !is.options.includes(choice));
    return choices.length === 0 ? [] : [{ key: find.key, choices }];
  });
}
