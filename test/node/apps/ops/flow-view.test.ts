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
  problems: [],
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
