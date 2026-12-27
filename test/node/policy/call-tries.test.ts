// What a kind's test calls come to (src/policy/call-tries.ts): which try counts, what it is compared with, and what is
// said of them all. Every word and score is made up.

import { describe, expect, it } from "vitest";
import { newKind, type CallKindShape } from "../../../src/policy/call-kinds.ts";
import type { LineAnswer } from "../../../src/policy/call-scores.ts";
import {
  holdsUp,
  saidIn,
  triedOn,
  triesInWords,
  type Compared,
  type ScoredTry,
  type TriedVersion,
} from "../../../src/policy/call-tries.ts";

const line = (key: string) => ({ key, question: `Did it ${key}?`, yes_when: "It did" });
const LIVE: CallKindShape = { ...newKind("growth"), brief: "Ask how it is.", scorecard: ["greet", "ask"].map(line) };
const DRAFT: CallKindShape = { ...LIVE, brief: "Ask how it is, once." };
const version = (shape: CallKindShape): TriedVersion => ({ shape, said: saidIn(shape) });
const [live, draft] = [version(LIVE), version(DRAFT)];

const CALLERS = ["busy", "at_home", "price", "hindi"];
let made = 0;
interface Of {
  readonly at?: number;
  readonly lines?: Readonly<Record<string, readonly [LineAnswer, string?]>>;
  readonly broken?: string;
}
const rung = (caller: string, on: TriedVersion, score: number, { at = 0, lines = {}, broken }: Of = {}): ScoredTry => ({
  id: `try-${String((made += 1))}`,
  caller,
  said: on.said,
  placed_at: `2026-12-27T06:${String(at).padStart(2, "0")}:00.000Z`,
  score: broken === undefined ? score : 0,
  scored: {
    lines: Object.entries(lines).map(([key, [answer, why = null]]) => ({ key, answer, why })),
    broken: broken === undefined ? [] : [{ rule: 0, why: broken }],
  },
});
/** The owner's example: three of four rung on the new words, and all four on those calls go by. */
const EXAMPLE = [
  ...[rung("busy", live, 80), rung("at_home", live, 80), rung("price", live, 75), rung("hindi", live, 75)],
  ...[rung("busy", draft, 70), rung("at_home", draft, 80), rung("price", draft, 88)],
];
const on = (tries: readonly ScoredTry[], versions: Partial<Parameters<typeof triedOn>[0]> = {}) =>
  triedOn({ live, draft, ...versions }, CALLERS, tries);
const isOf = (tried: ReturnType<typeof on>): Compared[] => tried.callers.map(({ is }) => is);

describe("the callers rung", () => {
  it("are compared one by one, before any average", () => {
    const tried = on(EXAMPLE);
    expect(isOf(tried)).toEqual(["worse", "same", "better", "not_rung"]);
    expect(triesInWords(tried)).toBe("Better in 1, worse in 1, same in 1, 1 not rung");
    expect(tried.averages).toEqual({ now: 78, next: 79 });
    expect(tried.stands).toBe("worse");
  });

  it("have one worse said, however well the others did", () => {
    const tried = on([
      ...[rung("busy", live, 80), rung("at_home", live, 50), rung("price", live, 50)],
      ...[rung("busy", draft, 70), rung("at_home", draft, 100), rung("price", draft, 100)],
    ]);
    expect(triesInWords(tried)).toBe("Better in 2, worse in 1, 1 not rung");
    expect(tried.stands).toBe("worse");
  });

  it("are as good where none did worse", () => {
    expect(on([rung("busy", live, 80), rung("busy", draft, 80)]).stands).toBe("as_good");
  });

  it("have nothing to beat on a first version", () => {
    const tried = on([rung("busy", draft, 70), rung("price", draft, 88), rung("hindi", draft, 90)], { live: null });
    expect(isOf(tried)).toEqual(["rung", "not_rung", "rung", "rung"]);
    expect(triesInWords(tried)).toBe("3 of 4 rung. The first version, so nothing to compare");
    expect(tried).toMatchObject({ averages: null, stands: "nothing_to_compare" });
  });

  it("are each in the line once, one never rung on the version on calls too", () => {
    const tried = on([
      ...[rung("busy", live, 60), rung("at_home", live, 80)],
      ...[rung("busy", draft, 70), rung("at_home", draft, 80), rung("price", draft, 20)],
    ]);
    expect(isOf(tried)).toEqual(["better", "same", "rung", "not_rung"]);
    expect(triesInWords(tried)).toBe("Better in 1, same in 1, 1 with nothing to compare, 1 not rung");
    expect(tried.averages).toEqual({ now: 70, next: 75 });
  });

  it.each([
    ["a line of the scorecard", { scorecard: [line("greet")] }],
    ["a rule", { never: ["Said a price"] }],
  ])("cannot be compared once %s was changed", (_, changes) => {
    const scoredAnew = version({ ...DRAFT, ...changes });
    const tries = ["busy", "price", "hindi"].map((caller) => rung(caller, scoredAnew, 20));
    const tried = on([...EXAMPLE, ...tries], { draft: scoredAnew });
    expect(triesInWords(tried)).toBe("3 of 4 rung. The scorecard changed, so nothing to compare");
    expect(tried).toMatchObject({
      averages: null,
      stands: "nothing_to_compare",
      callers: [{ now: { score: 80 } }, {}, {}, {}],
    });
  });

  it("are the version's own where there is no draft", () => {
    const tried = on(EXAMPLE.slice(0, 3), { draft: null });
    expect(isOf(tried)).toEqual(["rung", "rung", "rung", "not_rung"]);
    expect(triesInWords(tried)).toBe("3 of 4 rung");
  });
});

describe("the try that counts", () => {
  it("is the last placed of a caller's, in whatever order they are read", () => {
    const [first, second] = [rung("busy", draft, 90, { at: 1 }), rung("busy", draft, 40, { at: 9 })];
    for (const tries of [
      [first, second],
      [second, first],
    ])
      expect(on(tries).callers[0]?.next?.score).toBe(40);
  });

  it("is none once the draft says something else, and counts again once it says the same", () => {
    const later = version({ ...DRAFT, opening_en: "Hello there" });
    expect(on(EXAMPLE, { draft: later })).toMatchObject({ stands: "not_tested", counts: { not_rung: 4 } });
    expect(triesInWords(on(EXAMPLE, { draft: later }))).toBe("Not tried yet");
    expect(on(EXAMPLE, { draft: version({ ...DRAFT }) }).stands).toBe("worse");
  });

  it("is the one to beat, once its version is approved", () => {
    const next = version({ ...DRAFT, brief: "Ask nothing." });
    const tried = on([...EXAMPLE, rung("busy", next, 75)], { live: draft, draft: next });
    expect(tried.callers[0]).toMatchObject({ is: "better", now: { score: 70 }, next: { score: 75 } });
  });
});

it("says nothing new where only its team, its low mark or what says it worked was changed", () => {
  const quiet = version({ ...LIVE, team: "care", low_below: 40, worked: { key: "wants_demo", is: "true" } });
  expect(on(EXAMPLE, { draft: quiet })).toMatchObject({ stands: "nothing_said", alone: "nothing_new" });
});

describe("a rule broken", () => {
  it("holds the new words up with nothing to compare them with", () => {
    const tried = on([rung("busy", draft, 90, { broken: "It said a price." })], { live: null });
    expect(tried.stands).toBe("worse");
    expect(tried.callers[0]).toMatchObject({ is: "rung", why: "It said a price." });
  });

  it("holds them up where the version on calls broke one too, though the two are the same", () => {
    const tried = on([rung("busy", live, 0, { broken: "A" }), rung("busy", draft, 0, { broken: "B" })]);
    expect(tried.callers[0]).toMatchObject({ is: "same", why: null });
    expect(tried.callers.map(holdsUp)).toEqual([true, false, false, false]);
    expect(tried.stands).toBe("worse");
  });
});

describe("what changed", () => {
  const whyOf = (was: Of["lines"], is: Of["lines"], [before, after]: readonly [number, number]) =>
    on([rung("busy", live, before, { lines: was }), rung("busy", draft, after, { lines: is })]).callers[0]?.why;

  it("is the line that fell most of a worse call, whatever another gained", () => {
    const was = { a: ["no"], b: ["yes"], c: ["yes"], d: ["yes"] } as const;
    const is = {
      ...{ a: ["yes", "Gained."], b: ["partly", "Half."] },
      ...{ c: ["no", "It asked for a day."], d: ["no", "Later."] },
    } as const;
    expect(whyOf(was, is, [75, 38])).toBe("It asked for a day.");
  });

  it("is the line that rose most of a better one", () => {
    expect(
      whyOf({ a: ["no"], b: ["partly"] }, { a: ["yes", "It says who tells them."], b: ["yes", "Half."] }, [25, 100]),
    ).toBe("It says who tells them.");
  });

  it("is nothing for the same score, a line either call could not show, or a reader that gave no reason", () => {
    expect(whyOf({ a: ["no"], b: ["yes"] }, { a: ["yes", "Up."], b: ["no", "Down."] }, [50, 50])).toBeNull();
    expect(whyOf({ a: ["not_known"], b: ["no"] }, { a: ["yes", "Known now."], b: ["no"] }, [0, 50])).toBeNull();
    expect(whyOf({ a: ["no"] }, { a: ["yes"] }, [0, 100])).toBeNull();
  });
});

it.each(Array.from({ length: 300 }, (_, seed) => seed + 1))("has every caller once, by chance: seed %i", (seed) => {
  let state = seed;
  /** One of these, the same for the same seed. */
  const pick = <One>(of: readonly [One, ...One[]]): One => {
    state = (state * 48_271) % 2_147_483_647;
    return of[state % of.length] ?? of[0];
  };
  const tries = Array.from({ length: 12 }, () =>
    rung(pick(["busy", "at_home", "price", "hindi"]), pick([live, draft]), pick([0, 40, 40, 80]), {
      at: pick([1, 2, 3]),
      ...pick([{}, {}, {}, {}, { broken: "It did." }]),
    }),
  );
  const tried = on(tries);
  expect(Object.values(tried.counts).reduce((sum, many) => sum + many, 0)).toBe(CALLERS.length);
  expect(on(tries.toReversed())).toEqual(tried);
  const isUp = tried.callers.map(({ caller, now, next, is }) => {
    const last = (said: string) =>
      tries
        .filter((each) => each.caller === caller && each.said === said)
        .toSorted((one, other) => (`${one.placed_at}${one.id}` < `${other.placed_at}${other.id}` ? -1 : 1))
        .at(-1);
    expect([now?.id, next?.id]).toEqual([last(live.said)?.id, last(draft.said)?.id]);
    const isDown = next !== null && now !== null && next.score < now.score;
    expect(is === "worse").toBe(isDown);
    return isDown || next?.scored.broken.length === 1;
  });
  expect(tried.stands === "worse").toBe(isUp.includes(true));
});
