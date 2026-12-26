// The rules of a call's review (src/policy/call-reviews.ts): what stands after a change, which call and which kind is
// read first. Every word is made up.

import { describe, expect, it } from "vitest";
import {
  changed,
  changesNothing,
  firstScored,
  isScored,
  judgedAtFirst,
  scoreOfJudged,
  standingOf,
  worstKind,
  worstLine,
} from "../../../src/policy/call-reviews.ts";

const line = (key: string) => ({ key, question: `Did it ${key}?`, yes_when: "It did" });
const CARD = { scorecard: ["greet", "ask", "listen", "end"].map(line), never: ["Said a price", "Claimed a cure"] };
const GIVEN = { lines: { greet: "yes", ask: "partly", listen: "yes", end: "no" }, broken: [] } as const;

describe("a call's first score", () => {
  it("has every line of its version, one not answered not known", () => {
    const first = firstScored(CARD, { lines: { greet: "yes" }, broken: [] });
    expect(first?.kept.lines.map(({ answer }) => answer)).toEqual(["yes", "not_known", "not_known", "not_known"]);
    expect(first?.score).toBe(100);
  });

  it("is none where the provider answered nothing", () => {
    expect(firstScored(CARD, { lines: {}, broken: [] })).toBeNull();
  });

  it("leaves out a rule its version does not have", () => {
    expect(firstScored(CARD, { ...GIVEN, broken: [7] })).toMatchObject({ kept: { broken: [] }, score: 63 });
  });

  it.each([
    ["done", 40, "them", true],
    ["done", 40, null, true],
    ["done", 40, "somebody_else", false],
    ["failed", 12, "them", true],
    ["failed", 0, null, false],
    ["voicemail", 9, null, false],
  ] as const)("of a call that came to %s after %i seconds with %s is kept: %s", (result, seconds, spoke, isKept) => {
    expect(isScored({ result, seconds, spoke })).toBe(isKept);
  });
});

describe("a change", () => {
  const first = firstScored(CARD, GIVEN);
  const stands = judgedAtFirst(first?.kept ?? null);

  it("moves its own line alone", () => {
    const after = changed(CARD, stands, { what: "line", line: "ask", answer: "yes" });
    expect(after?.lines).toEqual({ ...GIVEN.lines, ask: "yes" });
    expect(after && scoreOfJudged(CARD, after)).toBe(75);
  });

  it("of a line or a rule that is not there is none", () => {
    expect(changed(CARD, stands, { what: "line", line: "sing", answer: "yes" })).toBeNull();
    expect(changed(CARD, stands, { what: "rules", broken: [2] })).toBeNull();
  });
});

it("tells a change that leaves a call as it stands: a line's own answer, or the same rules in any order", () => {
  const stands = { lines: { greet: "yes" }, broken: [1, 0] } as const;
  const line = (key: string, answer: "yes" | "no" | "not_known") => ({ what: "line", line: key, answer }) as const;
  expect(
    [line("greet", "yes"), line("greet", "no")].map((each) => changesNothing({ ...stands, broken: [1, 0] }, each)),
  ).toEqual([true, false]);
  // A line nobody answered is not known already.
  expect(changesNothing({ lines: {}, broken: [] }, line("ask", "not_known"))).toBe(true);
  expect(
    [[0, 1], [1, 0, 0], [0], [0, 2], []].map((broken) =>
      changesNothing({ lines: {}, broken: [1, 0] }, { what: "rules", broken }),
    ),
  ).toEqual([true, true, false, false, false]);
});

it.each([
  [0, 1, "rule_broken"],
  [69, 0, "low"],
  [70, 0, "fine"],
  [null, 0, "not_scored"],
] as const)("a score of %s with %i rules broken is %s", (score, broken, standing) => {
  expect(standingOf(score, broken, 70)).toBe(standing);
});

it("the line that cost most is a no before a partly, and none where nothing was lost", () => {
  expect(worstLine(CARD, { lines: GIVEN.lines, broken: [] })).toEqual({ key: "end", answer: "no" });
  expect(worstLine(CARD, { lines: { greet: "yes", ask: "not_known" }, broken: [] })).toBeNull();
});

describe("the kind a week's sentence is about", () => {
  const kind = (name: string, score: number | null, was: number | null) => ({ name, score, was, low_below: 70 });
  it("is the lowest of those low, else the one that fell most, else none", () => {
    const [fell, low, lower] = [kind("fell", 71, 95), kind("low", 68, 60), kind("lower", 61, 61)];
    expect(worstKind([fell, low, lower])).toBe(lower);
    expect(worstKind([kind("rose", 90, 80), fell, kind("dipped", 88, 90)])).toBe(fell);
    expect(worstKind([kind("rose", 90, 80), kind("new", 75, null), kind("unscored", null, 90)])).toBeNull();
    expect(worstKind([])).toBeNull();
  });
});
