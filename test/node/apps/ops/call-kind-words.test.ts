// The kind of a flow's call in the words of publishing (apps/ops/src/flows/publish-words.ts): the checks, and the change.

import { describe, expect, it } from "vitest";
import { changeWords, checksOf, readAs } from "../../../../apps/ops/src/flows/publish-words.ts";
import { flowChanges } from "../../../../src/policy/flow-diff.ts";
import { FlowDefinition } from "../../../../src/policy/flows.ts";
import { flowRead } from "./flow-reads.ts";

const WANTS = { key: "wants", name: "Wants a demo", type: "yes_no" } as const;
const KINDS = [
  { id: "demo", name: "Demo booking", finds: [WANTS], told: [], waits: false },
  { id: "service", name: "Service due", finds: [], told: [], waits: false },
];
const calling = (call_kind?: string) =>
  FlowDefinition.parse({
    ...{ starts: [{ event: "number_left", often: "once_a_person" }], only_for: [], leaves: [], falls: [] },
    steps: [
      {
        ...{ id: "ring", kind: "call", name: "First call", call_kind, script: { en: "Hello", hi: "नमस्ते" }, asks: [] },
        ...{ tries: 1, hours_apart: 1, hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: "end", next: "end" },
      },
      { id: "end", kind: "end", outcome: "done" },
    ],
  });
const read = (kind?: string) => ({ ...readAs(flowRead("after"), calling(kind)), call_kinds: KINDS });
const MET = "Every call has a kind, and branches ask what it finds out";

describe("a call's kind, as a flow is published", () => {
  it("is asked for where there is none, and named where a branch asks what it does not find out", () => {
    const noKind = checksOf(read(), [{ check: "no_kind", step: "ring" }]);
    const gone = checksOf(read("service"), [
      { check: "answer_gone", step: "asked", call: "ring", answer: "wants", choice: null },
    ]);
    expect([noKind, gone].map(([first]) => first)).toEqual([
      { isMet: false, words: "“First call” has no kind of call. Choose one." },
      {
        isMet: false,
        words:
          "“First call” is Service due now, which doesn’t find out “Wants a demo”. Change the branch, or the kind.",
      },
    ]);
    expect([...noKind, ...gone].map(({ words }) => words)).not.toContain(MET);
  });

  it("is a check that is met, in a flow that calls and in no other", () => {
    expect(checksOf(read("demo"), [])[0]).toEqual({ isMet: true, words: MET });
    expect(checksOf(flowRead("after"), []).map(({ words }) => words)).not.toContain(MET);
  });

  it("is told as it changes, from none too", () => {
    const told = (was: string | undefined, now: string) =>
      flowChanges(calling(was), calling(now)).map((change) => changeWords(read(was), read(now), change));
    expect([told("demo", "service"), told(undefined, "demo")]).toEqual([
      [expect.stringMatching(/^Call, First call.*: kind Demo booking, now Service due$/)],
      [expect.stringMatching(/^Call, First call.*: kind not chosen, now Demo booking$/)],
    ]);
  });
});
