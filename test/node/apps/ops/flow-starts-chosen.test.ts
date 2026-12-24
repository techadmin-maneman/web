// What ops choose from as they start a flow of their own (apps/ops/src/flows/starts.ts).

import { describe, expect, it } from "vitest";
import {
  oftenOf,
  onlyChoices,
  START_GROUPS,
  startedBy,
  startName,
  tooWords,
} from "../../../../apps/ops/src/flows/starts.ts";
import { START_EVENTS } from "../../../../src/policy/flow-starts.ts";
import type { OnlyFor } from "../../../../src/policy/flows.ts";

const flow = (name: string, more: { on?: boolean; only_for?: OnlyFor[] } = {}) => ({
  id: name,
  name,
  on: true,
  starts: ["visit_booked" as const],
  only_for: [] as OnlyFor[],
  ...more,
});

describe("the starts offered", () => {
  it("are every one a flow may have, once, each by a name of its own", () => {
    const offered = Object.values(START_GROUPS).flat();
    expect(offered.toSorted()).toEqual([...START_EVENTS].toSorted());
    expect(new Set(offered.map(startName)).size).toBe(START_EVENTS.length);
  });

  it("take a visit's moves anew, a visit once, and one about no visit once a person, to begin with", () => {
    expect(oftenOf("visit_moved")[0]).toBe("anew");
    expect(oftenOf("visit_booked")[0]).toBe("once_a_subject");
    expect(oftenOf("number_left")[0]).toBe("once_a_person");
    expect(oftenOf("number_left")).not.toContain("once_a_subject");
  });
});

describe("the flows that have a start already", () => {
  it("are those on now", () => {
    const flows = [flow("Booked"), flow("Old", { on: false })];
    expect(startedBy(flows, "visit_booked").map(({ name }) => name)).toEqual(["Booked"]);
    expect(startedBy(flows, "visit_moved")).toEqual([]);
  });

  it("are named only where both may take the same person", () => {
    const flows = [flow("Demos", { only_for: ["demo"] }), flow("Fits", { only_for: ["a_fit"] })];
    expect(tooWords(flows, "visit_booked", [])).toBe("“Demos” and “Fits” start then too.");
    expect(tooWords(flows, "visit_booked", ["demo"])).toBe("“Demos” starts then too.");
    expect(tooWords([], "visit_booked", [])).toBeUndefined();
  });
});

describe("whom a flow may be for", () => {
  it("asks what a visit is for only where every start is about one", () => {
    expect(onlyChoices(["visit_booked"], [])).toContain("demo");
    expect(onlyChoices(["visit_booked", "number_left"], [])).not.toContain("demo");
    expect(onlyChoices([], [])).not.toContain("demo");
  });

  it("offers the campaign links there are", () => {
    expect(onlyChoices([], [{ id: "link-1", name: "Autumn cards" }])).toContainEqual({ came_by: "link-1" });
  });
});
