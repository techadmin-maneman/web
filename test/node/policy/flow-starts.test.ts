import { describe, expect, it } from "vitest";
import { mayBothTake, sharedStarts, START_EVENTS } from "../../../src/policy/flow-starts.ts";
import { FLOW_EVENTS, type FlowDefinition } from "../../../src/policy/flows.ts";

const starting = (
  events: readonly FlowDefinition["starts"][number]["event"][],
  only_for: FlowDefinition["only_for"] = [],
): Pick<FlowDefinition, "starts" | "only_for"> => ({
  starts: events.map((event) => ({ event, often: "every_time" })),
  only_for,
});

describe("what may start a flow", () => {
  it("is every event but a sign-in code and a request about someone's data", () => {
    const left = FLOW_EVENTS.filter((event) => !START_EVENTS.some((start) => start === event));
    expect(left).toEqual(["code_asked", "concern_raised", "concern_answered", "deletion_asked", "deletion_ruled"]);
    expect(START_EVENTS).toHaveLength(32);
  });
});

describe("two flows with one start", () => {
  it("share each event both start from", () => {
    const one = starting(["visit_booked", "visit_cancelled"]);
    expect(sharedStarts(one, starting(["visit_cancelled", "demo_done"]))).toEqual(["visit_cancelled"]);
    expect(sharedStarts(one, starting(["demo_done"]))).toEqual([]);
  });

  it("share none where nobody can be both they are for", () => {
    const leads = starting(["visit_cancelled"], ["lead"]);
    expect(sharedStarts(leads, starting(["visit_cancelled"], ["active"]))).toEqual([]);
    expect(sharedStarts(leads, starting(["visit_cancelled"], ["lead", "agreed_to_visits"]))).toEqual([
      "visit_cancelled",
    ]);
    expect(sharedStarts(leads, starting(["visit_cancelled"]))).toEqual(["visit_cancelled"]);
  });

  it("take nobody in common by two stages, or a fit and a service, but may by a stage and a visit", () => {
    expect(mayBothTake(["fitted"], ["active"])).toBe(false);
    expect(mayBothTake(["a_fit"], ["a_service"])).toBe(false);
    expect(mayBothTake(["a_fit"], ["lead"])).toBe(true);
  });

  it("take nobody in common by two campaign links, as a person counts on one", () => {
    expect(mayBothTake([{ came_by: "link-one" }], [{ came_by: "link-two" }])).toBe(false);
    expect(mayBothTake([{ came_by: "link-one" }], [{ came_by: "link-one" }, "lead"])).toBe(true);
  });
});
