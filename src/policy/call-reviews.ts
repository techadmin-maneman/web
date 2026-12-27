// What a team says of a call's score (docs/decisions/0465-calls-reviewed.md): how a call was first scored, how it stands
// after what they changed, and which is read first. The score itself is worked out in ./call-scores.ts.

import { z } from "zod";
import type { CallKindShape } from "./call-kinds.ts";
import { isLow, LINE_ANSWERS, scoreOf, type LineAnswer } from "./call-scores.ts";
import { isUnanswered, keptNote, type CallResult, type Spoke } from "./calls.ts";

/** A call as it was first scored, kept on it and never written over. `why` is null where the reader gave no reason. */
export const FirstScore = z.strictObject({
  lines: z.array(z.strictObject({ key: z.string(), answer: z.enum(LINE_ANSWERS), why: z.string().nullable() })),
  /** The rules it broke, each by its place in its version's list. */
  broken: z.array(z.strictObject({ rule: z.number().int(), why: z.string().nullable() })),
});
export type FirstScore = z.infer<typeof FirstScore>;

/** How a call stands: each line's answer by its key, and the rules it broke. */
export const Judged = z.strictObject({
  lines: z.record(z.string(), z.enum(LINE_ANSWERS)),
  broken: z.array(z.number().int()),
});
export type Judged = z.infer<typeof Judged>;

export interface FirstScored {
  readonly kept: FirstScore;
  readonly score: number | null;
}

type Scorecard = Pick<CallKindShape, "scorecard" | "never">;

/**
 * Whether what a call was scored is kept: somebody took it, and it was not somebody else, of whose talk nothing is kept
 * (docs/decisions/0461-what-a-call-is-told.md, point 13).
 */
export const isScored = (call: {
  readonly result: CallResult;
  readonly seconds: number;
  readonly spoke?: Spoke | null;
}): boolean => !isUnanswered(call) && call.spoke !== "somebody_else";

interface Given {
  readonly lines: Readonly<Record<string, LineAnswer>>;
  readonly broken: readonly number[];
  readonly why?: {
    readonly lines: Readonly<Record<string, string>>;
    readonly broken: Readonly<Record<number, string>>;
  };
}

/** A call's first score, by its version's own lines and rules; null where the provider answered none of them. */
export function firstScored({ scorecard, never }: Scorecard, { lines, broken, why }: Given): FirstScored | null {
  const kept = {
    lines: scorecard.map(({ key }) => ({
      key,
      answer: lines[key] ?? "not_known",
      why: keptNote(why?.lines[key] ?? null),
    })),
    broken: broken.filter((rule) => rule in never).map((rule) => ({ rule, why: keptNote(why?.broken[rule] ?? null) })),
  };
  const isAnswered = kept.broken.length > 0 || scorecard.some(({ key }) => Object.hasOwn(lines, key));
  return isAnswered ? { kept, score: scoreOfJudged({ scorecard, never }, judgedAtFirst(kept)) } : null;
}

/** How a call stands before anybody changed it: each line not known, and no rule broken, where it was not scored. */
export const judgedAtFirst = (first: FirstScore | null): Judged => ({
  lines: Object.fromEntries((first?.lines ?? []).map(({ key, answer }) => [key, answer])),
  broken: (first?.broken ?? []).map(({ rule }) => rule),
});

export const scoreOfJudged = ({ scorecard }: Scorecard, { lines, broken }: Judged): number | null =>
  scoreOf(
    scorecard.map(({ key }) => lines[key] ?? "not_known"),
    broken.length > 0,
  );

/** What somebody changes of a call: one line, or all the rules it broke. */
export type Change =
  | { readonly what: "line"; readonly line: string; readonly answer: LineAnswer }
  | { readonly what: "rules"; readonly broken: readonly number[] };

/** How a call stands once changed; null for a line or a rule its version does not have. */
export function changed({ scorecard, never }: Scorecard, stands: Judged, change: Change): Judged | null {
  if (change.what === "line") {
    if (!scorecard.some(({ key }) => key === change.line)) return null;
    return { ...stands, lines: { ...stands.lines, [change.line]: change.answer } };
  }
  const broken = [...new Set(change.broken)].toSorted((one, other) => one - other);
  return broken.every((rule) => rule in never) ? { ...stands, broken } : null;
}

/** Whether a change leaves a call as it stands: the answer a line has, or the rules it broke already. */
export function changesNothing(stands: Judged, change: Change): boolean {
  if (change.what === "line") return (stands.lines[change.line] ?? "not_known") === change.answer;
  const next = new Set(change.broken);
  return next.size === new Set(stands.broken).size && stands.broken.every((rule) => next.has(rule));
}

/** Of the reviews of a call's rules, in turn, the last to change whether `rule` was broken; none where none did. */
export function lastToChange<Review extends { readonly broken: readonly number[] }>(
  rule: number,
  first: readonly number[],
  reviews: readonly Review[],
): Review | undefined {
  return reviews.findLast(
    ({ broken }, nth) => broken.includes(rule) !== (reviews[nth - 1]?.broken ?? first).includes(rule),
  );
}

/** Why a call is read when it is: a rule broken first, then a low score, one not scored, and the rest. */
export const STANDINGS = ["rule_broken", "low", "not_scored", "fine"] as const;
export type Standing = (typeof STANDINGS)[number];
export function standingOf(score: number | null, broken: number, lowBelow: number): Standing {
  if (broken > 0) return "rule_broken";
  if (score === null) return "not_scored";
  return isLow(score, lowBelow) ? "low" : "fine";
}

/** The line that cost a call most, the first of those as bad; null where none lost a point. */
export function worstLine(
  { scorecard }: Scorecard,
  { lines }: Judged,
): { key: string; answer: "no" | "partly" } | null {
  for (const answer of ["no", "partly"] as const) {
    const line = scorecard.find(({ key }) => lines[key] === answer);
    if (line !== undefined) return { key: line.key, answer };
  }
  return null;
}

/** What a kind's calls came to in a week, as far as its sentence goes by. */
interface KindWeek {
  readonly score: number | null;
  readonly was: number | null;
  readonly low_below: number;
}
/**
 * The kind the week's sentence is about: of those under their low mark the lowest, else the one that fell most since
 * the week before; null where none is low and none fell.
 */
export function worstKind<Kind extends KindWeek>(kinds: readonly Kind[]): Kind | null {
  const low = kinds.filter(({ score, low_below }) => isLow(score, low_below));
  const [lowest] = low.toSorted((one, other) => (one.score ?? 0) - (other.score ?? 0));
  if (lowest !== undefined) return lowest;
  const fallOf = ({ score, was }: KindWeek) => (score === null || was === null ? 0 : was - score);
  const [fell] = kinds.toSorted((one, other) => fallOf(other) - fallOf(one));
  return fell !== undefined && fallOf(fell) > 0 ? fell : null;
}
