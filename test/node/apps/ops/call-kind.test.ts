// What a call's kind comes to on its flow's page (apps/ops/src/flows/call-kind.ts): what is said over it, over a branch
// it leaves with nothing to ask, and which of its answers are new to the flow. All made up.

import { describe, expect, it } from "vitest";
import { kindNotes, lostNote, newAnswers } from "../../../../apps/ops/src/flows/call-kind.ts";
import type { CallStanding } from "../../../../apps/ops/src/flows/call-said.ts";
import type { FlowView } from "../../../../apps/ops/src/flows/flow-view.ts";
import { CALL_KINDS } from "./flow-reads.ts";

const gone = (step: string, answer: string, choice: string | null = null) => ({
  ...{ step, call: "ring", answer, choice },
  problem: "",
});
const asksOf = (kind: string, count = 9) => CALL_KINDS.find(({ id }) => id === kind)?.finds.slice(0, count) ?? [];
/** A flow whose one call, as published, was of a kind and found these out. */
const flowOf = (lost: ReturnType<typeof gone>[] = [], live: { kind?: string; count?: number } = {}): FlowView => {
  const { kind, count } = live;
  const ring = { id: "ring", kind: "call", ...(kind && { call_kind: kind }), asks: asksOf(kind ?? "demo", count) };
  const versions = [{ version: 1, definition: { steps: [ring] } }];
  const definition = { steps: [{ ...ring, call_kind: "service" }] };
  return { call_kinds: CALL_KINDS, definition, version: 1, versions, lost } as unknown as FlowView;
};
const ring = (call_kind?: string) => ({ id: "ring", longest: { hours: 4 }, ...(call_kind && { call_kind }) });
const heardAs = (call_kind: string) => ({ going: { words: { call_kind } } }) as unknown as CallStanding;
const said = (flow: FlowView, kind: string | undefined, more: Partial<Parameters<typeof kindNotes>[2]> = {}) =>
  kindNotes(flow, ring(kind), { call: null, mayChange: true, ...more }).map(({ words }) => words);

describe("over a call's kind", () => {
  it("one is asked for where it has none, or one that is not there, of whoever may choose it", () => {
    const asked = ["Choose the kind of call. The flow can’t be published until then."];
    expect([said(flowOf(), undefined), said(flowOf(), "retired")]).toEqual([asked, asked]);
    expect(said(flowOf(), undefined, { mayChange: false })).toEqual([]);
  });

  it("nothing is said where all is well", () => {
    expect(said(flowOf(), "demo")).toEqual([]);
  });

  it("calls are said to wait while it gets ready, no longer than the call may go late", () => {
    const waits = (longest: object) =>
      kindNotes(flowOf(), { ...ring("service"), longest } as never, { call: null, mayChange: false })[0]?.words;
    expect([waits({ hours: 4 }), waits({ days: 1 }), waits({ days: { setting: "late" } })]).toEqual([
      "Service due is getting ready. Calls wait for it, up to 4 hours.",
      "Service due is getting ready. Calls wait for it, up to a day.",
      "Service due is getting ready. Calls wait for it.",
    ]);
  });

  it("what the branches ask that it does not find out is named, with the kind to go back to", () => {
    const flow = flowOf([gone("asked", "wants_demo")]);
    const first = "Service due doesn’t find out “Wants a demo”.";
    expect(said(flow, "service", { call: heardAs("demo") })[0]).toBe(
      `${first} Change the branch that asks it, or go back to Demo booking.`,
    );
    expect(said(flow, "service")[0]).toBe(`${first} Change the branch that asks it.`);
    expect(said(flow, "service", { mayChange: false })).toEqual([expect.stringContaining("getting ready")]);
  });

  it("each answer is named once, however many branches ask it", () => {
    const flow = flowOf([gone("one", "wants_demo"), gone("two", "wants_demo"), gone("two", "holds")]);
    expect(said(flow, "service", { call: heardAs("demo") })[0]).toBe(
      "Service due doesn’t find out “Wants a demo” or “What holds them back”. Change the branches that ask them, or go back to Demo booking.",
    );
  });
});

describe("a choice the kind no longer offers", () => {
  const flow = flowOf([gone("asked", "holds", "Price"), gone("asked", "holds", "Family")]);

  it("is named as the choice it is, and with the answers it does not find out", () => {
    expect(said(flow, "demo")[0]).toBe(
      "Demo booking has no choice “Price” or “Family” in “What holds them back”. Change the branch that asks them.",
    );
    const both = flowOf([gone("asked", "wants_demo"), gone("asked", "holds", "Price")]);
    expect(lostNote(both, "asked")).toBe(
      "Service due doesn’t find out “Wants a demo”, and has no choice “Price” in “What holds them back”. Change this branch, or the call’s kind.",
    );
  });

  it("has the kind before to go back to only where that offers it", () => {
    const back = (choice: string) =>
      said(flowOf([gone("asked", "holds", choice)]), "service", { call: heardAs("demo") })[0];
    expect(back("Family")).toContain("or go back to Demo booking.");
    expect(back("Price")).not.toContain("go back");
  });
});

describe("over a branch", () => {
  it("has an answer no kind has any more by the name it had in the flow", () => {
    const asks = [{ key: "old", name: "What they wear now", type: "words" }];
    const versions = [{ version: 1, definition: { steps: [{ id: "ring", kind: "call", asks }] } }];
    const flow = { ...flowOf([gone("asked", "old")]), versions } as unknown as FlowView;
    expect(lostNote(flow, "asked")).toContain("“What they wear now”");
  });

  it("is what it asks and its call no longer finds out, and nothing of another branch's", () => {
    const flow = flowOf([gone("asked", "wants_demo")]);
    expect(lostNote(flow, "asked")).toBe(
      "Service due doesn’t find out “Wants a demo”. Change this branch, or the call’s kind.",
    );
    expect(lostNote(flow, "other")).toBeNull();
  });

  it("a kind is asked for once, however many of its calls have none", () => {
    const steps = ["ring", "again"].map((id) => ({ ...ring(), id, kind: "call", asks: [] }));
    const lost = steps.map(({ id }) => ({ ...gone("asked", "wants_demo"), call: id }));
    const flow = { ...flowOf(lost), definition: { steps } } as unknown as FlowView;
    expect(lostNote(flow, "asked")).toBe("Choose the kind of call. The flow can’t be published until then.");
  });
});

describe("an answer", () => {
  it("is new where the flow was published with the same kind and without it", () => {
    expect([...newAnswers(flowOf([], { kind: "demo", count: 1 }), "ring", "demo")]).toEqual(["day", "holds"]);
    expect([...newAnswers(flowOf([], { kind: "demo" }), "ring", "demo")]).toEqual([]);
  });

  it("is not new for a kind the flow was not published with, nor in one never published", () => {
    expect([...newAnswers(flowOf([], { kind: "demo" }), "ring", "service")]).toEqual([]);
    expect([...newAnswers(flowOf(), "ring", "demo")]).toEqual([]);
    expect([...newAnswers({ ...flowOf([], { kind: "demo", count: 1 }), version: null }, "ring", "demo")]).toEqual([]);
  });
});
