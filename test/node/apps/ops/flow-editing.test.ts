// The rows of a step's drawer that ops change (apps/ops/src/flows/): what each may be changed to, and what is said
// before a step goes.

import { describe, expect, it } from "vitest";
import { placesIn, removingWords } from "../../../../apps/ops/src/flows/drawer-words.ts";
import { asksFor, keyOf } from "../../../../apps/ops/src/flows/conditions.ts";
import { editingOf } from "../../../../apps/ops/src/flows/editing.ts";
import { latesOf, messageGoes, removed, waitOf } from "../../../../apps/ops/src/flows/flow-edit.ts";
import { treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import { openingAt } from "../../../../apps/ops/src/flows/flow-ways.ts";
import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { countsFrom, lengthSet } from "../../../../apps/ops/src/flows/wait-length.ts";
import type { FlowDefinition, FlowStep, StepLocks } from "../../../../src/policy/flows.ts";
import { CALL_KINDS, FLOW_READS, flowRead } from "./flow-reads.ts";

const AFTER = flowRead("after");

function waitIn(flow: FlowRead, id: string): Extract<FlowStep, { kind: "wait" }> {
  const step = flow.definition.steps.find((each) => each.id === id);
  if (step?.kind !== "wait") throw new Error(`no wait ${id}`);
  return step;
}

const versionOf = ({ definition }: FlowRead, version: number, more: object) => ({
  version,
  definition,
  published_at: "2026-12-01T00:00:00Z",
  published_by: null,
  problems: [],
  swapped: [],
  ...more,
});
const send = () => Promise.resolve({ ok: true, body: null } as const);
const editing = (flow: FlowRead, more: { locked?: boolean; step_locks?: StepLocks | null } = {}) =>
  editingOf(
    { made: false, mark: "m", locked: false, step_locks: {}, version: 1, versions: [versionOf(flow, 1, {})], ...more },
    flow.definition,
    send,
  );

describe("what may be changed", () => {
  const later = messageGoes(AFTER.definition, "follow_up", "any_time");

  it("offers an edit that changes something, and none that changes nothing", () => {
    expect(editing(AFTER)?.allows(later)).toBe(true);
    expect(editing(AFTER)?.allows(AFTER.definition)).toBe(false);
    expect(editing(AFTER)?.allows(null)).toBe(false);
  });

  it("offers none of a locked step, and nothing where the flow or its locks shut it", () => {
    expect(editing(AFTER, { step_locks: { follow_up: "place" } })?.allows(later)).toBe(false);
    expect(editing(AFTER, { locked: true })).toBeNull();
    expect(editing(AFTER, { step_locks: null })).toBeNull();
  });

  it("offers no message at once after a wait in days, and sends one from 6 pm once its wait is in them", async () => {
    expect(editing(AFTER)?.allows(messageGoes(AFTER.definition, "nudge", "any_time"))).toBe(false);
    const sent: FlowDefinition[] = [];
    const ours = { ...AFTER, definition: later };
    const flow = { made: false, mark: "m", locked: false, step_locks: {}, version: 1 };
    const versions = [versionOf(ours, 2, { published_at: null }), versionOf(AFTER, 1, {})];
    const page = editingOf({ ...flow, versions }, later, (_, now) => {
      sent.push(now);
      return send();
    });
    const inDays = waitOf(ours, AFTER.definition, "few_hours", { unit: "days", many: 1 });
    const still = waitOf(ours, AFTER.definition, "few_hours", { unit: "hours", many: 5 });
    expect([page?.allows(inDays), page?.allows(still)]).toEqual([true, true]);
    await page?.keep(inDays);
    await page?.send(inDays);
    await page?.keep(still);
    const goes = sent.map(({ steps }) =>
      steps.flatMap((step) => (step.id === "follow_up" && "goes" in step ? step.goes : [])),
    );
    expect(goes).toEqual([["from_reminder_hour"], ["from_reminder_hour"], ["any_time"]]);
  });

  it("offers other edits of a draft that holds a call's new words, and no other words for it", () => {
    const calling = (flow: FlowDefinition, en: string): FlowDefinition => ({
      ...flow,
      steps: [
        ...flow.steps,
        {
          id: "ring",
          kind: "call",
          script: { en, hi: "नमस्ते, क्या अभी बात हो सकती है?" },
          asks: [],
          tries: 2,
          hours_apart: 2,
          hours: { from: 10, to: 19 },
          longest: { days: 1 },
          if_none: "nudge",
          next: "nudge",
        },
      ],
    });
    const was = { ...AFTER, definition: calling(AFTER.definition, "Hello, is now a good time?") };
    const drafted = calling(AFTER.definition, "Hello, a word?");
    const versions = [versionOf({ ...AFTER, definition: drafted }, 2, { published_at: null }), versionOf(was, 1, {})];
    const page = editingOf(
      { made: false, mark: "m", locked: false, step_locks: {}, version: 1, versions },
      drafted,
      send,
    );
    expect(page?.allows(messageGoes(drafted, "follow_up", "any_time"))).toBe(true);
    expect(page?.allows(calling(later, "Hello, two words?"))).toBe(false);
  });

  it("takes what a release brought from the newest version nobody published by hand", () => {
    const ours = { ...AFTER, definition: later };
    const versions = [
      versionOf(ours, 3, { published_at: null }),
      versionOf(ours, 2, { published_by: "asha@example.com" }),
      versionOf(AFTER, 1, {}),
    ];
    const flow = { made: false, mark: "m", locked: false, step_locks: {}, version: 2, versions };
    expect(editingOf(flow, later, send)?.release).toEqual(AFTER.definition);
  });
});

describe("what a branch may ask", () => {
  const branch = AFTER.definition.steps.find((step) => step.kind === "branch" && step.id === "which");
  const nudge = AFTER.definition.steps.find((step) => step.kind === "branch" && step.paths.length > 1) ?? branch;
  if (nudge?.kind !== "branch") throw new Error("no branch of several paths");
  const taken = nudge.paths.flatMap(({ when }) => when.map(keyOf));

  it("offers a new path only what none of the others asks", () => {
    const offered = asksFor(AFTER, nudge, -1).map(keyOf);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.filter((key) => taken.includes(key))).toEqual([]);
  });

  it("offers a path what it asks already, and nothing the flow cannot tell", () => {
    const [first] = nudge.paths;
    const offered = asksFor(AFTER, nudge, 0).map(keyOf);
    expect(offered).toEqual(expect.arrayContaining(first?.when.map(keyOf) ?? []));
    expect(offered).not.toContain(keyOf({ fact: "review_asked" }));
  });
});

describe("a wait's length", () => {
  const [first] = AFTER.definition.steps.filter((step) => step.kind === "wait" && !("events" in step.until));
  const wait = waitIn(AFTER, first?.id ?? "");
  const draft = { many: "5", unit: "days", from: String(countsFrom(AFTER, wait).at) } as const;

  it("is set to what is typed", () => {
    const now = lengthSet(AFTER, AFTER.definition, wait, draft);
    if (typeof now === "string") throw new Error(now);
    const { until } = waitIn({ ...AFTER, definition: now }, wait.id);
    expect("by" in until ? until.by : null).toEqual({ days: 5 });
  });

  it.each(["", "2.5", "-1", "366", "soon"])("refuses %j", (many) => {
    expect(lengthSet(AFTER, AFTER.definition, wait, { ...draft, many })).toBe("Enter a whole number from 0 to 365.");
  });

  it("offers what each wait counts from now", () => {
    for (const flow of FLOW_READS) {
      for (const step of flow.definition.steps) {
        if (step.kind !== "wait" || "events" in step.until) continue;
        const { all, at } = countsFrom(flow, step);
        const now = "before" in step.until ? step.until.before : step.until.after;
        expect(all[at]?.moment, `${flow.id}.${step.id}`).toEqual(now);
      }
    }
  });
});

describe("a step's place, and how late it may go", () => {
  it("names each place once, and each path and fall-off by one the flow has", () => {
    for (const flow of FLOW_READS) {
      const places = placesIn(flow, treeOf(flow)).map(([place]) => place);
      expect(new Set(places).size, flow.id).toBe(places.length);
      for (const place of places.filter((each) => each.includes(":"))) {
        expect(openingAt(flow, place), `${flow.id} ${place}`).not.toBeNull();
      }
    }
  });

  it("offers each message the lateness it has", () => {
    for (const flow of FLOW_READS) {
      for (const step of flow.definition.steps) {
        if (step.kind !== "message" || typeof step.late !== "string") continue;
        expect(latesOf(flow.definition, step.id), `${flow.id}.${step.id}`).toContain(step.late);
      }
    }
  });
});

describe("a step taken out", () => {
  const says = (id: string) => removingWords(AFTER.definition, removed(AFTER.definition, id), id);

  it("says who still gets a message, and that anything else stays live", () => {
    expect(says("nudge")).toBe("Clients still get it until you publish.");
  });
  it("says how many steps go with a branch", () => {
    const branch = AFTER.definition.steps.find(
      ({ id, kind }) =>
        kind === "branch" && removed(AFTER.definition, id).steps.length < AFTER.definition.steps.length - 1,
    );
    expect(says(branch?.id ?? "")).toMatch(/^\d+ more steps? goe?s? with it\. All stay live until you publish\.$/);
  });
});

describe("a branch that asks what its call no longer finds out", () => {
  type Paths = Extract<FlowStep, { kind: "branch" }>["paths"];
  const [first] = AFTER.definition.steps;
  if (first === undefined) throw new Error("After the demo has no steps");
  const lost: Paths[number] = { when: [{ step: "ring", answer: "wants_demo", is: true }], next: first.id };
  const day: Paths[number] = { when: [{ step: "ring", answer: "day", known: true }], next: first.id };
  const of = (call_kind: string, paths: Paths): FlowDefinition => ({
    ...AFTER.definition,
    steps: [
      {
        ...{ id: "ring", kind: "call", call_kind, script: { en: "Hello", hi: "नमस्ते" }, tries: 2, hours_apart: 2 },
        asks: [...(CALL_KINDS.find(({ id }) => id === call_kind)?.finds ?? [])],
        ...{ hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: first.id, next: "asked" },
      },
      { id: "asked", kind: "branch", paths, otherwise: first.id },
      ...AFTER.definition.steps,
    ],
  });
  const live = { ...AFTER, definition: of("demo", [lost, day]) };
  const draft = editingOf(
    { made: false, mark: "m", locked: false, step_locks: {}, version: 1, versions: [versionOf(live, 1, {})] },
    of("service", [lost, day]),
    send,
  );

  it("is put right a path at a time, or both at once", () => {
    expect(draft?.allows(of("service", [day]))).toBe(true);
    expect(draft?.allows(of("service", [lost]))).toBe(true);
  });

  it("is given nothing else its call does not find out", () => {
    const holds: Paths[number] = { when: [{ step: "ring", answer: "holds", is: "Time" }], next: first.id };
    expect(draft?.allows(of("service", [holds, day]))).toBe(false);
  });
});
