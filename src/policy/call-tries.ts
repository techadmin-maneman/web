// How a kind's newest words did against those its calls go by (docs/decisions/0467-a-change-is-tried-first.md): each try
// is one test call with one caller, played by one of the team. All that is said of tries is worked out here from their
// rows, for the console and the server alike.

import { changesBetween, type CallKindShape } from "./call-kinds.ts";
import type { FirstScore } from "./call-reviews.ts";
import { movedBy } from "./call-scores.ts";

/** What a call by a version says, and is read and scored by, in one text: all it holds but what ops alone see. */
export function saidIn({ team: _team, low_below: _low, worked: _worked, ...said }: CallKindShape): string {
  return JSON.stringify(said);
}

/** Where a try stands, and all that is ever written of it. */
export const TRY_STATES = ["placing", "calling", "scored", "not_scored", "nobody", "not_placed", "not_known"] as const;
/** Which words a try was rung by: the newest, those calls go by where a draft came after them, or some before both. */
export const TRIED_WORDS = ["newest", "on_calls", "earlier"] as const;

/** A try that was scored. */
export interface ScoredTry {
  readonly id: string;
  readonly caller: string;
  /** What was said on it, as its version's own `said` has it. */
  readonly said: string;
  readonly placed_at: string;
  readonly score: number;
  readonly scored: FirstScore;
}
export interface TriedVersion {
  readonly said: string;
  readonly shape: CallKindShape;
}

export const COMPARED = ["better", "worse", "same", "rung", "not_rung"] as const;
export type Compared = (typeof COMPARED)[number];
/** One caller: the try that counts on the version calls go by, and on the new one. */
export interface CallerTried {
  readonly caller: string;
  readonly now: ScoredTry | null;
  readonly next: ScoredTry | null;
  /** Of the new version, or of the one on calls where none is new. */
  readonly is: Compared;
  /** What the new call did better or worse, as its reader put it; null where that is nothing, or not told. */
  readonly why: string | null;
}

/** How many callers did each way. */
export function countsOf(callers: readonly { readonly is: Compared }[]): Record<Compared, number> {
  const count = (is: Compared) => callers.filter((each) => each.is === is).length;
  return {
    better: count("better"),
    worse: count("worse"),
    same: count("same"),
    rung: count("rung"),
    not_rung: count("not_rung"),
  };
}

/** How the new words stand, for whoever approves them. */
export const STANDS = ["nothing_said", "not_tested", "worse", "as_good", "nothing_to_compare"] as const;
type TriesStand = (typeof STANDS)[number];
export interface Tried {
  readonly callers: readonly CallerTried[];
  readonly counts: Readonly<Record<Compared, number>>;
  /** Why no caller is compared, whoever was rung; null where they can be. */
  readonly alone: "nothing_new" | "first" | "scorecard" | null;
  /** Over the callers with a score on both; null where there is none. */
  readonly averages: { readonly now: number; readonly next: number } | null;
  readonly stands: TriesStand;
}

/** Whether a caller holds the new words up: they did worse, or broke a rule, whatever they are compared with. */
export const holdsUp = ({ is, next }: CallerTried): boolean =>
  is === "worse" || (next !== null && next.scored.broken.length > 0);

/** Every try that counts, as whoever approves names what they read. */
export const countedIn = (
  callers: readonly { readonly now: { readonly id: string } | null; readonly next: { readonly id: string } | null }[],
): string[] => callers.flatMap(({ now, next }) => [now, next].flatMap((each) => each?.id ?? [])).toSorted();

/** The try that counts for a caller and a version: the last placed of those scored on its very words. */
function countedFor(caller: string, version: TriedVersion | null, tries: readonly ScoredTry[]): ScoredTry | null {
  const own = tries.filter((each) => each.caller === caller && each.said === version?.said);
  const isLater = (one: ScoredTry, other: ScoredTry) =>
    one.placed_at === other.placed_at ? one.id > other.id : one.placed_at > other.placed_at;
  return own.reduce<ScoredTry | null>((last, each) => (last !== null && isLater(last, each) ? last : each), null);
}

function whyAlone(live: TriedVersion | null, fresh: TriedVersion | null): Tried["alone"] {
  if (fresh === null) return "nothing_new";
  if (live === null) return "first";
  const isScoredAnew = changesBetween(live.shape, fresh.shape).some(
    ({ part }) => part === "scorecard" || part === "never",
  );
  return isScoredAnew ? "scorecard" : null;
}

function comparedAs(now: ScoredTry | null, next: ScoredTry | null, alone: Tried["alone"]): Compared {
  const rung = alone === "nothing_new" ? now : next;
  if (rung === null) return "not_rung";
  if (alone !== null || now === null || next === null) return "rung";
  if (next.score === now.score) return "same";
  return next.score > now.score ? "better" : "worse";
}

/** A rule it broke first, and else the line that moved most the way the score did, the first of those that moved as far. */
function whyIs(is: Compared, now: ScoredTry | null, next: ScoredTry | null): string | null {
  if (next === null || is === "same") return null;
  const [broken] = next.scored.broken;
  if (broken !== undefined) return broken.why;
  if (now === null || is === "rung") return null;
  const was = new Map(now.scored.lines.map(({ key, answer }) => [key, answer]));
  let most = { by: 0, why: null as string | null };
  for (const { key, answer, why } of next.scored.lines) {
    const by = movedBy(was.get(key) ?? "not_known", answer) * (is === "better" ? 1 : -1);
    if (by > most.by) most = { by, why };
  }
  return most.why;
}

const averageOf = (scores: readonly number[]): number =>
  Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);

function standsAs(callers: readonly CallerTried[], { better, same, rung }: Tried["counts"], alone: Tried["alone"]) {
  if (alone === "nothing_new") return "nothing_said";
  if (callers.some(holdsUp)) return "worse";
  if (better + same > 0) return "as_good";
  return rung > 0 ? "nothing_to_compare" : "not_tested";
}

/**
 * How a kind's callers did, in the order given, on the version calls go by and on its draft. A draft that says no other
 * thing than those calls do is nothing new: its tries are theirs.
 */
export function triedOn(
  { live, draft }: { readonly live: TriedVersion | null; readonly draft: TriedVersion | null },
  callers: readonly string[],
  tries: readonly ScoredTry[],
): Tried {
  const fresh = draft !== null && draft.said !== live?.said ? draft : null;
  const alone = whyAlone(live, fresh);
  const tried = callers.map((caller): CallerTried => {
    const now = countedFor(caller, live, tries);
    const next = countedFor(caller, fresh, tries);
    const is = comparedAs(now, next, alone);
    return { caller, now, next, is, why: whyIs(is, now, next) };
  });
  const counts = countsOf(tried);
  const both = alone === null ? tried.flatMap(({ now, next }) => (now && next ? [{ now, next }] : [])) : [];
  const averages =
    both.length === 0
      ? null
      : { now: averageOf(both.map(({ now }) => now.score)), next: averageOf(both.map(({ next }) => next.score)) };
  return { callers: tried, counts, alone, averages, stands: standsAs(tried, counts, alone) };
}

const ALONE = {
  nothing_new: "",
  first: ". The first version, so nothing to compare",
  scorecard: ". The scorecard changed, so nothing to compare",
} as const;
/** The callers rung, by how they did, each with its words: "worse in 1". */
export const comparedInWords = ({ better, worse, same, rung }: Omit<Tried["counts"], "not_rung">) =>
  (
    [
      ["better", better, `better in ${String(better)}`],
      ["worse", worse, `worse in ${String(worse)}`],
      ["same", same, `same in ${String(same)}`],
      ["rung", rung, `${String(rung)} with nothing to compare`],
    ] as const
  ).flatMap(([is, many, words]) => (many === 0 ? [] : [{ is, words }]));

/** The tries in a line, with every caller in it once. The averages come after it, never alone. */
export function triesInWords({
  counts,
  alone,
  callers,
}: Pick<Tried, "counts" | "alone"> & { readonly callers: { readonly length: number } }): string {
  const { rung, not_rung: notRung } = counts;
  if (callers.length === notRung) return "Not tried yet";
  if (alone !== null) return `${String(rung)} of ${String(callers.length)} rung${ALONE[alone]}`;
  const left = notRung === 0 ? [] : [`${String(notRung)} not rung`];
  const said = [...comparedInWords(counts).map(({ words }) => words), ...left].join(", ");
  return said.charAt(0).toUpperCase() + said.slice(1);
}
