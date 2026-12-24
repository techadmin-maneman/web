// What ops choose from as they start a flow of their own (apps/ops/src/flows/starts.ts).

import { describe, expect, it } from "vitest";
import {
  asksOfNoVisit,
  NEW_OFTEN,
  oftenAfter,
  oftenOf,
  onlyBeside,
  onlyChoices,
  onlyKey,
  onlyOf,
  sharedWith,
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

describe("the flows that come to share a start as one is published", () => {
  const beside = (
    name: string,
    more: { on?: boolean; locked?: boolean; made?: boolean; only_for?: OnlyFor[] } = {},
  ) => ({
    ...flow(name),
    ...{ locked: false, made: false },
    ...more,
  });
  const taking = (...events: ("visit_booked" | "demo_done")[]) => ({
    starts: events.map((event) => ({ event, often: "once_a_subject" as const })),
    only_for: ["lead" as const],
  });
  const names = (shared: ReturnType<typeof sharedWith>) => shared.map(({ flow: { name }, isAsked }) => [name, isAsked]);
  const one = { id: "one", made: true };
  const now = taking("visit_booked");

  it("are those on for the same people, each asked of but a locked one", () => {
    const flows = [
      beside("Recall"),
      beside("Visit day", { locked: true }),
      beside("Off", { on: false }),
      beside("Fitted", { only_for: ["fitted"] }),
      { ...beside("Itself"), id: "one" },
    ];
    expect(names(sharedWith(flows, one, { was: null, now }))).toEqual([
      ["Recall", true],
      ["Visit day", false],
    ]);
  });

  it("are none it shared already, and none where a release brought both", () => {
    const flows = [beside("Recall")];
    expect(sharedWith(flows, one, { was: now, now: taking("visit_booked", "demo_done") })).toEqual([]);
    expect(names(sharedWith(flows, one, { was: taking("demo_done"), now }))).toEqual([["Recall", true]]);
    expect(sharedWith(flows, { id: "one", made: false }, { was: null, now })).toEqual([]);
    expect(names(sharedWith([beside("Ours", { made: true })], { id: "one", made: false }, { was: null, now }))).toEqual(
      [["Ours", true]],
    );
  });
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

  it("keep how often as it was picked by hand, wherever the next start offers it", () => {
    expect(oftenAfter(NEW_OFTEN, null)).toMatchObject({ about: "visit_booked", often: "once_a_subject" });
    expect(oftenAfter(NEW_OFTEN, "number_left")).toMatchObject({ about: "number_left", often: "once_a_person" });
    const picked = { ...NEW_OFTEN, often: "every_time", isPicked: true } as const;
    expect(oftenAfter(picked, "number_left").often).toBe("every_time");
    const once = { ...NEW_OFTEN, isPicked: true };
    expect(oftenAfter(once, "visit_cancelled").often).toBe("once_a_subject");
    expect(oftenAfter(oftenAfter(once, "number_left"), "visit_moved").often).toBe("anew");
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

  it("offers a box nobody two boxes could take together, and what it holds itself", () => {
    const links = [
      { id: "link-1", name: "Autumn cards" },
      { id: "link-2", name: "Green Valley Towers" },
    ];
    const offered = onlyChoices(["visit_booked"], links);
    const beside = (held: string[], at: number) => onlyBeside(offered, held, at).map(onlyKey);
    expect(beside(["lead", ""], 1)).toEqual(["demo", "a_fit", "a_service", "link:link-1", "link:link-2"]);
    expect(beside(["lead", "link:link-1"], 1)).toContain("link:link-1");
    expect(beside(["link:link-1", ""], 1)).not.toContain("link:link-2");
    // One a copy brought, which no new flow is offered.
    expect(beside(["second_service"], 0)[0]).toBe("second_service");
    expect(onlyOf("link:link-2")).toEqual({ came_by: "link-2" });
  });

  it("asks nothing of a visit where a start is about none", () => {
    const taking = (events: ("visit_booked" | "number_left")[], only_for: OnlyFor[]) => ({
      starts: events.map((event) => ({ event, often: "once_a_person" as const })),
      only_for,
    });
    expect(asksOfNoVisit(taking(["visit_booked", "number_left"], ["demo"]))).toBe(true);
    expect(asksOfNoVisit(taking(["visit_booked"], ["demo"]))).toBe(false);
    expect(asksOfNoVisit(taking(["number_left"], ["lead"]))).toBe(false);
  });

  it("offers the campaign links there are", () => {
    expect(onlyChoices([], [{ id: "link-1", name: "Autumn cards" }])).toContainEqual({ came_by: "link-1" });
  });
});
