// The tree the canvas and a phone's list draw of the flows the migrations bring (apps/ops/src/flows/flow-tree.ts).

import { describe, expect, it } from "vitest";
import { removed } from "../../../../apps/ops/src/flows/flow-edit.ts";
import {
  allPaths,
  dropOf,
  foldable,
  foldedAtFirst,
  isLost,
  pathsAround,
  placeOf,
  stepsIn,
  stopsHere,
  treeOf,
  type Drop,
  type FlowTree,
  type Path,
  type TreeNode,
} from "../../../../apps/ops/src/flows/flow-tree.ts";
import { askWords, type FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { FLOW_READS as FLOWS, flowRead } from "./flow-reads.ts";

const drops = ({ falls, asides, steps }: FlowTree) => [
  ...falls,
  ...allPaths({ steps, falls, asides }).flatMap((path) => path.falls),
];
/** Every step drawn, wherever it is. */
const drawnIn = (tree: FlowTree): string[] =>
  [
    ...stepsIn(tree.steps),
    ...tree.asides.flatMap((aside) => stepsIn(aside.steps)),
    ...drops(tree).flatMap((drop) => stepsIn(drop.steps ?? [])),
  ].map(({ id }) => id);

/** A run of steps as one line each, its paths indented under it. */
const lines = (nodes: readonly TreeNode[], indent = ""): string[] =>
  nodes.flatMap((node) => {
    if (node.kind === "jump") return [`${indent}to ${node.id}`];
    if (node.kind === "end") return [`${indent}${node.words}`];
    return [
      `${indent}${node.id}`,
      ...node.paths.flatMap((path) => [`${indent}  [${path.label}]`, ...lines(path.steps, `${indent}    `)]),
    ];
  });

describe("the tree of a flow", () => {
  it.each(FLOWS.map((flow) => [flow.id, flow] as const))("draws every step of %s once", (_, flow) => {
    const steps = flow.definition.steps.filter(({ kind }) => kind !== "end").map(({ id }) => id);
    expect(drawnIn(treeOf(flow)).sort()).toEqual(steps.sort());
  });

  it("labels every path in words of its own", () => {
    for (const flow of FLOWS) {
      const labels = allPaths(treeOf(flow)).map(({ label }: Path) => label);
      for (const label of labels) expect(label, flow.id).not.toMatch(/_|undefined|^$/);
    }
  });

  it("brings the paths of a branch back together where they meet", () => {
    const tree = treeOf(flowRead("after"));
    expect(lines(tree.steps)).toMatchInlineSnapshot(`
      [
        "few_hours",
        "may_follow",
        "  [A fit was booked]",
        "  [Everyone else]",
        "    follow_up",
        "two_days",
        "going_ahead",
        "  [They wear their own hair patch]",
        "    week_own",
        "  [A fit is booked or a hair patch is on order]",
        "    week_booked",
        "  [WhatsApp about launches not given]",
        "    week_none",
        "  [Everyone else]",
        "    nudge",
        "    week",
        "still_going_ahead",
        "  [They wear their own hair patch]",
        "    day_own",
        "    End",
        "  [A fit is booked or a hair patch is on order]",
        "    day_booked",
        "    End",
        "  [WhatsApp about launches not given]",
        "    day_none",
        "    End",
        "  [Everyone else]",
        "    last_nudge",
        "    End",
      ]
    `);
    expect(stopsHere(tree.steps)).toBe(true);
    expect(tree.asides.map(({ label, steps }) => [label, lines(steps)])).toMatchInlineSnapshot(`
      [
        [
          "Lost",
          [
            "lost_wait",
            "End",
          ],
        ],
      ]
    `);
  });

  it("keeps from a launch only who didn’t ask or said no, on the Waitlist flow", () => {
    const labels = (nodes: readonly TreeNode[]): string[] =>
      nodes.flatMap((node) =>
        node.kind === "step" ? node.paths.flatMap((path) => [`${node.id}: ${path.label}`, ...labels(path.steps)]) : [],
      );
    const flow = flowRead("waitlist");
    expect(labels(treeOf(flow).steps).filter((line) => !line.startsWith("what: "))).toEqual([
      "asked: Didn’t ask to be told or said no to launches",
      "asked: Asked to be told",
      "told: Already told it opened",
      "told: Gave a city, no pincode",
      "city_agreed: Yes",
      "city_agreed: No",
      "told: Didn’t ask to be told or said no to launches",
      "told: Asked to be told",
    ]);
    expect(["asked", "told", "city_agreed"].map((id) => askWords(flow, id))).toEqual([
      "Asked to be told?",
      "May we tell them?",
      "Takes our messages?",
    ]);
  });

  it("parts a flow by what started it, in the order of its starts", () => {
    const [first] = treeOf(flowRead("day")).steps;
    expect(first?.kind === "step" && first.paths.map(({ label }) => label)).toMatchInlineSnapshot(`
      [
        "A visit is booked or moved",
        "The technician sets off",
        "The technician is at the gate",
        "The technician is running late",
        "The technician arrives",
      ]
    `);
  });

  it("folds the paths that split again where a flow is wide, and none where it is not", () => {
    const folded = FLOWS.map((flow) => {
      const { steps } = treeOf(flow);
      return [flow.id, foldable(steps).length, [...foldedAtFirst(steps)]];
    });
    expect(folded).toMatchInlineSnapshot(`
      [
        [
          "account",
          1,
          [],
        ],
        [
          "after",
          0,
          [],
        ],
        [
          "booking",
          1,
          [],
        ],
        [
          "code",
          0,
          [],
        ],
        [
          "credits",
          1,
          [],
        ],
        [
          "day",
          3,
          [
            "what:3",
            "demo_soon:0",
          ],
        ],
        [
          "fit",
          0,
          [],
        ],
        [
          "moves",
          6,
          [
            "what:1",
            "what:2",
            "what:3",
            "what:4",
          ],
        ],
        [
          "next",
          1,
          [],
        ],
        [
          "own",
          2,
          [
            "may_welcome:1",
          ],
        ],
        [
          "payments",
          6,
          [
            "what:else",
            "what:0",
            "what:1",
            "what:3",
          ],
        ],
        [
          "recall",
          0,
          [],
        ],
        [
          "referrals",
          5,
          [
            "allowed:0",
            "told_no:else",
          ],
        ],
        [
          "service",
          0,
          [],
        ],
        [
          "site",
          0,
          [],
        ],
        [
          "tryon",
          0,
          [],
        ],
        [
          "waitlist",
          3,
          [
            "what:0",
          ],
        ],
      ]
    `);
  });

  it("goes no further where a row is broken", () => {
    const flow = flowRead("recall");
    const steps = flow.definition.steps.map((step) => (step.kind === "message" ? { ...step, next: "gone" } : step));
    expect(lines(treeOf({ ...flow, definition: { ...flow.definition, steps } }).steps).at(-1)).toBe("Nowhere");
  });
});

describe("where a fall-off goes", () => {
  const after = flowRead("after");
  const bookedIn = (flow: FlowRead): Drop => {
    const found = dropOf(treeOf(flow), "may_follow.booked");
    if (found === null) throw new Error("no such fall-off");
    return found.drop;
  };

  it("is a step to go to, while the flow has it", () => {
    const drop = bookedIn(after);
    expect(placeOf(after, drop)).toBe("two_days");
    expect(isLost(after, drop)).toBe(false);
  });

  it("is nowhere once that step is taken out, with no steps of its own", () => {
    const led = { ...after, definition: removed(after.definition, "two_days") };
    const drop = bookedIn(led);
    expect(drop.steps).toBeNull();
    expect(placeOf(led, drop)).toBeNull();
    expect(isLost(led, drop)).toBe(true);
  });
});

describe("the paths around a step", () => {
  it.each(FLOWS.map((flow) => [flow.id, flow] as const))("opens the way to every step of %s", (_, flow) => {
    const tree = treeOf(flow);
    const paths = allPaths(tree);
    for (const path of paths) {
      for (const { id } of stepsIn(path.steps)) expect(pathsAround(tree, id)).toContain(path.id);
    }
    // A step on no path is hidden by none.
    const [first] = flow.definition.steps;
    expect(pathsAround(tree, first?.id ?? "")).toEqual([]);
  });

  it("does not count a path that only goes to the step", () => {
    const jump = { kind: "jump", id: "later" } as const;
    const path: Path = { id: "which:0", label: "Yes", to: "later", steps: [jump], falls: [] };
    const step = { kind: "step", id: "which", step: { id: "which" }, paths: [path] } as unknown as TreeNode;
    expect(pathsAround({ steps: [step], falls: [], asides: [] }, "later")).toEqual([]);
  });
});
