// The kind a flow's call is of (src/policy/flows.ts): kept on its step, and part of what is approved, so that words read
// for one kind are approved again for another.

import { describe, expect, it } from "vitest";
import { FIND_TYPES } from "../../../src/policy/call-kinds.ts";
import { Ask } from "../../../src/policy/flow-asks.ts";
import { editProblems } from "../../../src/policy/flow-edits.ts";
import { callWordsOf, sameCallWords, wordProblems } from "../../../src/policy/flow-words.ts";
import { FlowDefinition, problemsOf, type CallWords } from "../../../src/policy/flows.ts";

const WORDS: CallWords = {
  ...{ script: { en: "About your visit", hi: "आपकी विज़िट के बारे में" }, asks: [] },
  ...{ tries: 2, hours_apart: 3, longest: { hours: 24 } },
};
const flowWith = (more: object) =>
  FlowDefinition.parse({
    ...{ starts: [{ event: "number_left", often: "once_a_person" }], only_for: [], leaves: [], falls: [] },
    steps: [
      { id: "ring", kind: "call", ...WORDS, hours: { from: 9, to: 21 }, if_none: "end", next: "end", ...more },
      { id: "end", kind: "end", outcome: "done" },
    ],
  });
const approved = (words: CallWords) => ({ messages: new Map(), calls: new Map([["ring", [words]]]) });

describe("the kind of a flow's call", () => {
  it("is kept on its step, and a call from before there were kinds reads as it did", () => {
    expect(flowWith({ call_kind: "demo_booking" }).steps[0]).toMatchObject({ call_kind: "demo_booking" });
    expect(problemsOf(flowWith({}))).toEqual([]);
    expect(callWordsOf(WORDS)).toEqual(WORDS);
  });

  it("is no kind where it is no key", () => {
    expect(() => flowWith({ call_kind: "Demo booking" })).toThrow();
  });

  it("approves its own answers: words read for it stay approved as it gains one, and a call of no kind is asked anew", () => {
    const asks = [{ key: "wants_demo", name: "Wants a demo", type: "yes_no" as const }];
    const demo = { ...WORDS, call_kind: "demo_booking" };
    expect(sameCallWords(demo, { ...demo, asks })).toBe(true);
    expect(sameCallWords(WORDS, { ...WORDS, asks })).toBe(false);
    expect(wordProblems(flowWith({ call_kind: "demo_booking", asks }), approved(demo))).toEqual([]);
  });

  it("changes no locked call as it gains an answer, where one of the call's own does", () => {
    const asks = [{ key: "wants_demo", name: "Wants a demo", type: "yes_no" as const }];
    const problems = (more: object) =>
      editProblems(
        flowWith(more),
        flowWith({ ...more, asks }),
        { ring: "all" },
        new Map([["ring", [{ ...WORDS, asks }]]]),
      );
    expect(problems({ call_kind: "demo_booking" })).toEqual([]);
    expect(problems({})).toEqual(["ring is locked and changed"]);
  });

  it("has its words approved again once it changes", () => {
    const demo = { ...WORDS, call_kind: "demo_booking" };
    expect(sameCallWords(demo, { ...WORDS, call_kind: "service_due" })).toBe(false);
    expect(sameCallWords(demo, WORDS)).toBe(false);
    expect(wordProblems(flowWith({ call_kind: "demo_booking" }), approved(demo))).toEqual([]);
    expect(wordProblems(flowWith({ call_kind: "service_due" }), approved(demo))).toEqual([
      { step: "ring", problem: "ring has words no one has approved" },
    ]);
  });
});

it("a step's copy of its kind's answers may hold any type a kind's own may", () => {
  for (const type of FIND_TYPES) {
    const ask = {
      key: "an_answer",
      name: "An answer",
      type,
      ...(type === "one_of" ? { options: ["One", "Two"] } : {}),
    };
    expect(Ask.safeParse(ask).success, type).toBe(true);
  }
});
