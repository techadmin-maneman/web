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
  untrueNote,
  watchedWords,
} from "../../../../apps/ops/src/flows/drawer-words.ts";
import {
  branchAdded,
  fallAdded,
  moved,
  ON,
  OWN,
  removed,
  waitAdded,
  waitPast,
} from "../../../../apps/ops/src/flows/flow-edit.ts";
import { placeWords } from "../../../../apps/ops/src/flows/step-words.ts";
import { CHANGES } from "../../../../apps/ops/src/content/flows.ts";
import { allPaths, dropOf, pathOf, pathsOfStep, treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import type { FlowView } from "../../../../apps/ops/src/flows/flow-view.ts";
import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { answersOf } from "../../../../src/policy/flow-answers.ts";
import type { FlowStep } from "../../../../src/policy/flows.ts";
import { FLOW_READS, flowRead, pastSent } from "./flow-reads.ts";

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
  });

  it.each(FLOW_READS.filter(({ id }) => answersOf(id).length > 0).map((flow) => [flow.id, flow] as const))(
    "say so of every step of %s, whichever wait is added or skips ahead",
    (_id, flow) => {
      const { definition } = flow;
      const counted = { side: "after", moment: "trigger" } as const;
      const added = placesIn(flow, treeOf(flow)).flatMap(([place]) =>
        (["skip", "end"] as const).map((past) =>
          waitAdded(flow, place, { id: "wait_1", counted, past, unit: "days", many: 60 }),
        ),
      );
      const skipped = definition.steps.flatMap(({ id, kind }) =>
        kind === "wait" ? (["skip", "end"] as const).map((past) => waitPast(definition, id, past)) : [],
      );
      const found = [definition, ...added, ...skipped].flatMap((now) => {
        if (now === null) return [];
        const draft = { ...flow, definition: now };
        const places = placesIn(draft, treeOf(draft));
        return now.steps.flatMap(({ id, kind }) => {
          if (kind === "end") return [];
          const said = comesAfter(draft, id);
          const twins = places.filter(
            ([place, words]) => place !== id && words === said && moved(draft, id, place) !== null,
          );
          return twins.map(([place]) => `${id} ${place}: ${said}`);
        });
      });
      expect(found).toEqual([]);
    },
  );

  it("say each way to a step where several meet, a wait's already past too, each by its own name", () => {
    expect(comesAfter(pastSent(flowRead("fit"), "few_hours", "first_days"), "first_days")).toBe(
      "“3 hours after the fit Already past” or “Aftercare guide”",
    );
    expect(comesAfter(pastSent(after, "two_days", "week_own"), "week_own")).toMatch(
      /^“Nudge them\? They wear their own hair patch” or “2 days after the demo .+”$|^“2 days after the demo .+” or “Nudge them\? They wear their own hair patch”$/,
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
    // The first reminder of the free visits skips past the waits on the ways between.
    const named = "Skips to “3 days before they run out, after 3 days before they run out”";
    expect(new Set(pasts)).toEqual(new Set(["Goes straight on", "Leaves the flow", named]));
  });

  it("say that a wait skips to the next one only where that is where it goes", () => {
    const pastOf = (flow: FlowRead, wait: string) => ifPast(flow, stepOf(flow, wait, "wait"));
    const skips = pastSent(after, "few_hours", "two_days");
    expect(pastOf(skips, "few_hours")).toBe("Skips to the next wait");
    const counted = { side: "after", moment: "visit" } as const;
    const nearer = waitAdded(skips, "few_hours", { id: "nearer", counted, past: "on", unit: "days", many: 1 });
    if (nearer === null) throw new Error("no such edit");
    expect(pastOf({ ...after, definition: nearer }, "few_hours")).toBe("Skips to “2 days after the demo”");
    // Nor where the ways on part before it.
    expect(pastOf(pastSent(after, "two_days", "week_own"), "two_days")).toMatch(/^Skips to “7 days after the demo, /);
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
    expect(note("soon", {})).toBeNull();
    expect(note("evening_before", {})).toBeNull();
    expect(note("soon", {}, true)).toBe("Everything in Visit day is locked.");
    expect(note("soon", null)).toBe("Everything in Visit day is locked.");
  });

  it("say on a wait which messages it makes untrue, and on no other", () => {
    const untrue = (step: string) => ({ check: "untrue", step, word: "tomorrow", wait: "evening_before" }) as const;
    const { definition } = flowRead("day");
    const note = (steps: readonly string[], wait = "evening_before") =>
      untrueNote({ ...flowRead("day"), definition, draft_state: { faults: steps.map(untrue) } } as FlowView, wait);
    expect(note(["reminder"])).toMatch(/^“[^”]+” says “tomorrow”\. Change its words before you publish\.$/);
    expect(note(["reminder_questions", "reminder"])).toMatch(
      /^(“[^”]+” says “tomorrow”\. ){2}Change their words before you publish\.$/,
    );
    expect(note(["reminder"], "two_hours_before")).toBeNull();
    expect(note([])).toBeNull();
  });

  it("say on a message that its own hour, or how late it may go, makes its words untrue", () => {
    const faults = [{ check: "untrue", step: "reminder", word: "tomorrow", wait: null }];
    const { definition } = flowRead("day");
    const note = (step: string) =>
      untrueNote({ ...flowRead("day"), definition, draft_state: { faults } } as unknown as FlowView, step);
    expect(note("reminder")).toMatch(/^“[^”]+” says “tomorrow”\. Change its words before you publish\.$/);
    expect(note("evening_before")).toBeNull();
  });
});
