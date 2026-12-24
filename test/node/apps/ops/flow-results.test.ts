// How the messages and calls before a branch went, as its paths (apps/ops/src/flows/conditions.ts, branch-reads.ts), and
// the time of day a wait in days ends.

import { describe, expect, it } from "vitest";

import { askChoices, asksFor, keyOf } from "../../../../apps/ops/src/flows/conditions.ts";
import { asksOf } from "../../../../apps/ops/src/flows/adding.ts";
import { betweenWords, goalWords } from "../../../../apps/ops/src/flows/drawer-words.ts";
import { editingOf } from "../../../../apps/ops/src/flows/editing.ts";
import { countedAt, moved, removed, waitEndsAt, waitFrom, waitOf } from "../../../../apps/ops/src/flows/flow-edit.ts";
import { pathsOfStep, treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import {
  askWords,
  countedWords,
  waitLength,
  waitWords,
  type FlowRead,
} from "../../../../apps/ops/src/flows/step-words.ts";
import { CALL_RESULTS, CALL_TIMES } from "../../../../src/policy/calls.ts";
import { editProblems } from "../../../../src/policy/flow-edits.ts";
import { FlowDefinition, type FlowStep } from "../../../../src/policy/flows.ts";

type When = Extract<FlowStep, { kind: "branch" }>["paths"][number]["when"];

const call = (id: string, name: string, next: string) => ({
  ...{ id, kind: "call", name, script: { en: "Hello", hi: "नमस्ते" }, tries: 3, hours_apart: 2, next, if_none: next },
  ...{ hours: { from: 9, to: 21 }, longest: { days: 2 } },
  asks: [
    { key: "demo", name: "Wants a demo", type: "yes_no" },
    { key: "about", name: "Asked about", type: "one_of", options: ["price", "sport"] },
    { key: "day", name: "Best day", type: "day" },
  ],
});

/** A message, a call, a day's wait and a second call, each followed by a branch of what is given. */
function flowOf(whens: { message?: When[]; first?: When[]; second?: When[] }, falls: unknown[] = []): FlowRead {
  const branch = (id: string, all: When[] | undefined, next: string) => ({
    ...{ id, kind: "branch", otherwise: next },
    paths: (all ?? [[{ fact: "own_patch" }]]).map((when) => ({ when, next: "end" })),
  });
  const definition = FlowDefinition.parse({
    starts: [{ event: "demo_done", often: "once_a_subject" }],
    ...{ only_for: [], leaves: [], falls },
    steps: [
      { id: "hello", kind: "message", template: "own_hello", goes: "any_time", late: "any", next: "went" },
      branch("went", whens.message, "first"),
      call("first", "First call", "ended"),
      branch("ended", whens.first, "wait"),
      { id: "wait", kind: "wait", until: { after: { step: "first" }, by: { days: 1 }, at: "10:00" }, next: "second" },
      call("second", "Second call", "again"),
      branch("again", whens.second, "end"),
      { id: "end", kind: "end", outcome: "done" },
    ],
  });
  return { id: "added", definition, links: [], reminder_hour: 18, call_hours: CALL_TIMES };
}

const branchIn = (flow: FlowRead, id: string) => {
  const step = flow.definition.steps.find((each) => each.id === id);
  if (step?.kind !== "branch") throw new Error(`no branch ${id}`);
  return step;
};
const waitIn = (flow: FlowRead) => {
  const step = flow.definition.steps.find(({ id }) => id === "wait");
  if (step?.kind !== "wait") throw new Error("no wait");
  return step;
};
const said = (flow: FlowRead, id: string) => [
  askWords(flow, id),
  ...pathsOfStep(treeOf(flow), id).map(({ label }) => label),
];
const offered = (flow: FlowRead, id: string) =>
  new Map(askChoices(flow, asksFor(flow, branchIn(flow, id), -1)).map(([key, words]) => [words, key]));

describe("what a branch may read of the steps before it", () => {
  it("offers how the message went and nothing of a call still to come", () => {
    expect([...offered(flowOf({}), "went").keys()]).toEqual(["It didn’t go", "It went", "They replied"]);
  });

  it("offers every result the engine writes and every answer the call is to find out", () => {
    const words = [...offered(flowOf({}), "ended").keys()];
    const went = CALL_RESULTS.length + 1;
    expect(words.slice(0, went)).toEqual([
      ...["Spoke to them", "Asked for a person", "Asked not to be called", "Asked to be called later"],
      ...["Wrong number", "No answer", "Busy", "Went to voicemail", "Couldn’t connect"],
      "Not called",
    ]);
    const answers = ["Wants a demo", "Wants a demo: no", "Asked about: price", "Asked about: sport", "Best day: known"];
    expect(words.slice(went)).toEqual([...answers, "It didn’t go", "It went", "They replied"]);
  });

  it("names the call where two say the same, the nearest first", () => {
    const words = [...offered(flowOf({}), "again").keys()];
    expect(words[0]).toBe("Second call: Spoke to them");
    expect(words).toContain("First call: Spoke to them");
    expect(words).toContain("They replied");
  });

  it("offers a new branch what is before its place, and only what the server takes", () => {
    const flow = flowOf({});
    const asks = asksOf(flow, "first");
    expect(asks.length).toBeGreaterThan(CALL_RESULTS.length);
    for (const asked of asks) {
      const steps = flow.definition.steps.map((step) =>
        step.id === "ended" && step.kind === "branch" ? { ...step, paths: [{ when: [asked], next: "end" }] } : step,
      );
      expect(editProblems(flow.definition, { ...flow.definition, steps }, {}), keyOf(asked)).toEqual([]);
    }
    expect(asksOf(flow, "hello").map(keyOf)).not.toContain(keyOf({ step: "first", result: "done" }));
  });
});

describe("the names a branch and its paths take from what they read", () => {
  const first = (result: string) => ({ step: "first", result });
  it.each([
    [["Did it go?", "It didn’t go", "It went"], "went", { message: [[{ step: "hello", result: "not_sent" }]] }],
    [["Did they reply?", "Yes", "No"], "went", { message: [[{ step: "hello", result: "replied" }]] }],
    [
      ["How did the call end?", "Spoke to them", "Asked not to be called or wrong number", "Everyone else"],
      "ended",
      { first: [[first("done")], [first("asked_not_to_be_called"), first("wrong_number")]] },
    ],
    [
      ["Wants a demo?", "No", "Yes, or not known"],
      "again",
      { second: [["first", "second"].map((step) => ({ step, answer: "demo", is: false }))] },
    ],
    [
      ["What did they say?", "They replied or asked for a person", "Wants a demo", "Everyone else"],
      "ended",
      {
        first: [
          [{ step: "hello", result: "replied" }, first("asked_for_person")],
          [{ step: "first", answer: "demo", is: true }],
        ],
      },
    ],
  ] as [string[], string, Parameters<typeof flowOf>[0]][])("says %j", (words, id, whens) => {
    expect(said(flowOf(whens), id)).toEqual(words);
  });
});

describe("the line between a message and a call right after it", () => {
  const between = (falls: unknown[]) => {
    const flow = flowOf({}, falls);
    const steps = flow.definition.steps
      .filter(({ id }) => id !== "went")
      .map((step) => (step.id === "hello" && "next" in step ? { ...step, next: "first" } : step));
    const tree = treeOf({ ...flow, definition: { ...flow.definition, steps } });
    const [message, next] = tree.steps;
    return next === undefined ? null : betweenWords(tree, message, next);
  };
  it("says whether a reply stops the call", () => {
    expect(between([{ id: "reply", happens: "replied", next: "end" }])).toBe("Right after, unless they reply");
    expect(between([])).toBe("Right after, even if they reply");
  });
});

describe("the time of day a wait in days ends", () => {
  const flow = flowOf({});
  const wait = waitIn(flow);
  const until = (definition: FlowDefinition) => waitIn({ ...flow, definition }).until;

  it("is said with its length, and the length alone in its own row", () => {
    expect(waitWords(flow, wait)).toBe("The next day, from 10 am");
    expect(waitLength(flow, wait)).toBe("1 day after the call");
    const longer = waitIn({ ...flow, definition: waitOf(flow, flow.definition, "wait", { unit: "days", many: 2 }) });
    expect(waitWords(flow, longer)).toBe("2 days after the call, from 10 am");
  });

  it("is set and taken off, and stays while the wait counts from something else", () => {
    expect(until(waitEndsAt(flow.definition, "wait", "09:30"))).toHaveProperty("at", "09:30");
    expect(until(waitEndsAt(flow.definition, "wait", null))).not.toHaveProperty("at");
    expect(until(waitFrom(flow.definition, "wait", { side: "after", moment: "trigger" }))).toHaveProperty(
      "at",
      "10:00",
    );
  });

  it("goes once the wait is in hours, which no version may hold with a time", () => {
    const now = waitOf(flow, flow.definition, "wait", { unit: "hours", many: 3 });
    expect(until(now)).toEqual({ after: { step: "first" }, by: { hours: 3 } });
  });

  it("lets a message after the wait go at once, as it is no longer midnight", () => {
    const steps = flow.definition.steps.map((step) =>
      step.id === "second" ? { ...step, kind: "message", template: "own_hello", goes: "any_time", late: "any" } : step,
    ) as FlowStep[];
    const now = { ...flow.definition, steps };
    const atOnce = (definition: FlowDefinition) =>
      editProblems(flow.definition, definition, {}).filter((said_) => said_.includes("at once"));
    expect(atOnce(now)).toEqual([]);
    expect(atOnce(waitEndsAt(now, "wait", null))).toEqual(["second goes at once after a wait in days"]);
  });

  it("counts a new wait from the nearest step before it, wherever the flow's list has it", () => {
    const { steps } = flow.definition;
    const moved = { ...flow.definition, steps: [...steps.filter(({ id }) => id !== "hello"), ...steps.slice(0, 1)] };
    const [last] = countedAt({ definition: moved, made: false }, "ended");
    if (last === undefined) throw new Error("nothing to count from");
    expect(countedWords(flow, "", last)).toMatch(/after the call/i);
  });
});

describe("a step a branch reads", () => {
  const spoke: When = [{ step: "first", result: "spoke" }];
  const allowed = (flow: FlowRead, now: FlowDefinition | null) => {
    const { definition } = flow;
    const version = { version: 1, definition, published_at: "2026-12-01T00:00:00Z", published_by: null };
    const versions = [{ ...version, problems: [], swapped: [] }];
    const standing = { made: false, mark: "m", locked: false, step_locks: {}, version: 1, versions };
    return editingOf(standing, definition, () => Promise.resolve({ ok: true, body: null }))?.allows(now);
  };

  it("is not taken out, and one no branch reads is", () => {
    const flow = flowOf({ first: [spoke] });
    expect(allowed(flow, removed(flow.definition, "first"))).toBe(false);
    expect(allowed(flow, removed(flow.definition, "second"))).toBe(true);
  });

  it("is not put after that branch, nor the branch before it", () => {
    const flow = flowOf({ first: [spoke] });
    expect(moved(flow, "first", "wait")).not.toBeNull();
    expect(allowed(flow, moved(flow, "first", "wait"))).toBe(false);
    expect(moved(flow, "second", "hello")).not.toBeNull();
    expect(allowed(flow, moved(flow, "second", "hello"))).toBe(true);
  });

  it("is still taken out by an edit of a flow that read amiss before", () => {
    const flow = flowOf({ first: [[{ step: "gone", result: "spoke" }]] });
    expect(allowed(flow, removed(flow.definition, "second"))).toBe(true);
  });
});

it("tells two branches of one name apart, with no comma after a question", () => {
  const ended = (step: string): When => [{ step, result: "spoke" }];
  const flow = flowOf({ first: [ended("first")], second: [ended("second")] });
  expect(goalWords(flow, "ended")).toBe("How did the call end? · after First call");
});
