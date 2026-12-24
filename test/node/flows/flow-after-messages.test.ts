// What may follow a message that goes at once (src/policy/flow-after-messages.ts).

import { expect, it } from "vitest";
import { stepAfterMessage } from "../../../src/policy/flow-after-messages.ts";
import { editProblems } from "../../../src/policy/flow-edits.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";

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

it("refuses one after a wait for what only the code is told of: nobody would come to it", () => {
  expect(editProblems(proposed(), proposed("answer"), {})).toContain(BEYOND);
  expect(stepAfterMessage(proposed("answer"), "proposed")).toBeNull();
});
