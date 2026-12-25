// Which version of a flow its page draws (apps/ops/src/flows/flow-view.ts).

import { describe, expect, it } from "vitest";
import { viewOf, type Flow } from "../../../../apps/ops/src/flows/flow-view.ts";
import { askWords } from "../../../../apps/ops/src/flows/step-words.ts";
import type { Ask } from "../../../../src/policy/flow-asks.ts";
import { CALL_KINDS, flowRead } from "./flow-reads.ts";

const { definition } = flowRead("after");
const version = (number: number, steps: number) => ({
  version: number,
  published_at: number === 3 ? null : "2026-12-09T13:10:00.000Z",
  published_by: null,
  definition: { ...definition, steps: definition.steps.slice(0, steps) },
  problems: [] as string[],
  swapped: [],
});
const flowWith = (inForce: number | null, versions: ReturnType<typeof version>[]): Flow =>
  ({ id: "after", problems: [], links: [], version: inForce, versions, call_kinds: [] }) as unknown as Flow;
const drawn = (flow: Flow, shown: "draft" | "live") => viewOf(flow, shown)?.definition.steps.length;

it("draws the draft or the version in force, as asked", () => {
  const flow = flowWith(2, [version(3, 3), version(2, 2)]);
  expect([drawn(flow, "draft"), drawn(flow, "live")]).toEqual([3, 2]);
});

it("draws the version in force where there is no draft, and the draft where nothing is in force", () => {
  expect(drawn(flowWith(2, [version(2, 2)]), "draft")).toBe(2);
  expect(drawn(flowWith(null, [version(3, 3)]), "live")).toBe(3);
});

it("says a draft is out of order by its waits alone, and the version in force by anything wrong with it", () => {
  const nowhere = { ...version(3, 3), problems: ["order leads to nowhere, which is missing"] };
  const swapped = { ...nowhere, swapped: [{ step: "wait_2", before: "wait_1" }] } as unknown as typeof nowhere;
  const isOutOfOrder = (flow: Flow, shown: "draft" | "live") => viewOf(flow, shown)?.isOutOfOrder;
  expect(isOutOfOrder(flowWith(2, [nowhere, version(2, 2)]), "draft")).toBe(false);
  expect(isOutOfOrder(flowWith(2, [swapped, version(2, 2)]), "draft")).toBe(true);
  expect(isOutOfOrder(flowWith(2, [swapped, version(2, 2)]), "live")).toBe(false);
  expect(isOutOfOrder(flowWith(2, [{ ...version(2, 2), problems: nowhere.problems }]), "draft")).toBe(true);
  const unread = { ...flowWith(2, [version(2, 2)]), problems: ["its locks cannot be read"] };
  expect(isOutOfOrder(unread, "draft")).toBe(true);
});

const { steps } = definition;
const branch = steps.find((step) => step.kind === "branch");

it("marks each part the draft changes where it still stands, and nothing on the version in force", () => {
  if (branch === undefined) throw new Error("After the demo has lost its branch");
  const changes = [
    { change: "off", step: "message_1" },
    { change: "removed", step: "gone" },
    { change: "leads", step: null, path: null },
    { change: "leads", step: "wait_1", path: null },
    { change: "leads", step: branch.id, path: null },
    { change: "path_asks", step: branch.id, path: 1 },
    { change: "path_removed", step: "branch_2", path: 0 },
    { change: "fall_changed", fall: "fall_1" },
    { change: "fall_removed", fall: "fall_2" },
  ];
  const flow = {
    ...flowWith(2, [version(3, steps.length), version(2, 2)]),
    draft_state: { changes },
  } as unknown as Flow;
  expect([...(viewOf(flow, "draft")?.changed ?? [])]).toEqual([
    "message_1",
    "wait_1",
    `path:${branch.id}:else`,
    `path:${branch.id}:1`,
    "branch_2",
    "fall:fall_1",
  ]);
  expect(viewOf(flow, "live")?.changed.size).toBe(0);
});

describe("a call's kind in the flow drawn", () => {
  const of = (call_kind: string, finds: readonly Ask[]) => {
    const steps = [
      { id: "ring", kind: "call", call_kind, asks: finds, next: "asked", if_none: "end" },
      {
        ...{ id: "asked", kind: "branch", otherwise: "end" },
        paths: [{ when: [{ step: "ring", answer: "wants_demo", is: true }], next: "end" }],
      },
      { id: "end", kind: "end", outcome: "done" },
    ];
    const drawn = { ...version(2, 0), definition: { ...definition, steps } } as unknown as ReturnType<typeof version>;
    return { ...flowWith(2, [drawn]), call_kinds: CALL_KINDS };
  };
  const [demo] = CALL_KINDS;

  it("brings what it finds out now, for a branch to ask", () => {
    const view = viewOf(of("demo", demo?.finds.slice(0, 1) ?? []), "live");
    expect(view?.definition.steps[0]).toMatchObject({ asks: demo?.finds });
    expect(view?.lost).toEqual([]);
  });

  it("leaves a branch asking what it does not find out, still called what it was", () => {
    const view = viewOf(of("service", []), "live");
    if (view === null) throw new Error("not drawn");
    expect(view.lost).toMatchObject([{ step: "asked", call: "ring", answer: "wants_demo" }]);
    expect(askWords(view, "asked")).toBe("Wants a demo?");
  });
});
