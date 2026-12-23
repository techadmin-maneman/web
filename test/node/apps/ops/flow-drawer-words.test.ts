// What the drawers of the Flows page say of the flows in force (apps/ops/src/flows/drawer-words.ts).

import { describe, expect, it } from "vitest";
import {
  afterWhat,
  comingTo,
  endsIf,
  fallLine,
  fallTo,
  howLate,
  ifPast,
  lockNote,
  pathLine,
  thenWords,
  watchedWords,
} from "../../../../apps/ops/src/flows/drawer-words.ts";
import { allPaths, dropOf, pathOf, pathsOfStep, treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import type { FlowView } from "../../../../apps/ops/src/flows/flow-view.ts";
import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import type { FlowStep } from "../../../../src/policy/flows.ts";
import { FLOW_READS, flowRead } from "./flow-reads.ts";

function stepOf<Kind extends FlowStep["kind"]>(flow: FlowRead, id: string, kind: Kind) {
  const step = flow.definition.steps.find((each) => each.id === id);
  if (step?.kind !== kind) throw new Error(`no ${kind} ${id}`);
  return step as Extract<FlowStep, { kind: Kind }>;
}
const after = flowRead("after");
const tree = treeOf(after);
const path = (id: string) => {
  const found = pathOf(tree, id);
  if (found === undefined) throw new Error(`no path ${id}`);
  return found;
};
const drop = (id: string) => {
  const found = dropOf(tree, id);
  if (found === null) throw new Error(`no fall-off ${id}`);
  return found;
};

describe("the drawers of a flow", () => {
  it("name what every step comes after", () => {
    for (const flow of FLOW_READS) {
      for (const { id, kind } of flow.definition.steps) {
        if (kind !== "end") expect(afterWhat(flow, id), `${flow.id}.${id}`).not.toBe("Nothing");
      }
    }
    expect(afterWhat(after, after.definition.steps[0]?.id ?? "")).toBe("The start");
    expect(afterWhat(after, "nudge")).toBe("Nudge them?");
    // Only a path aside leads there.
    expect(afterWhat(after, "lost_wait")).toBe("Lost");
  });

  it("say where each path of a branch leads", () => {
    const lines = pathsOfStep(tree, "going_ahead").map((each) => pathLine(after, each));
    expect(lines).toEqual([
      "1 step · 1 fall-off · goes on",
      "1 step · 1 fall-off · goes on",
      "1 step · 1 fall-off · goes on",
      "2 steps · 2 fall-offs · goes on",
    ]);
    expect(thenWords(after, path("going_ahead:0"))).toBe("Goes on");
    expect(thenWords(after, path("aside:lost_path"))).toBe("End");
    for (const flow of FLOW_READS) {
      for (const each of allPaths(treeOf(flow))) expect(pathLine(flow, each), each.id).toMatch(/^[A-Z0-9]/);
    }
  });

  it("say what a fall-off watches and where it leads", () => {
    const booked = drop("may_follow.booked");
    expect(watchedWords(after, booked.path)).toMatch(/\? /);
    const lost = drop("lost");
    expect([watchedWords(after, lost.path), fallTo(after, lost.drop), fallLine(after, lost.drop)]).toEqual([
      "The whole flow",
      "Lost",
      "Goes to: Lost",
    ]);
    const right = drop("lost_path.right");
    expect([watchedWords(after, right.path), fallTo(after, right.drop), fallLine(after, right.drop)]).toEqual([
      "Lost",
      "Where they were",
      "Goes back where they were",
    ]);
    expect(comingTo(tree, path("aside:lost_path")).map(({ fall }) => fall.id)).toEqual(["lost"]);
  });

  it("name only what ends the flow at any step", () => {
    expect(endsIf(flowRead("day"))).toBe("The visit is cancelled");
    expect(endsIf(after)).toBe("Nothing");
  });

  it("say how late a message may go, and what becomes of a time already past", () => {
    expect(howLate(after, stepOf(after, "follow_up", "message"))).toBe("Until 2 days after the demo");
    expect(howLate(flowRead("payments"), stepOf(flowRead("payments"), "link", "message"))).toBe("Whenever it can go");
    const pasts = FLOW_READS.flatMap((flow) =>
      flow.definition.steps.flatMap((step) => (step.kind === "wait" ? (ifPast(flow, step) ?? []) : [])),
    );
    expect(new Set(pasts)).toEqual(new Set(["Goes straight on", "Leaves the flow", "Skips to the next wait"]));
  });

  it("say why a step is locked", () => {
    const day = flowRead("day");
    const note = (id: string, locks: FlowView["step_locks"], locked = false) => {
      const step = day.definition.steps.find((each) => each.id === id);
      if (step === undefined) throw new Error(`no step ${id}`);
      return lockNote({ id: "day", name: "Visit day", locked, step_locks: locks } as FlowView, step);
    };
    expect(note("arrived", { arrived: "all" })).toBe("Locked: a no-show ruling relies on this message.");
    expect(note("in_time", { in_time: "all" })).toBe("Locked: a message that goes at once depends on it.");
    expect(note("at_gate", { at_gate: "place" })).toBe("Goes the moment it happens, so its time and place are locked.");
    expect(note("soon", {})).toBeNull();
    expect(note("soon", {}, true)).toBe("Everything in Visit day is locked.");
    expect(note("soon", null)).toBe("Everything in Visit day is locked.");
  });
});
