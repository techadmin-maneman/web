// Which version of a flow its page draws (apps/ops/src/flows/flow-view.ts).

import { expect, it } from "vitest";
import { viewOf, type Flow } from "../../../../apps/ops/src/flows/flow-view.ts";
import { flowRead } from "./flow-reads.ts";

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
  ({ id: "after", problems: [], links: [], version: inForce, versions }) as unknown as Flow;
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
