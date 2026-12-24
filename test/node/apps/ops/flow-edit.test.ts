// What ops change in a flow (apps/ops/src/flows/flow-edit.ts), each edit made to the flows the migrations bring: the
// flow it leaves is whole, and only what was asked is another's.

import { describe, expect, it } from "vitest";
import {
  asideNamed,
  BACK,
  branchAdded,
  countedAt,
  endedAt,
  fallAdded,
  fallChanged,
  fallRemoved,
  freshId,
  messageGoes,
  messageLate,
  moved,
  ON,
  OWN,
  pathAdded,
  pathAsks,
  pathMoved,
  pathRemoved,
  pathThen,
  pastPick,
  removed,
  switched,
  typedOf,
  waitAdded,
  waitFrom,
  waitOf,
  waitPast,
} from "../../../../apps/ops/src/flows/flow-edit.ts";
import { pathOf, treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import { standsAt, comesByFall, fallMoved, watchable } from "../../../../apps/ops/src/flows/flow-ways.ts";
import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { flowChanges } from "../../../../src/policy/flow-diff.ts";
import { editProblems, fromTheHour, textOf } from "../../../../src/policy/flow-edits.ts";
import { FlowDefinition, nowhereIn, problemsOf, type FlowStep } from "../../../../src/policy/flows.ts";
import { placesIn } from "../../../../apps/ops/src/flows/drawer-words.ts";
import { FLOW_READS, flowRead, pastSent } from "./flow-reads.ts";

const AFTER = flowRead("after");
const OWN_PATCH = flowRead("own");
const CREDITS = flowRead("credits");

const stepIn = (flow: FlowDefinition, id: string): FlowStep | undefined => flow.steps.find((step) => step.id === id);
const nextOf = (flow: FlowDefinition, id: string): string | undefined => {
  const step = stepIn(flow, id);
  return step === undefined || step.kind === "end" || step.kind === "branch" ? undefined : step.next;
};
const as = (flow: FlowRead, definition: FlowDefinition): FlowRead => ({ ...flow, definition });
/** The edit, once it is seen to be a flow the server would keep, and one that could be published. */
function whole(flow: FlowRead, now: FlowDefinition | null): FlowDefinition {
  if (now === null) throw new Error("no such edit");
  expect(FlowDefinition.parse(now)).toEqual(now);
  expect(problemsOf(now)).toEqual([]);
  expect(editProblems(flow.definition, now, {})).toEqual([]);
  return now;
}
/** The refusals that keep a place, or Remove, off the page, rather than a fault of the edit's own. */
const UNOFFERED =
  / has no wait before it$| counts from what not everyone there has$| names the time it goes, which may not change$/;
const days = (flow: FlowDefinition, id: string): unknown => {
  const step = stepIn(flow, id);
  return step?.kind === "wait" && "by" in step.until ? step.until.by : undefined;
};
const pathIn = (flow: FlowRead, id: string) => {
  const path = pathOf(treeOf(flow), id);
  if (path === undefined) throw new Error(`no path ${id}`);
  return path;
};

describe("a message", () => {
  it("goes at another time, till another, and is switched off and on", () => {
    const now = whole(AFTER, messageLate(messageGoes(AFTER.definition, "follow_up", "any_time"), "follow_up", "any"));
    expect(stepIn(now, "follow_up")).toMatchObject({ goes: "any_time", late: "any" });
    const off = whole(AFTER, switched(AFTER.definition, "nudge", false));
    expect(flowChanges(AFTER.definition, off)).toEqual([{ change: "off", step: "nudge" }]);
    expect(switched(off, "nudge", true)).toEqual(AFTER.definition);
  });
});

describe("a wait", () => {
  it("takes with it the waits that shared its setting, by as much as they stood past it", () => {
    const now = whole(OWN_PATCH, waitOf(OWN_PATCH, OWN_PATCH.definition, "few_days", { unit: "days", many: 5 }));
    expect(["few_days", "own_lost", "own_booked", "own_none"].map((id) => days(now, id))).toEqual([
      { days: 5 },
      { days: 6 },
      { days: 6 },
      { days: 6 },
    ]);
    // And again once each is a number of its own, but for one ops set apart since.
    const apart = waitOf(as(OWN_PATCH, now), OWN_PATCH.definition, "own_lost", { unit: "days", many: 9 });
    expect(days(apart, "few_days")).toEqual({ days: 8 });
    const alone = {
      ...now,
      steps: now.steps.map((step) => (step.id === "own_lost" ? (stepIn(apart, "own_lost") ?? step) : step)),
    };
    const again = waitOf(as(OWN_PATCH, alone), OWN_PATCH.definition, "few_days", { unit: "hours", many: 12 });
    expect(["few_days", "own_lost", "own_booked"].map((id) => days(again, id))).toEqual([
      { hours: 12 },
      { days: 9 },
      { hours: 36 },
    ]);
  });

  it("takes them to none at all with it", () => {
    const now = waitOf(CREDITS, CREDITS.definition, "last_days", { unit: "days", many: 0 });
    for (const id of ["last_days", "last_used", "last_after"]) expect(days(now, id)).toEqual({ days: 0 });
  });

  it("changes alone where it shared no setting", () => {
    const now = whole(AFTER, waitOf(AFTER, AFTER.definition, "week", { unit: "days", many: 6 }));
    expect(flowChanges(AFTER.definition, now)).toEqual([{ change: "until", step: "week" }]);
  });

  it("counts from another moment, and sends those it is past for elsewhere", () => {
    const counted = countedAt(AFTER.definition, "week");
    expect(counted).toEqual([
      { side: "after", moment: "visit" },
      { side: "after", moment: { step: "nudge" } },
    ]);
    // No visit is known of someone marked as wearing another brand's, and every visit done of ours is.
    expect(countedAt(OWN_PATCH.definition, "few_days")).toEqual([{ side: "after", moment: { step: "welcome" } }]);
    expect(countedAt(OWN_PATCH.definition, "own_lost")).toEqual([{ side: "after", moment: { step: "welcome" } }]);
    expect(countedAt(OWN_PATCH.definition, "few_hours")).toEqual([{ side: "after", moment: "visit" }]);
    expect(countedAt(OWN_PATCH.definition, "path:what:0", "what")).toEqual([{ side: "after", moment: "visit" }]);
    expect(countedAt(OWN_PATCH.definition, "path:what:else", "what")).toEqual([]);
    const now = whole(AFTER, waitFrom(AFTER.definition, "week", { side: "after", moment: { step: "nudge" } }));
    expect(stepIn(now, "week")).toMatchObject({ until: { after: { step: "nudge" }, by: { days: 7 } } });
    const skips = whole(AFTER, waitPast(AFTER.definition, "few_hours", "skip"));
    expect(stepIn(skips, "few_hours")).toMatchObject({ until: { if_past: "two_days" } });
    expect(waitPast(skips, "few_hours", "on")).toEqual(AFTER.definition);
    expect(stepIn(waitPast(AFTER.definition, "few_hours", "end"), "few_hours")).toMatchObject({
      until: { if_past: "end" },
    });
  });

  it("skips only where every way on meets the same wait first", () => {
    const skips = FLOW_READS.flatMap((flow) =>
      flow.definition.steps.flatMap((step) => {
        if (step.kind !== "wait" || "events" in step.until) return [];
        const now = pastPick(flow.definition, step, "skip");
        const kept = now === null ? undefined : stepIn(now, step.id);
        return kept?.kind === "wait" && "by" in kept.until ? [[flow.id, step.id, kept.until.if_past]] : [];
      }),
    );
    expect(skips.toSorted()).toEqual([
      ["after", "few_hours", "two_days"],
      ["fit", "day_none", "weeks"],
      ["fit", "few_hours", "first_days"],
      ["fit", "first_days", "week"],
    ]);
  });

  it("skips to the wait next where it is moved to, and goes straight on where the ways there meet different ones", () => {
    const pastOf = (now: FlowDefinition | null, id: string) => {
      const step = stepIn(whole(AFTER, now), id);
      return step?.kind === "wait" && "by" in step.until ? step.until.if_past : null;
    };
    const counted = { side: "after", moment: "visit" } as const;
    const wait = { id: "added_wait_1", counted, past: "skip", unit: "days", many: 4 } as const;
    const added = as(AFTER, whole(AFTER, waitAdded(AFTER, "path:going_ahead:else", wait)));
    expect(pastOf(added.definition, wait.id)).toBe("week");
    expect(pastOf(moved(added, wait.id, "start"), wait.id)).toBe("few_hours");
    expect(pastOf(moved(added, wait.id, "week"), wait.id)).toBeUndefined();
    // One a version holds that was never the next wait stays with its wait.
    const held = pastSent(AFTER, "two_days", "week_own");
    expect(pastOf(moved(held, "two_days", "start"), "two_days")).toBe("week_own");
  });

  it("reads its length through its setting", () => {
    const step = stepIn(OWN_PATCH.definition, "own_lost");
    expect(step?.kind === "wait" ? typedOf(OWN_PATCH, step) : null).toEqual({ unit: "days", many: 4 });
  });
});

describe("a step's place", () => {
  const wait = {
    id: "added_wait_1",
    unit: "days",
    many: 4,
    counted: { side: "after", moment: "visit" },
    past: "on",
  } as const;

  it("takes a wait after a step, on a path, at the start, and after a branch where its paths meet", () => {
    const after = whole(AFTER, waitAdded(AFTER, "nudge", wait));
    expect([nextOf(after, "nudge"), nextOf(after, wait.id)]).toEqual([wait.id, "week"]);
    const onPath = whole(AFTER, waitAdded(AFTER, "path:going_ahead:0", wait));
    expect([stepIn(onPath, "going_ahead"), nextOf(onPath, wait.id)]).toMatchObject([
      { paths: [{ next: wait.id }, { next: "week_booked" }, {}] },
      "week_own",
    ]);
    const first = whole(AFTER, waitAdded(AFTER, "start", wait));
    expect([first.steps[0]?.id, nextOf(first, wait.id)]).toEqual([wait.id, "few_hours"]);
    const met = whole(AFTER, waitAdded(AFTER, "may_follow", wait));
    expect([nextOf(met, "follow_up"), stepIn(met, "may_follow"), nextOf(met, wait.id)]).toMatchObject([
      wait.id,
      { paths: [{ next: wait.id }] },
      "two_days",
    ]);
    // Every path of the last branch ends, so nothing comes after it.
    expect(waitAdded(AFTER, "still_going_ahead", wait)).toBeNull();
    const aside = whole(AFTER, waitAdded(AFTER, "path:aside:lost_path", wait));
    expect([aside.asides?.[0]?.next, aside.falls?.[0], nextOf(aside, wait.id)]).toMatchObject([
      wait.id,
      { next: wait.id },
      "lost_wait",
    ]);
  });

  it("moves with all that stands on its paths, and back again", () => {
    const now = whole(AFTER, moved(AFTER, "nudge", "few_hours"));
    expect([nextOf(now, "few_hours"), nextOf(now, "nudge")]).toEqual(["nudge", "may_follow"]);
    expect(stepIn(now, "going_ahead")).toMatchObject({ otherwise: "week" });
    const branch = moved(AFTER, "may_follow", "start") ?? AFTER.definition;
    expect([branch.steps[0]?.id, nextOf(branch, "follow_up"), nextOf(branch, "few_hours")]).toEqual([
      "may_follow",
      "few_hours",
      "two_days",
    ]);
    // Nothing would send its message there, so the page does not offer it.
    expect(editProblems(AFTER.definition, branch, {})).toEqual(["follow_up has no wait before it"]);
    expect(moved(AFTER, "still_going_ahead", "start")).toBeNull();
    expect(moved(AFTER, "may_follow", "follow_up")).toBeNull();
    expect(moved(AFTER, "nudge", "path:going_ahead:else")).toBeNull();
  });

  it("is taken out, what led to it going on, and a fall-off to it leads nowhere till ops say where", () => {
    const now = whole(AFTER, removed(AFTER.definition, "nudge"));
    expect(stepIn(now, "going_ahead")).toMatchObject({ otherwise: "week" });
    const led = removed(AFTER.definition, "two_days");
    expect(nextOf(led, "follow_up")).toBe("going_ahead");
    expect(nowhereIn(led)).toEqual([{ of: "fall", id: "may_follow.booked", to: "two_days" }]);
    const branch = whole(CREDITS, removed(CREDITS.definition, "any_first"));
    expect(nextOf(branch, "first_days")).toBe("first");
    expect(stepIn(branch, "last_used")).toBeUndefined();
  });

  it("ends the flow, and what only came after goes", () => {
    const now = whole(AFTER, endedAt(AFTER, "follow_up", "added_end_1"));
    expect(nextOf(now, "follow_up")).toBe("end");
    expect(stepIn(now, "going_ahead")).toBeDefined();
    const all = endedAt(AFTER, "two_days", "added_end_1");
    expect(whole(AFTER, all).steps.map(({ id }) => id)).toEqual([
      "few_hours",
      "may_follow",
      "follow_up",
      "two_days",
      "lost_wait",
      "end",
    ]);
  });

  it("loses no step of a flow, and never stays where it is, wherever a step is moved", () => {
    for (const flow of FLOW_READS)
      for (const { id, kind } of flow.definition.steps) {
        if (kind === "end") continue;
        for (const [place] of placesIn(flow, treeOf(flow))) {
          const now = moved(flow, id, place);
          if (now === null) continue;
          const kept = new Set(now.steps.map((step) => step.id));
          const lost = flow.definition.steps.filter((step) => step.kind !== "end" && !kept.has(step.id));
          expect([flow.id, id, place, lost.map((step) => step.id)]).toEqual([flow.id, id, place, []]);
          expect(standsAt(flow, id, place), `${flow.id} ${id} ${place}`).toBe(false);
        }
      }
    expect(moved(AFTER, "going_ahead", "path:going_ahead:0")).toBeNull();
    expect(moved(AFTER, "going_ahead", "start")).not.toBeNull();
  });

  it("leaves a whole flow wherever any step is moved or taken out, but for what falls off to it", () => {
    for (const flow of FLOW_READS) {
      for (const { id, kind } of flow.definition.steps) {
        if (kind === "end") continue;
        const places = ["start", ...flow.definition.steps.map((step) => step.id)];
        for (const now of [removed(flow.definition, id), ...places.map((place) => moved(flow, id, place))]) {
          if (now === null) continue;
          const lost = nowhereIn(now).filter(({ of }) => of !== "fall");
          const kept = fromTheHour(flow.definition, now);
          const refused = editProblems(flow.definition, kept, {}).filter((problem) => !UNOFFERED.test(problem));
          expect([flow.id, id, lost, refused]).toEqual([flow.id, id, [], []]);
        }
      }
    }
  });
});

describe("a branch", () => {
  const when = [{ fact: "review_asked" }] as const;

  it("is added with its paths, everyone else going on", () => {
    const paths = [{ when: [...when], to: "two_days" }];
    const now = whole(AFTER, branchAdded(AFTER, "few_hours", { id: "added_branch_1", paths, otherwise: ON }));
    expect(stepIn(now, "added_branch_1")).toMatchObject({ paths: [{ next: "two_days" }], otherwise: "may_follow" });
  });

  it("has its paths added, asked otherwise, put in order, led on and taken out", () => {
    const one = whole(AFTER, pathAdded(AFTER, "going_ahead", { when: [...when], to: ON }));
    expect(stepIn(one, "going_ahead")).toMatchObject({ paths: [{}, {}, {}, { when, next: "still_going_ahead" }] });
    const asked = whole(AFTER, pathAsks(one, "going_ahead", 3, [{ fact: "replacement" }]));
    expect(stepIn(asked, "going_ahead")).toMatchObject({ paths: [{}, {}, {}, { when: [{ fact: "replacement" }] }] });
    const first = whole(AFTER, pathMoved(one, "going_ahead", 3, -1));
    expect(stepIn(first, "going_ahead")).toMatchObject({ paths: [{}, {}, { when }, {}] });
    const gone = whole(AFTER, pathRemoved(AFTER.definition, "going_ahead", 0));
    expect(stepIn(gone, "going_ahead")).toMatchObject({ paths: [{ next: "week_booked" }, {}] });
    const ends = whole(AFTER, pathThen(AFTER, pathIn(AFTER, "going_ahead:else"), "end"));
    expect([nextOf(ends, "week"), nextOf(ends, "week_own")]).toEqual(["end", "still_going_ahead"]);
    const on = pathThen(as(AFTER, ends), pathIn(as(AFTER, ends), "going_ahead:else"), ON);
    expect(on).toEqual(AFTER.definition);
  });
});

describe("a fall-off", () => {
  const ids = { fall: "added_fall_1", end: "added_end_1" };

  it("is added to the flow or to a path, sent back, given steps of its own, changed and taken out", () => {
    const wide = whole(AFTER, fallAdded(AFTER.definition, { at: "flow", happens: "visit_called_off", to: "end" }, ids));
    expect(wide.falls?.[1]).toEqual({ id: "added_fall_1", happens: "visit_called_off", next: "end" });
    const back = whole(
      AFTER,
      fallAdded(AFTER.definition, { at: "aside:lost_path", happens: "visit_called_off", to: BACK }, ids),
    );
    expect(back.asides?.[0]?.falls[1]).toEqual({
      id: "lost_path.added_fall_1",
      happens: "visit_called_off",
      back: true,
    });
    const own = whole(
      AFTER,
      fallAdded(AFTER.definition, { at: "going_ahead:else", happens: "visit_called_off", to: OWN }, ids),
    );
    expect(stepIn(own, "going_ahead")).toMatchObject({
      else_falls: expect.arrayContaining([
        { id: "going_ahead.added_fall_1", happens: "visit_called_off", next: ids.end },
      ]) as unknown,
    });
    const elsewhere = fallChanged(
      own,
      "going_ahead.added_fall_1",
      { at: "", happens: "visit_called_off", to: "week" },
      "x",
    );
    expect(stepIn(whole(AFTER, elsewhere), ids.end)).toBeUndefined();
    expect(fallRemoved(elsewhere, "going_ahead.added_fall_1")).toEqual(AFTER.definition);
  });

  it("may watch another part of the flow, and goes where it did", () => {
    expect(watchable(AFTER.definition)).toEqual(
      expect.arrayContaining(["flow", "aside:lost_path", "going_ahead:0", "going_ahead:else"]),
    );
    const id = "may_follow.booked";
    const now = whole(AFTER, fallMoved(AFTER.definition, id, "going_ahead:else"));
    expect(stepIn(now, "may_follow")).not.toHaveProperty("else_falls");
    expect(stepIn(now, "going_ahead")).toMatchObject({
      else_falls: expect.arrayContaining([{ id, happens: "first_fit_booked", next: "two_days" }]) as unknown,
    });
    expect(textOf(fallMoved(AFTER.definition, id, "may_follow:else"))).toBe(textOf(AFTER.definition));
  });

  it("takes them back where they were only from a path a fall-off leads to", () => {
    expect(comesByFall(AFTER.definition, "aside:lost_path")).toBe(true);
    expect(comesByFall(AFTER.definition, "flow")).toBe(false);
    const back = AFTER.definition.asides?.[0]?.falls.find((fall) => "back" in fall);
    if (back === undefined) throw new Error("none goes back");
    expect(fallMoved(AFTER.definition, back.id, "flow")).toBeNull();
  });

  it("takes with it a path aside that nothing else leads to", () => {
    const now = whole(AFTER, fallRemoved(AFTER.definition, "lost"));
    expect([now.asides, stepIn(now, "lost_wait")]).toEqual([[], undefined]);
    expect(asideNamed(AFTER.definition, "aside:lost_path", "Not going on").asides?.[0]?.name).toBe("Not going on");
  });

  it("has an ID no version used", () => {
    expect(freshId("wait", [AFTER.definition])).toBe("added_wait_1");
    const wait = { unit: "days", many: 4, counted: { side: "after", moment: "visit" }, past: "on" } as const;
    const used = whole(AFTER, waitAdded(AFTER, "nudge", { id: "added_wait_1", ...wait }));
    expect(freshId("wait", [AFTER.definition, used])).toBe("added_wait_2");
  });
});
