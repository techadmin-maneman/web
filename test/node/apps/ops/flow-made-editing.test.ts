// What ops may change on the page of a flow of their own, before its first publish and after (apps/ops/src/flows/).

import { describe, expect, it } from "vitest";
import { addsIn, asksOf, changesAt, countsAt } from "../../../../apps/ops/src/flows/adding.ts";
import { editingOf } from "../../../../apps/ops/src/flows/editing.ts";
import { treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import { FlowDefinition } from "../../../../src/policy/flows.ts";

const empty = (...events: string[]): FlowDefinition =>
  FlowDefinition.parse({
    starts: events.map((event) => ({ event, often: "once_a_person" })),
    only_for: [],
    leaves: [],
    steps: [{ id: "end", kind: "end", outcome: "done" }],
  });
const read = (definition: FlowDefinition) => ({
  id: "second_look",
  made: true,
  definition,
  links: [],
  reminder_hour: 18,
  call_hours: { opens: 540, closes: 1260 },
});
const version = (definition: FlowDefinition | null, more: object) => ({
  version: 1,
  definition,
  published_at: null,
  published_by: null,
  problems: [],
  swapped: [],
  ...more,
});
const send = () => Promise.resolve({ ok: true, body: null } as const);
const DEMO = empty("demo_done");
const flow = { made: true, mark: "m", locked: false, step_locks: {}, version: null };

describe("a flow ops made", () => {
  it("is changed before its first publish, what starts it and whom it is for too", () => {
    const editing = editingOf({ ...flow, versions: [version(DEMO, {})] }, DEMO, send);
    expect(editing?.allows(empty("demo_done", "fit_done"))).toBe(true);
    expect(editing?.allows({ ...DEMO, only_for: ["lead"] })).toBe(true);
    expect(editing?.allows(DEMO)).toBe(false);
    expect(editing?.allows({ ...DEMO, leaves: ["paid"] })).toBe(false);
  });

  it("is changed after it, with no version a release brought, and not where the one in force cannot be read", () => {
    const published = { published_at: "2026-12-01T00:00:00Z", published_by: "asha@example.com" };
    const standing = { ...flow, version: 1 };
    const edited = empty("fit_done");
    expect(editingOf({ ...standing, versions: [version(DEMO, published)] }, DEMO, send)?.allows(edited)).toBe(true);
    expect(editingOf({ ...standing, versions: [version(null, published)] }, DEMO, send)).toBeNull();
  });

  it("takes a message, a call, a wait, a branch and a fall-off where it is still empty", () => {
    const page = read(DEMO);
    const editing = editingOf({ ...flow, versions: [version(DEMO, {})] }, DEMO, send);
    if (editing === null) throw new Error("nobody may change it");
    const adds = addsIn({ flow: page, tree: treeOf(page), editing });
    expect(adds.get("start")).toEqual(expect.arrayContaining(["message", "call", "wait", "branch"]));
    expect(asksOf(page, "start")).toContainEqual({ fact: "fit_booked" });
    expect(changesAt(page, "flow").length).toBeGreaterThan(0);
  });

  it("counts a wait from its start, and from a day only where every start brings it", () => {
    const start = { side: "after", moment: "trigger" };
    const visit = [
      { side: "before", moment: "visit" },
      { side: "after", moment: "visit" },
    ];
    expect(countsAt(read(DEMO), "start")).toEqual([start, ...visit]);
    expect(countsAt(read(empty("number_left")), "start")).toEqual([start]);
    expect(countsAt(read(empty("demo_done", "number_left")), "start")).toEqual([start]);
  });
});
