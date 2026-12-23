// What the drawers of the Flows page say of the flows in force (apps/ops/src/flows/drawer-words.ts).

import { describe, expect, it } from "vitest";
import {
  afterWhat,
  comesAfter,
  comingTo,
  endsIf,
  fallLine,
  fallTo,
  goalWords,
  goals,
  howLate,
  ifPast,
  laterThan,
  lockNote,
  pathLine,
  placesIn,
  thenWords,
  watchedWords,
} from "../../../../apps/ops/src/flows/drawer-words.ts";
import {
  branchAdded,
  fallAdded,
  moved,
  ON,
  OWN,
  pathThen,
  removed,
  waitAdded,
} from "../../../../apps/ops/src/flows/flow-edit.ts";
import { placeWords } from "../../../../apps/ops/src/flows/step-words.ts";
import { CHANGES } from "../../../../apps/ops/src/content/flows.ts";
import { allPaths, dropOf, pathOf, pathsOfStep, treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import type { FlowView } from "../../../../apps/ops/src/flows/flow-view.ts";
import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { answersOf } from "../../../../src/policy/flow-answers.ts";
import type { FlowStep } from "../../../../src/policy/flows.ts";
import { FLOW_READS, flowRead } from "./flow-reads.ts";

function stepOf<Kind extends FlowStep["kind"]>(flow: FlowRead, id: string, kind: Kind) {
  const step = flow.definition.steps.find((each) => each.id === id);
  if (step?.kind !== kind) throw new Error(`no ${kind} ${id}`);
  return step as Extract<FlowStep, { kind: Kind }>;
}
const after = flowRead("after");
const tree = treeOf(after);
const pathIn = (flow: FlowRead, id: string) => {
  const found = pathOf(treeOf(flow), id);
  if (found === undefined) throw new Error(`no path ${id}`);
  return found;
};
const path = (id: string) => pathIn(after, id);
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

  it("name the branch the ways parted at, where those that meet at a step differ", () => {
    const said = Object.fromEntries(
      [
        ["day", "demo_soon"],
        ["day", "soon"],
        ["fit", "weeks"],
        ["next", "past_due"],
        ["payments", "booked"],
        ["referrals", "whose"],
        ["waitlist", "launch"],
        // Only a message some are sent stands between the branch and this wait.
        ["after", "two_days"],
        // Every way here waits as long, so the wait is true of them all.
        ["after", "still_going_ahead"],
        ["credits", "any_last"],
        ["next", "still_due"],
      ].map(([flow = "", step = ""]) => [`${flow}.${step}`, afterWhat(flowRead(flow), step)]),
    );
    expect(said).toEqual({
      "day.demo_soon": "Which reminder?",
      "day.soon": "Told in the last 4 hours?",
      "fit.weeks": "May we ask for a review?",
      "next.past_due": "Which reminder?",
      "payments.booked": "Whose hair patch?",
      "referrals.whose": "Held for a check?",
      "waitlist.launch": "May we tell them?",
      "after.two_days": "After the demo",
      "after.still_going_ahead": "7 days after the demo",
      "credits.any_last": "3 days before they run out",
      "next.still_due": "7 days after the service is due",
    });
  });

  it("say that a service of ours done, as well as a visit booked, ends the nudge of an own hair patch", () => {
    const own = flowRead("own");
    const ownTree = treeOf(own);
    expect(pathsOfStep(ownTree, "welcomed").map(({ label }) => label)).toContain(
      "A visit is booked or our service is done",
    );
    const booked = dropOf(ownTree, "welcomed.booked");
    expect(booked && fallTo(own, booked.drop)).toBe("A visit is booked or our service is done");
    expect(CHANGES.own_patch_visit_booked).toBe("A visit is booked, or our service is done");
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

  it("tell the steps a way may lead to apart, and say one the same once it is picked", () => {
    const until = { after: "visit" as const, by: { days: 7 } };
    const steps = after.definition.steps.map((step) =>
      step.id === "day_own" && step.kind === "wait" ? { ...step, until } : step,
    );
    // Two that wait as long too, on paths of one name.
    for (const flow of [...FLOW_READS, { ...after, definition: { ...after.definition, steps } }]) {
      const goals = flow.definition.steps.flatMap((step) => (step.kind === "end" ? [] : [goalWords(flow, step.id)]));
      expect(new Set(goals).size, `${flow.id}: ${goals.toSorted().join(" | ")}`).toBe(goals.length);
      const drops = [...treeOf(flow).falls, ...allPaths(treeOf(flow)).flatMap(({ falls }) => falls)];
      for (const each of drops) {
        if (each.steps !== null || "back" in each.fall) continue;
        expect(fallTo(flow, each), each.fall.id).toBe(goalWords(flow, each.fall.next));
      }
    }
    expect(goalWords(after, "week_own")).toBe("7 days after the demo, after They wear their own hair patch");
    // One that waits as long as others is told from them, and has the one name it has as a place too.
    expect(goalWords(after, "week")).toBe("7 days after the demo, after First fit nudge");
    const places = new Map(placesIn(after, tree));
    for (const id of ["week", "week_own", "day_own"]) expect(goalWords(after, id)).toBe(places.get(id));
    for (const [id, words] of laterThan(after, "two_days")) expect(words).toBe(goalWords(after, id));
  });

  it("offer one end of each outcome, the one that is led to now where there is one", () => {
    const fall = { at: "flow", happens: "credits_given_back", to: OWN } as const;
    const twice = fallAdded(after.definition, fall, { fall: "added_fall_1", end: "added_end_1" });
    const ends = (now?: string) => goals(twice.steps, now).flatMap(({ id, kind }) => (kind === "end" ? [id] : []));
    expect(twice.steps.filter(({ kind }) => kind === "end")).toHaveLength(2);
    expect([ends(), ends("added_end_1"), ends("week")]).toEqual([["end"], ["added_end_1"], ["end"]]);
    expect(goals(twice.steps)).toHaveLength(twice.steps.length - 1);
  });

  it("offer the end ahead of a branch among a fall-off's own steps, which is not the flow's", () => {
    const fall = { at: "flow", happens: "credits_given_back", to: OWN } as const;
    const held = { ...after, definition: fallAdded(after.definition, fall, { fall: "own_fall", end: "own_end" }) };
    const asked = { id: "branch_1", paths: [{ when: [{ fact: "fit_booked" as const }], to: ON }], otherwise: ON };
    const definition = branchAdded(held, "fall:own_fall", asked);
    if (definition === null) throw new Error("no such edit");
    expect(laterThan({ ...after, definition }, "branch_1")).toEqual([["own_end", "End"]]);
    expect(laterThan(after, "two_days").filter(([id]) => id === "end")).toHaveLength(1);
  });

  it("say the one step a step comes after by the name it is chosen by", () => {
    const counted = { side: "after", moment: "visit" } as const;
    const wait = waitAdded(after, "week_own", { id: "wait_1", counted, past: "on", unit: "days", many: 8 });
    if (wait === null) throw new Error("no such edit");
    const flow = { ...after, definition: wait };
    expect(comesAfter(flow, "wait_1")).toBe("7 days after the demo, after They wear their own hair patch");
    expect(comesAfter(flow, "wait_1")).toBe(new Map(placesIn(flow, treeOf(flow))).get("week_own"));
    for (const id of ["few_hours", "lost_wait"]) expect(comesAfter(after, id)).toBe(afterWhat(after, id));
  });

  it("say where a step stands by words no other place it could go to has", () => {
    expect(comesAfter(after, "week_none")).toBe("Nudge them? WhatsApp about launches not given");
    expect(comesAfter(after, "two_days")).toBe("Fit booked already?");
    expect(comesAfter(after, "still_going_ahead")).toBe("Nudge them?");
    const alike = (flow: FlowRead, id: string) =>
      placesIn(flow, treeOf(flow))
        .filter(([place, words]) => place !== id && words === comesAfter(flow, id) && moved(flow, id, place) !== null)
        .map(([place]) => `${flow.id} ${id} ${place}`);
    const flows = FLOW_READS.filter(({ id }) => answersOf(id).length > 0);
    const found = flows.flatMap((flow) =>
      flow.definition.steps.flatMap(({ id, kind }) => (kind === "end" ? [] : alike(flow, id))),
    );
    // One that comes after a wait some skip or leave by stands there no less.
    const counted = { side: "after", moment: "trigger" } as const;
    for (const flow of flows)
      for (const [place] of placesIn(flow, treeOf(flow)))
        for (const past of ["skip", "end"] as const) {
          const definition = waitAdded(flow, place, { id: "wait_1", counted, past, unit: "days", many: 60 });
          const wait = definition?.steps.find(({ id }) => id === "wait_1");
          if (definition === null || wait?.kind !== "wait") continue;
          const next = definition.steps.find(({ id }) => id === wait.next);
          const ids = ["wait_1", ...(next === undefined || next.kind === "end" ? [] : [next.id])];
          found.push(...ids.flatMap((id) => alike({ ...flow, definition }, id)));
        }
    expect(found).toEqual([]);
  });

  it("say the ways that meet at a step where they are only some of a branch's", () => {
    const day = flowRead("day");
    const definition = pathThen(day, pathIn(day, "which_reminder:0"), "two_hours_before");
    const said = comesAfter({ ...day, definition }, "demo_soon");
    expect(said).toMatch(/ or /);
    expect(placesIn({ ...day, definition }, treeOf({ ...day, definition })).map(([, words]) => words)).not.toContain(
      said,
    );
  });

  it("name an end as an end, though a path aside has nothing before it", () => {
    const bare = removed(after.definition, "lost_wait");
    expect(bare.asides?.[0]?.next).toBe("end");
    const flow = { ...after, definition: bare };
    expect([placeWords(flow, "end"), goalWords(flow, "end")]).toEqual(["End", "End"]);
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
      const { definition } = day;
      return lockNote({ id: "day", name: "Visit day", locked, step_locks: locks, definition } as FlowView, step);
    };
    expect(note("arrived", { arrived: "all" })).toBe("Locked: a no-show ruling relies on this message.");
    expect(note("in_time", { in_time: "all" })).toBe("Locked: a message that goes at once depends on it.");
    expect(note("at_gate", { at_gate: "place" })).toBe("Goes the moment it happens, so its time and place are locked.");
    expect(note("arrived", {})).toBeNull();
    expect(note("evening_before", {})).toBe("Locked: the message after it says when it goes.");
    expect(note("soon", {})).toBe("Its words say when it goes, so its time is locked.");
    expect(note("soon", {}, true)).toBe("Everything in Visit day is locked.");
    expect(note("soon", null)).toBe("Everything in Visit day is locked.");
  });
});
