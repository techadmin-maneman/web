// What may follow a message that goes at once (src/policy/flow-after-messages.ts).

import { expect, it } from "vitest";
import { waitAdded } from "../../../apps/ops/src/flows/flow-edit.ts";
import { stepAfterMessage } from "../../../src/policy/flow-after-messages.ts";
import { editProblems } from "../../../src/policy/flow-edits.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { flowRead } from "../apps/ops/flow-reads.ts";

/** A new time asked for, then its answer, which the code alone is told of; with a wait of a day put after one of them. */
function proposed(after?: "proposed" | "answer"): FlowDefinition {
  const next = (id: string, was: string) => (after === id ? "a_day" : was);
  return FlowDefinition.parse({
    starts: [{ event: "move_proposed", often: "every_time" }],
    only_for: [],
    leaves: [],
    steps: [
      {
        ...{ id: "proposed", kind: "message", template: "move_proposed_v1", goes: "any_time", late: "any" },
        next: next("proposed", "answer"),
      },
      {
        ...{ id: "answer", kind: "wait", next: next("answer", "end") },
        until: { events: ["visit_moved"], longest: { hours: 4 }, if_none: "end" },
      },
      ...(after === undefined
        ? []
        : [
            {
              ...{ id: "a_day", kind: "wait", until: { after: "trigger", by: { days: 1 } } },
              next: after === "proposed" ? "answer" : "end",
            },
          ]),
      { id: "end", kind: "end", outcome: "done" },
    ],
  });
}
const BEYOND = "a_day comes after what only the code goes past";

it("takes a step after the message, where whoever got it goes on", () => {
  expect(editProblems(proposed(), proposed("proposed"), {})).not.toContain(BEYOND);
  expect(stepAfterMessage(proposed("proposed"), "proposed")).toBe("a_day");
});

it("takes one after a message the code sends past such a wait, as whoever got that goes on too", () => {
  const { definition } = flowRead("referrals");
  const added = waitAdded(flowRead("referrals"), "referrer_thanks", {
    ...{ id: "a_day", counted: { side: "after", moment: { step: "referrer_thanks" } } },
    ...{ past: "on", unit: "days", many: 1 },
  });
  if (added === null) throw new Error("not added");
  expect(editProblems(definition, added, {})).toEqual([]);
  expect(stepAfterMessage(added, "referrer_thanks")).toBe("a_day");
});

it("keeps every wait that only the code goes past, as the code goes past it still", () => {
  const { steps, ...rest } = proposed();
  const without = {
    ...rest,
    steps: steps
      .filter(({ id }) => id !== "answer")
      .map((step) => (step.id === "proposed" && step.kind === "message" ? { ...step, next: "end" } : step)),
  };
  expect(editProblems(proposed(), without, {})).toContain("answer is what the code waits for, and missing");
});

it("refuses one after a wait for what only the code is told of: nobody would come to it", () => {
  expect(editProblems(proposed(), proposed("answer"), {})).toContain(BEYOND);
  expect(stepAfterMessage(proposed("answer"), "proposed")).toBeNull();
});
