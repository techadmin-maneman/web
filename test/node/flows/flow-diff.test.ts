// What a draft changes of the version in force (src/policy/flow-diff.ts): one entry for each change ops made.

import { describe, expect, it } from "vitest";
import { flowChanges } from "../../../src/policy/flow-diff.ts";
import type { Fall, FlowDefinition, FlowStep } from "../../../src/policy/flows.ts";

type Message = Extract<FlowStep, { kind: "message" }>;
const message = (id: string, next: string): Message => ({
  id,
  kind: "message",
  template: `${id}_v1`,
  goes: "any_time",
  late: "any",
  next,
});
const wait = (id: string, days: number, next: string): FlowStep => ({
  id,
  kind: "wait",
  until: { after: "visit", by: { days } },
  next,
});
const end: FlowStep = { id: "end", kind: "end", outcome: "done" };
const nudged = {
  when: [{ fact: "fit_booked" as const }],
  next: "week",
  falls: [{ id: "ask.off", happens: "fit_or_order_called_off" as const, next: "ask" }],
};
const ask: Extract<FlowStep, { kind: "branch" }> = {
  id: "ask",
  kind: "branch",
  paths: [nudged],
  otherwise: "nudge",
};

const flow = (...steps: FlowStep[]): FlowDefinition => ({
  starts: [{ event: "demo_done", often: "once_a_subject" }],
  only_for: [],
  leaves: [],
  falls: [],
  steps,
});
const hello = message("hello", "days");
const days = wait("days", 2, "ask");
const nudge = message("nudge", "week");
const week = wait("week", 7, "last");
const last = message("last", "end");
const was = flow(hello, days, ask, nudge, week, last, end);

/** The way a step was put on: after a step, or on a branch's path. */
const after = (step: string, path: number | null = null) => ({ step, path });

describe("what a draft changes", () => {
  it("is nothing where it says the same, its fields in another order", () => {
    const turned = was.steps.map((step) => Object.fromEntries(Object.entries(step).toReversed()) as FlowStep);
    expect(flowChanges(was, flow(...turned))).toEqual([]);
  });

  it("is each part of a step changed", () => {
    const now = flow(
      hello,
      wait("days", 3, "ask"),
      ask,
      { ...nudge, goes: "from_reminder_hour" },
      week,
      { ...last, off: true },
      end,
    );
    expect(flowChanges(was, now)).toEqual([
      { change: "until", step: "days" },
      { change: "goes", step: "nudge" },
      { change: "off", step: "last" },
    ]);
  });

  it("is where a wait sends those it is past for, set, taken off or sent elsewhere", () => {
    const past = (if_past?: string) =>
      flow(
        hello,
        {
          ...days,
          until: { after: "visit", by: { days: 2 }, ...(if_past === undefined ? {} : { if_past }) },
        } as FlowStep,
        ask,
        nudge,
        week,
        last,
        end,
      );
    const told = [{ change: "past", step: "days" }];
    expect(flowChanges(past(), past("week"))).toEqual(told);
    expect(flowChanges(past("week"), past())).toEqual(told);
    expect(flowChanges(past("week"), past("end"))).toEqual(told);
    expect(flowChanges(past("week"), past("week"))).toEqual([]);
    // To where all go is no change.
    expect(flowChanges(past(), past("ask"))).toEqual([]);
  });

  it("is a skip that passes over other steps than it did, though it leads where it led", () => {
    const skips = { ...days, until: { after: "visit", by: { days: 2 }, if_past: "week" } } as FlowStep;
    const read = (...steps: FlowStep[]) => flow(hello, ...steps, end);
    const held = read(skips, ask, nudge, week, last);
    const told = { change: "past", step: "days" };
    const asks: FlowStep = {
      id: "asks",
      kind: "branch",
      paths: [{ when: [{ fact: "replacement" }], next: "end" }],
      otherwise: "ask",
    };
    const between = [
      read({ ...skips, next: "asks" } as FlowStep, asks, ask, nudge, week, last),
      read(skips, ask, { ...nudge, next: "pause" }, wait("pause", 3, "week"), week, last),
      read(skips, ask, { ...nudge, next: "end" }, week, last),
      read(skips, { ...ask, paths: [] }, nudge, week, last),
      read(skips, { ...ask, paths: [{ ...nudged, when: [{ fact: "replacement" }] }] }, nudge, week, last),
      read(skips, { ...ask, otherwise: "week" }, week, last),
    ];
    for (const now of between) {
      expect(flowChanges(held, now)).toContainEqual(told);
      expect(flowChanges(now, held)).toContainEqual(told);
    }
    // Where nothing between is another step, and where all go on to the wait it skips to.
    const same = [
      read(skips, ask, { ...nudge, off: true }, week, last),
      read(
        { ...skips, until: { after: "visit", by: { days: 3 }, if_past: "week" } } as FlowStep,
        ask,
        nudge,
        week,
        last,
      ),
      read(skips, ask, nudge, { ...week, next: "pause" } as FlowStep, wait("pause", 8, "last"), last),
      flow(message("first", "hello"), hello, skips, ask, nudge, week, last, end),
      read({ ...skips, next: "week" } as FlowStep, week, last),
    ];
    for (const now of same) expect(flowChanges(held, now)).not.toContainEqual(told);
    // One that leaves the flow misses all there is, as it did.
    const leaves = { ...days, until: { after: "visit", by: { days: 2 }, if_past: "end" } } as FlowStep;
    const left = [
      read(leaves, ask, nudge, week, last),
      read(leaves, { ...ask, paths: [] }, nudge, week, last),
    ] as const;
    expect(flowChanges(...left)).not.toContainEqual(told);
  });

  it("is a skip whose wait was taken out, where a step was put between too", () => {
    const skips = (if_past: string) =>
      ({ ...days, until: { after: "visit", by: { days: 2 }, if_past } }) as Extract<FlowStep, { kind: "wait" }>;
    const read = (...steps: FlowStep[]) => flow(hello, ...steps, end);
    const held = read(skips("week"), ask, nudge, week, last);
    const told = { change: "past", step: "days" };
    const past = (next: string) => ({ ...ask, paths: [{ ...nudged, next }] });
    const pause = wait("pause", 3, "last");
    const both = flowChanges(held, read(skips("last"), past("pause"), { ...nudge, next: "pause" }, pause, last));
    expect(both.filter(({ change }) => change === "past")).toEqual([told]);
    // Nothing put between is nothing more to miss.
    expect(flowChanges(held, read(skips("last"), past("last"), { ...nudge, next: "last" }, last))).toEqual([
      { change: "removed", step: "week" },
    ]);
    // Where the wait taken out was the last of it, they leave the flow, and miss the step put on as well.
    const lasts = read(skips("week"), ask, nudge, { ...week, next: "end" } as FlowStep);
    const [none, one] = [
      read(skips("end"), past("end"), { ...nudge, next: "end" }),
      read(skips("end"), past("pause"), { ...nudge, next: "pause" }, { ...pause, next: "end" } as FlowStep),
    ];
    expect(flowChanges(lasts, none)).not.toContainEqual(told);
    expect(flowChanges(lasts, one)).toContainEqual(told);
  });

  it("is a path aside given another name, and what holds a message back", () => {
    const aside = (name: string) => ({ ...was, asides: [{ id: "lost", name, next: "last", falls: [] }] });
    expect(flowChanges(aside("Lost"), aside("Gone quiet"))).toEqual([{ change: "aside_named", aside: "lost" }]);
    const held = flow(hello, days, ask, { ...nudge, unless: [{ fact: "fit_booked" }] }, week, last, end);
    expect(flowChanges(was, held)).toEqual([{ change: "unless", step: "nudge" }]);
  });

  it("is one step added, or one taken out, and not what then follows what", () => {
    const more = flow(message("hello", "pause"), wait("pause", 1, "days"), days, ask, nudge, week, last, end);
    expect(flowChanges(was, more)).toEqual([{ change: "added", step: "pause", on: after("hello") }]);
    expect(flowChanges(more, was)).toEqual([{ change: "removed", step: "pause" }]);
  });

  it("is one step moved, though three then follow another", () => {
    const now = flow(
      message("hello", "nudge"),
      message("nudge", "days"),
      days,
      { ...ask, otherwise: "week" },
      week,
      last,
      end,
    );
    expect(flowChanges(was, now)).toEqual([{ change: "moved", step: "nudge", on: after("hello") }]);
  });

  it("is what no longer comes, where the flow is ended sooner", () => {
    const now = flow(hello, wait("days", 2, "stop"), { id: "stop", kind: "end", outcome: "done" });
    expect(flowChanges(was, now)).toEqual(
      ["ask", "nudge", "week", "last"].map((step) => ({ change: "removed", step })),
    );
  });

  it("is a path added, taken out, asked another thing or put before another", () => {
    const own = { when: [{ fact: "own_patch" as const }], next: "last" };
    const two = flow(hello, days, { ...ask, paths: [own, nudged] }, nudge, week, last, end);
    expect(flowChanges(was, two)).toEqual([{ change: "path_added", step: "ask", path: 0 }]);
    expect(flowChanges(two, was)).toEqual([{ change: "path_removed", step: "ask", path: 0 }]);
    const order = flow(hello, days, { ...ask, paths: [nudged, own] }, nudge, week, last, end);
    expect(flowChanges(two, order)).toEqual([{ change: "paths_order", step: "ask" }]);
    const paths = [{ ...nudged, when: [{ fact: "on_order" as const }] }];
    expect(flowChanges(was, flow(hello, days, { ...ask, paths }, nudge, week, last, end))).toEqual([
      { change: "path_asks", step: "ask", path: 0 },
    ]);
  });

  it("is where a path or a step leads, when that alone is changed", () => {
    const paths = [{ ...nudged, next: "last" }];
    expect(flowChanges(was, flow(hello, days, { ...ask, paths }, nudge, week, last, end))).toEqual([
      { change: "leads", step: "ask", path: 0 },
    ]);
  });

  it("is a fall-off added to or taken off a path that asks another thing too", () => {
    const fallen = (when: typeof nudged.when, falls: typeof nudged.falls) =>
      flow(hello, days, { ...ask, paths: [{ ...nudged, when, falls }] }, nudge, week, last, end);
    const other = [{ fact: "own_patch" }] as unknown as typeof nudged.when;
    const asks = { change: "path_asks", step: "ask", path: 0 };
    expect(flowChanges(was, fallen(other, []))).toEqual([asks, { change: "fall_removed", fall: "ask.off" }]);
    expect(flowChanges(fallen(nudged.when, []), fallen(other, nudged.falls))).toEqual([
      asks,
      { change: "fall_added", fall: "ask.off" },
    ]);
  });

  it("is a fall-off that watches another path, or is looked at after another", () => {
    const second = { id: "ask.second", happens: "first_fit_booked" as const, next: "last" };
    const on = (falls: Fall[], else_falls: Fall[]) =>
      flow(hello, days, { ...ask, paths: [{ ...nudged, falls }], else_falls }, nudge, week, last, end);
    const [off] = nudged.falls;
    if (off === undefined) throw new Error("no fall-off");
    expect(flowChanges(on([off], []), on([], [off]))).toEqual([{ change: "fall_changed", fall: "ask.off" }]);
    expect(flowChanges(on([off, second], []), on([second, off], []))).toEqual([
      { change: "fall_changed", fall: "ask.second" },
      { change: "fall_changed", fall: "ask.off" },
    ]);
  });

  it("is a fall-off moved to a path just added, or off one taken out", () => {
    const [off] = nudged.falls;
    if (off === undefined) throw new Error("no fall-off");
    const other = { when: [{ fact: "own_patch" }] as unknown as typeof nudged.when, next: "last" };
    const on = (paths: typeof ask.paths, else_falls: Fall[] = []) =>
      flow(hello, days, { ...ask, paths, else_falls }, nudge, week, last, end);
    const moved = { change: "fall_changed", fall: "ask.off" };
    const one = on([{ ...nudged, falls: [off] }]);
    const two = on([
      { ...nudged, falls: [] },
      { ...other, falls: [off] },
    ]);
    expect(flowChanges(one, two)).toEqual([{ change: "path_added", step: "ask", path: 1 }, moved]);
    expect(flowChanges(two, one)).toEqual([{ change: "path_removed", step: "ask", path: 1 }, moved]);
    expect(flowChanges(two, on([{ ...nudged, falls: [] }], [off]))).toContainEqual(moved);
    expect(flowChanges(two, { ...on([{ ...nudged, falls: [] }]), falls: [off] })).toContainEqual(moved);
  });

  it("is where a wait sends those it is past for, though it is moved too", () => {
    const early = {
      id: "week",
      kind: "wait",
      until: { after: "visit", by: { days: 7 }, if_past: "end" },
      next: "days",
    };
    const past = { ...ask, paths: [{ ...nudged, next: "last" }] };
    const now = flow(message("hello", "week"), early as FlowStep, days, past, message("nudge", "last"), last, end);
    const told = flowChanges(was, now);
    expect(told).toContainEqual({ change: "moved", step: "week", on: after("hello") });
    expect(told).toContainEqual({ change: "past", step: "week" });
    expect(flowChanges(now, was)).toContainEqual({ change: "past", step: "week" });
  });

  it("is where a path aside begins, and its fall-offs where it goes and its steps stay", () => {
    const back = { id: "lost.right", happens: "fit_or_order_called_off" as const, back: true as const };
    const aside = (next: string) => ({ ...was, asides: [{ id: "lost", name: "Lost", next, falls: [back] }] });
    expect(flowChanges(aside("last"), aside("week"))).toEqual([{ change: "aside_leads", aside: "lost" }]);
    expect(flowChanges(aside("last"), was)).toEqual([
      { change: "aside_leads", aside: "lost" },
      { change: "fall_removed", fall: "lost.right" },
    ]);
  });

  it("is each way led by hand to a step just added, but for the one it was put on", () => {
    const added = message("more", "week");
    const on = (next: string, off: string) =>
      flow(
        hello,
        days,
        { ...ask, paths: [{ ...nudged, next, falls: [{ ...nudged.falls[0], next: off }] }] } as FlowStep,
        message("nudge", "more"),
        week,
        last,
        end,
        added,
      );
    const put = { change: "added", step: "more", on: after("nudge") };
    const path = { change: "leads", step: "ask", path: 0 };
    const paths = (next: string, off: string) => flowChanges(was, on(next, off));
    expect(paths("week", "ask")).toEqual([put]);
    expect(paths("more", "ask")).toHaveLength(2);
    expect(paths("week", "more")).toEqual([put, { change: "fall_changed", fall: "ask.off" }]);
    // One that did not lead to what the step goes on to is told, though the step is put on no other.
    const only = flow(hello, days, { ...ask, paths: [{ ...nudged, next: "more" }] }, nudge, week, last, end, {
      ...added,
      next: "last",
    });
    expect(flowChanges(was, only)).toEqual([{ ...put, on: null }, path]);
  });

  it("is each path led to a message that stays where it was, and not that it moved", () => {
    const own = { when: [{ fact: "own_patch" as const }], next: "last" };
    const third = { when: [{ fact: "demo" as const }], next: "last" };
    const two = (next: string) =>
      flow(hello, days, { ...ask, paths: [nudged, { ...own, next }, { ...third, next }] }, nudge, week, last, end);
    expect(flowChanges(two("week"), two("nudge"))).toEqual([
      { change: "leads", step: "ask", path: 1 },
      { change: "leads", step: "ask", path: 2 },
    ]);
  });

  it("is where a step moved goes, where that is not what the way it was put on led to", () => {
    const now = flow(
      message("hello", "nudge"),
      message("nudge", "end"),
      days,
      { ...ask, otherwise: "week" },
      week,
      last,
      end,
    );
    const told = flowChanges(was, now);
    expect(told).toContainEqual({ change: "leads", step: "hello", path: null });
    expect(told).toContainEqual({ change: "leads", step: "nudge", path: null });
  });

  it("is a way led to a step that a path just added, or a step moved, leads to as well", () => {
    const own = { when: [{ fact: "own_patch" as const }], next: "more" };
    const both = { ...ask, paths: [nudged, own], otherwise: "more" };
    expect(flowChanges(was, flow(hello, days, both, nudge, week, last, end, message("more", "nudge")))).toEqual([
      { change: "added", step: "more", on: after("ask", 1) },
      { change: "path_added", step: "ask", path: 1 },
      { change: "leads", step: "ask", path: null },
    ]);
    const early = (next: string, if_past: string): FlowStep => ({
      id: "week",
      kind: "wait",
      until: { after: "visit", by: { days: 7 }, if_past },
      next,
    });
    const on = { ...ask, paths: [{ ...nudged, next: "last" }] };
    const now = [message("hello", "week"), early("days", "more"), days, on, message("nudge", "last"), last, end];
    expect(
      flowChanges(flow(hello, days, ask, nudge, early("last", "end"), last, end), flow(...now, message("more", "end"))),
    ).toEqual([
      { change: "added", step: "more", on: null },
      { change: "moved", step: "week", on: after("hello") },
      { change: "past", step: "week" },
    ]);
  });

  it("is where a step goes on to, though a fall-off leads to it as it did", () => {
    const gone = { id: "gone", happens: "demo_lost" as const, next: "nudge" };
    const before = { ...flow(message("hello", "last"), message("last", "nudge"), message("nudge", "end"), end) };
    const now = flow(
      message("hello", "nudge"),
      message("nudge", "more"),
      message("more", "end"),
      message("last", "end"),
      end,
    );
    const own = { id: "own", happens: "own_patch_marked" as const, next: "more" };
    expect(flowChanges({ ...before, falls: [gone] }, { ...now, falls: [gone, own] })).toEqual([
      { change: "added", step: "more", on: { fall: "own" } },
      { change: "leads", step: "hello", path: null },
      { change: "leads", step: "nudge", path: null },
      { change: "leads", step: "last", path: null },
      { change: "fall_added", fall: "own" },
    ]);
  });

  it("is a step put first on a path aside, and not that what leads to the path leads elsewhere", () => {
    const lost = (next: string, ...steps: FlowStep[]) => ({
      ...flow(...was.steps, ...steps),
      falls: [{ id: "gone", happens: "demo_lost" as const, next }],
      asides: [{ id: "lost", name: "Lost", next, falls: [] }],
    });
    expect(flowChanges(lost("last"), lost("more", message("more", "last")))).toEqual([
      { change: "added", step: "more", on: { aside: "lost" } },
    ]);
  });

  it("says which path a step was put on, of the several that lead one way", () => {
    const now = (paths: string, otherwise: string) =>
      flow(
        hello,
        days,
        { ...ask, paths: [{ ...nudged, next: paths }], otherwise },
        nudge,
        wait("week", 7, "more"),
        last,
        end,
      );
    const more = message("more", "last");
    const before = { ...now("last", "nudge"), steps: [...now("last", "nudge").steps, more] };
    const moved = (paths: string, otherwise: string) =>
      flowChanges(before, {
        ...before,
        steps: [
          hello,
          days,
          { ...ask, paths: [{ ...nudged, next: paths }], otherwise },
          nudge,
          wait("week", 7, "last"),
        ].concat([last, end, paths === "more" ? more : message("more", "nudge")]),
      });
    expect(moved("more", "nudge")).toEqual([{ change: "moved", step: "more", on: after("ask", 0) }]);
    expect(moved("last", "more")).toEqual([{ change: "moved", step: "more", on: after("ask") }]);
  });

  it("is where a wait sends those it is past for, where they alone skip a step added after it", () => {
    const early = (next: string, if_past?: string): FlowStep => ({
      id: "days",
      kind: "wait",
      until: { after: "visit", by: { days: 2 }, ...(if_past === undefined ? {} : { if_past }) },
      next,
    });
    const now = flow(hello, early("more", "nudge"), wait("more", 3, "nudge"), nudge, week, last, end);
    expect(flowChanges(flow(hello, early("gone"), message("gone", "nudge"), nudge, week, last, end), now)).toEqual(
      expect.arrayContaining([
        { change: "past", step: "days" },
        { change: "added", step: "more", on: after("days") },
      ]),
    );
  });

  it("is a fall-off put to watch another path, and not the one left where it was", () => {
    const booked = { id: "ask.booked", happens: "first_fit_booked" as const, next: "last" };
    const [off] = nudged.falls;
    const on = (falls: Fall[], whole: Fall[]) => ({
      ...flow(hello, days, { ...ask, paths: [{ ...nudged, falls }] }, nudge, week, last, end),
      falls: whole,
    });
    if (off === undefined) throw new Error("no fall-off");
    const [both, one] = [on([booked, off], []), on([off], [booked])];
    expect(flowChanges(both, one)).toEqual([{ change: "fall_changed", fall: "ask.booked" }]);
    expect(flowChanges(one, both)).toEqual([{ change: "fall_changed", fall: "ask.booked" }]);
    expect(flowChanges(both, on([off, booked], []))).toHaveLength(2);
  });

  it("is a path aside that came or went while its steps stay, and any words a step has besides", () => {
    const lost = { ...was, asides: [{ id: "lost", name: "Lost", next: "last", falls: [] }] };
    expect(flowChanges(was, lost)).toEqual([{ change: "aside_leads", aside: "lost" }]);
    expect(flowChanges(lost, was)).toEqual([{ change: "aside_leads", aside: "lost" }]);
    const said = flow(hello, days, ask, { ...nudge, template: "other_v1" }, week, last, end);
    expect(flowChanges(was, said)).toEqual([{ change: "call", step: "nudge" }]);
  });

  it("is a fall-off sent elsewhere, taken out, or left with nowhere to go", () => {
    const falls = (next: string) => [{ ...nudged, falls: [{ ...nudged.falls[0], next }] }] as (typeof nudged)[];
    const fallen = (paths: (typeof nudged)[]) => flow(hello, days, { ...ask, paths }, nudge, week, last, end);
    expect(flowChanges(was, fallen(falls("last")))).toEqual([{ change: "fall_changed", fall: "ask.off" }]);
    expect(flowChanges(was, fallen(falls("gone")))).toEqual([{ change: "fall_changed", fall: "ask.off" }]);
    expect(flowChanges(was, fallen([{ ...nudged, falls: [] }]))).toEqual([{ change: "fall_removed", fall: "ask.off" }]);
    expect(flowChanges(fallen([{ ...nudged, falls: [] }]), was)).toEqual([{ change: "fall_added", fall: "ask.off" }]);
  });
});
