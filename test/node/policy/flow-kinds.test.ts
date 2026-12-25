// A flow's calls held against the kinds as they are now (src/policy/flow-kinds.ts). All of it is made up.

import { describe, expect, it } from "vitest";
import type { Ask } from "../../../src/policy/flow-asks.ts";
import { flowChanges } from "../../../src/policy/flow-diff.ts";
import { kindlessIn, lostAnswersIn, withKindsAnswers } from "../../../src/policy/flow-kinds.ts";
import { FlowDefinition, misreadIn } from "../../../src/policy/flows.ts";

const HOLDS: Ask = { key: "holds", name: "What holds them back", type: "one_of", options: ["Time", "Family"] };
const DAY: Ask = { key: "day", name: "Day that suits", type: "day" };
const calling = (kind: string | undefined, asks: Ask[]) =>
  FlowDefinition.parse({
    ...{ starts: [{ event: "number_left", often: "once_a_person" }], only_for: [], leaves: [], falls: [] },
    steps: [
      {
        ...{ id: "ring", kind: "call", call_kind: kind, script: { en: "Hello", hi: "नमस्ते" }, asks, tries: 1 },
        ...{ hours_apart: 1, hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: "end", next: "asked" },
      },
      {
        ...{ id: "asked", kind: "branch", otherwise: "end" },
        paths: [{ when: [{ step: "ring", answer: "holds", is: "Family" }], next: "end" }],
      },
      { id: "end", kind: "end", outcome: "done" },
    ],
  });
const DEMO = calling("demo", [HOLDS]);
const lost = (finds: Ask[]) => lostAnswersIn(withKindsAnswers(DEMO, new Map([["demo", finds]])));

describe("a flow's call and its kind", () => {
  it.each<[string, Ask[], boolean]>([
    ["as it was", [HOLDS], false],
    ["with another answer", [HOLDS, DAY], false],
    ["without the answer a branch asks", [DAY], true],
    ["without the choice it asks", [{ ...HOLDS, options: ["Time", "Money"] }], true],
    ["with the answer of another type", [{ key: "holds", name: "What holds them back", type: "yes_no" }], true],
  ])("tells of an answer that is gone, its kind %s", (_, finds, isGone) => {
    expect(lost(finds)).toMatchObject(isGone ? [{ step: "asked", call: "ring", answer: "holds" }] : []);
    const flow = withKindsAnswers(DEMO, new Map([["demo", finds]]));
    expect(lost(finds).map(({ problem }) => problem)).toEqual(misreadIn(flow));
  });

  it("tells a choice that is gone from an answer that is, each once", () => {
    expect(lost([{ ...HOLDS, options: ["Time"] }]).map(({ choice }) => choice)).toEqual(["Family"]);
    expect(lost([DAY]).map(({ choice }) => choice)).toEqual([null]);
  });

  it("keeps its own answers where its kind is not there, and has no kind to go by", () => {
    expect(withKindsAnswers(DEMO, new Map())).toEqual(DEMO);
    expect([kindlessIn(DEMO, new Map()), kindlessIn(DEMO, new Map([["demo", []]]))]).toEqual([["ring"], []]);
    expect(kindlessIn(calling(undefined, [HOLDS]), new Map([["demo", []]]))).toEqual(["ring"]);
  });

  it("changes as its kind does, and not as that kind finds out more", () => {
    expect(flowChanges(DEMO, calling("demo", [HOLDS, DAY]))).toEqual([]);
    expect(flowChanges(DEMO, calling("service", [HOLDS]))).toEqual([{ change: "call_kind", step: "ring" }]);
    expect(flowChanges(calling(undefined, [HOLDS]), DEMO)).toEqual([{ change: "call_kind", step: "ring" }]);
  });
});
