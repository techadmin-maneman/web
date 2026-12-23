// Nothing the page can change of a flow goes unlisted (src/policy/flow-diff.ts): each of its edits alone, and one after
// another, with every difference between the two versions held to a change that tells of it. What may differ is worked
// out here again, from the two texts and the list alone.

import { describe, expect, it } from "vitest";
import * as edit from "../../../../apps/ops/src/flows/flow-edit.ts";
import { allPaths, treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import { fallMoved, watchable } from "../../../../apps/ops/src/flows/flow-ways.ts";
import { changesAt, countsAt, goesAt } from "../../../../apps/ops/src/flows/adding.ts";
import { placesIn } from "../../../../apps/ops/src/flows/drawer-words.ts";
import type { FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { flowChanges, type FlowChange } from "../../../../src/policy/flow-diff.ts";
import { textOf } from "../../../../src/policy/flow-edits.ts";
import { fallsOf, type Fall, type FlowDefinition, type FlowStep } from "../../../../src/policy/flows.ts";
import { FLOW_READS } from "./flow-reads.ts";

type Edit = readonly [name: string, make: () => FlowDefinition | null];

const PASTS = ["on", "skip", "end"] as const;
const LATES = ["any", "same_day", "until_next_wait", "until_moment"] as const;

/** Every edit the page has a control for, each with one or two of the values it takes. */
function editsOf(flow: FlowRead): Edit[] {
  const { definition: now, id: flowId } = flow;
  const tree = treeOf(flow);
  const places = placesIn(flow, tree).map(([place]) => place);
  const ends = now.steps.filter(({ kind }) => kind === "end").map(({ id }) => id);
  const ids = { fall: edit.freshId("fall", [now]), end: edit.freshId("end", [now]) };
  const [wait, branch] = [edit.freshId("wait", [now]), edit.freshId("branch", [now])];
  const asks = { fact: "fit_booked" as const };
  const typed = { unit: "days" as const, many: 9 };

  const ofStep = (step: FlowStep): Edit[] => {
    const { id } = step;
    if (step.kind === "end") return [];
    const place: Edit[] = [
      [`${id} removed`, () => edit.removed(now, id)],
      ...places.map((to): Edit => [`${id} moved to ${to}`, () => edit.moved(flow, id, to)]),
    ];
    if (step.kind === "wait")
      return [
        ...place,
        [`${id} longer`, () => edit.waitOf(flow, now, id, typed)],
        ...PASTS.map((past): Edit => [`${id} past ${past}`, () => edit.waitPast(now, id, past)]),
      ];
    if (step.kind === "branch")
      return [
        ...place,
        [`${id} path added`, () => edit.pathAdded(flow, id, { when: [asks], to: edit.ON })],
        ...step.paths.flatMap((_, at): Edit[] => [
          [`${id} ${String(at)} asks`, () => edit.pathAsks(now, id, at, [asks])],
          [`${id} ${String(at)} gone`, () => (step.paths.length > 1 ? edit.pathRemoved(now, id, at) : null)],
          [`${id} ${String(at)} later`, () => (at + 1 < step.paths.length ? edit.pathMoved(now, id, at, 1) : null)],
        ]),
      ];
    const turned: Edit = [`${id} on or off`, () => edit.switched(now, id, step.off === true)];
    if (step.kind === "call") return [...place, turned];
    const goes = step.goes === "any_time" ? "from_reminder_hour" : "any_time";
    return [
      ...place,
      turned,
      [`${id} goes`, () => edit.messageGoes(now, id, goes)],
      ...LATES.map((late): Edit => [`${id} late ${late}`, () => edit.messageLate(now, id, late)]),
    ];
  };

  const atPlace = (place: string): Edit[] => [
    ...countsAt(flow, place)
      .slice(0, 1)
      .flatMap((counted) =>
        PASTS.map((past): Edit => [
          `wait at ${place} past ${past}`,
          () => edit.waitAdded(flow, place, { id: wait, counted, past, ...typed }),
        ]),
      ),
    ...[edit.ON, ...ends.slice(0, 1)].map((to): Edit => [
      `branch at ${place} to ${to}`,
      () => edit.branchAdded(flow, place, { id: branch, paths: [{ when: [asks], to }], otherwise: edit.ON }),
    ]),
    [`end at ${place}`, () => edit.endedAt(flow, place, ids.end)],
  ];

  const parts = watchable(now);
  const ofPart = (at: string): Edit[] =>
    changesAt(flow, at)
      .slice(0, 1)
      .flatMap((happens) =>
        goesAt(flow, at).map((to): Edit => [
          `fall at ${at} to ${to}`,
          () => edit.fallAdded(now, { at, happens, to }, ids),
        ]),
      );
  const ofFall = (fall: Fall): Edit[] => [
    [`${fall.id} removed`, () => edit.fallRemoved(now, fall.id)],
    ...parts.map((to): Edit => [`${fall.id} watches ${to}`, () => fallMoved(now, fall.id, to)]),
    ...[edit.OWN, ...now.steps.map(({ id }) => id)].map((to): Edit => [
      `${fall.id} to ${to}`,
      () => edit.fallChanged(now, fall.id, { at: "", happens: fall.happens, to }, ids.end),
    ]),
    ...changesAt({ ...flow, id: flowId }, "flow")
      .slice(0, 1)
      .map((happens): Edit => [
        `${fall.id} on ${happens}`,
        () => edit.fallChanged(now, fall.id, { at: "", happens, to: "next" in fall ? fall.next : edit.BACK }, ids.end),
      ]),
  ];

  return [
    ...now.steps.flatMap(ofStep),
    ...places.flatMap(atPlace),
    ...allPaths(tree).flatMap((path) =>
      [edit.ON, ...now.steps.map(({ id }) => id)].map((to): Edit => [
        `path ${path.id} then ${to}`,
        () => edit.pathThen(flow, path, to),
      ]),
    ),
    ...(now.asides ?? []).map(({ id }): Edit => [`${id} named`, () => edit.asideNamed(now, `aside:${id}`, "Away")]),
    ...parts.flatMap(ofPart),
    ...fallsOf(now).flatMap(ofFall),
  ];
}

// ————— What differs, and what of it no change tells —————

/** Where a step sends whom it is too late for, or has nothing for; undefined where it says nothing of them. */
function pastOf(step: FlowStep): string | undefined {
  if (step.kind === "call") return step.if_none;
  if (step.kind !== "wait") return undefined;
  return ("events" in step.until ? step.until.if_none : step.until.if_past) ?? undefined;
}

/** A step without where it leads. */
function restOf(step: FlowStep): object {
  if (step.kind === "branch") return {};
  if (step.kind === "end") return { outcome: step.outcome };
  if (step.kind === "call") return { ...step, next: "", if_none: "" };
  if (step.kind === "message") return { ...step, next: "" };
  return { ...step, next: "", until: { ...step.until, if_none: "", if_past: "" } };
}

interface Watching {
  readonly fall: Fall;
  /** The flow, a path aside, or a branch and what its path asks. */
  readonly on: string;
  readonly of: { readonly branch?: string; readonly at?: number; readonly aside?: string };
}

function watchingIn({ steps, falls = [], asides = [] }: FlowDefinition): Map<string, Watching> {
  const all = [
    ...falls.map((fall): Watching => ({ fall, on: "flow", of: {} })),
    ...asides.flatMap(({ id, falls: its }) =>
      its.map((fall): Watching => ({ fall, on: `aside ${id}`, of: { aside: id } })),
    ),
    ...steps.flatMap((step) => {
      if (step.kind !== "branch") return [];
      const { id: branch } = step;
      return [
        ...step.paths.flatMap(({ when, falls: its = [] }, at) =>
          its.map((fall): Watching => ({ fall, on: `${branch} ${textOf(when)}`, of: { branch, at } })),
        ),
        ...(step.else_falls ?? []).map((fall): Watching => ({ fall, on: `${branch} else`, of: { branch } })),
      ];
    }),
  ];
  return new Map(all.map((each) => [each.fall.id, each]));
}

/** What of two versions differs with no change that says so. */
function unlisted(was: FlowDefinition, now: FlowDefinition, changes: readonly FlowChange[]): string[] {
  const has = (change: FlowChange["change"], on: Partial<Record<"step" | "path" | "fall" | "aside", unknown>> = {}) =>
    changes.some(
      (each) =>
        each.change === change &&
        Object.entries(on).every(([key, value]) =>
          Object.entries(each).some(([its, held]) => its === key && held === value),
        ),
    );
  const missing: string[] = [];
  const need = (isTold: boolean, what: string) => {
    if (!isTold) missing.push(what);
  };
  const [old, held] = [was, now].map(({ steps }) => new Map(steps.map((step) => [step.id, step]))) as [
    Map<string, FlowStep>,
    Map<string, FlowStep>,
  ];
  const isPassed = (step: string) => has("added", { step }) || has("removed", { step }) || has("moved", { step });
  /** Where a way comes to, past each step the list says came, went or moved. */
  const comes = (steps: ReadonlyMap<string, FlowStep>, from: string | undefined): string => {
    let at = from;
    for (let left = steps.size; at !== undefined && left >= 0; left -= 1) {
      const step = steps.get(at);
      if (step === undefined) return "nowhere";
      if (step.kind === "end") return `end ${step.outcome}`;
      if (!isPassed(at)) return at;
      at = step.kind === "branch" ? step.otherwise : step.next;
    }
    return "nowhere";
  };
  const isSame = (from: string | undefined, to: string | undefined) => comes(old, from) === comes(held, to);

  need(isSame(was.steps[0]?.id, now.steps[0]?.id) || has("leads", { step: null }), "the start");
  for (const [id, { kind }] of held) need(old.has(id) || kind === "end" || has("added", { step: id }), `${id} added`);
  for (const [id, { kind }] of old)
    need(held.has(id) || kind === "end" || has("removed", { step: id }), `${id} removed`);

  /** Whether a branch's path, by its place, is one the list says came, went, or asks another thing. */
  const isPathTold = (step: string, path: number, change: "path_added" | "path_removed") => has(change, { step, path });

  for (const [step, to] of held) {
    const from = old.get(step);
    if (from === undefined) continue;
    const [before, after] = [restOf(from), restOf(to)];
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const [a, b] = [before, after].map((each) =>
        textOf(Object.entries(each).find(([its]) => its === key)?.[1] ?? null),
      );
      const change = from.kind === "call" && key !== "off" ? "call" : (key as FlowChange["change"]);
      need(a === b || has(change, { step }), `${step} ${key}`);
    }
    if (from.kind === "branch" && to.kind === "branch") {
      const [askedWas, askedNow] = [from, to].map(({ paths }) => paths.map(({ when }) => textOf(when))) as [
        string[],
        string[],
      ];
      const count = (change: FlowChange["change"]) =>
        changes.filter((each) => each.change === change && "step" in each && each.step === step).length;
      const alike = askedNow.filter((when) => askedWas.includes(when));
      need(count("path_added") + count("path_asks") === askedNow.length - alike.length, `${step} paths added`);
      need(count("path_removed") + count("path_asks") === askedWas.length - alike.length, `${step} paths removed`);
      const inOrder = askedWas.filter((when) => askedNow.includes(when));
      need(textOf(alike) === textOf(inOrder) || has("paths_order", { step }), `${step} order of its paths`);
      for (const when of alike) {
        const at = askedNow.indexOf(when);
        const isLed = isSame(from.paths[askedWas.indexOf(when)]?.next, to.paths[at]?.next);
        need(isLed || has("leads", { step, path: at }), `${step} path ${String(at)} leads`);
      }
      need(isSame(from.otherwise, to.otherwise) || has("leads", { step, path: null }), `${step} everyone else`);
    } else if ("next" in from && "next" in to) {
      const isMoved = has("moved", { step });
      need(isMoved || isSame(from.next, to.next) || has("leads", { step }), `${step} leads`);
      const [a, b] = [pastOf(from), pastOf(to)];
      const isOwn = a !== undefined || b !== undefined;
      const isPastSame = isMoved
        ? (a === undefined) === (b === undefined) && isSame(a, b)
        : isSame(a ?? from.next, b ?? to.next);
      need(!isOwn || isPastSame || has("past", { step }), `${step} past`);
    }
  }

  const [asidesWas, asidesNow] = [was, now].map(
    ({ asides = [] }) => new Map(asides.map((each) => [each.id, each])),
  ) as [
    Map<string, NonNullable<FlowDefinition["asides"]>[number]>,
    Map<string, NonNullable<FlowDefinition["asides"]>[number]>,
  ];
  for (const [aside, to] of asidesNow) {
    const from = asidesWas.get(aside);
    if (from === undefined) continue;
    need(from.name === to.name || has("aside_named", { aside }), `${aside} name`);
    need(isSame(from.next, to.next) || has("aside_leads", { aside }), `${aside} leads`);
  }

  const [wereOn, areOn] = [watchingIn(was), watchingIn(now)];
  const isShared = (fall: string) => wereOn.has(fall) && areOn.has(fall);
  /** The fall-offs of both versions looked at before one, where it watches. */
  const before = (all: Map<string, Watching>, fall: string, on: string) => {
    const there = [...all].filter(([id, each]) => each.on === on && isShared(id)).map(([id]) => id);
    return there.slice(0, there.indexOf(fall)).join(" ");
  };
  /** Whether what a fall-off watches came or went with it, and is told of itself. */
  const isWithIts = (
    { of }: Watching,
    steps: ReadonlyMap<string, FlowStep>,
    asides: ReadonlyMap<string, unknown>,
    from: FlowDefinition,
    change: "path_added" | "path_removed",
  ) => {
    if (of.aside !== undefined) {
      const next = from.asides?.find(({ id }) => id === of.aside)?.next ?? "";
      return !asides.has(of.aside) && !steps.has(next);
    }
    if (of.branch === undefined) return false;
    return !steps.has(of.branch) || (of.at !== undefined && isPathTold(of.branch, of.at, change));
  };
  for (const [fall, to] of areOn) {
    const from = wereOn.get(fall);
    if (from === undefined) {
      need(has("fall_added", { fall }) || isWithIts(to, old, asidesWas, now, "path_added"), `${fall} added`);
      continue;
    }
    const [a, b] = [from.fall, to.fall];
    const isLed = "next" in a && "next" in b ? isSame(a.next, b.next) : "back" in a && "back" in b;
    // A path that asks another thing is still the one it was.
    const isItsPath =
      from.of.branch === to.of.branch &&
      to.of.at !== undefined &&
      has("path_asks", { step: to.of.branch, path: to.of.at });
    const isThere = from.on === to.on ? before(wereOn, fall, from.on) === before(areOn, fall, to.on) : isItsPath;
    need((a.happens === b.happens && isLed && isThere) || has("fall_changed", { fall }), `${fall} changed`);
  }
  for (const [fall, from] of wereOn)
    need(
      areOn.has(fall) || has("fall_removed", { fall }) || isWithIts(from, held, asidesNow, was, "path_removed"),
      `${fall} removed`,
    );
  return missing;
}

/** What goes unlisted between two versions, there and back again. */
const unlistedBetween = (was: FlowDefinition, now: FlowDefinition): string[] => [
  ...unlisted(was, now, flowChanges(was, now)),
  ...unlisted(now, was, flowChanges(now, was)).map((what) => `back: ${what}`),
];

/** How many first edits of a flow are followed by others, and by how many each. */
const [FIRSTS, SECONDS] = [30, 12];

describe.each(FLOW_READS.map((flow) => [flow.id, flow] as const))("%s: what the page changes is listed", (_, flow) => {
  const made = editsOf(flow).flatMap(([name, make]) => {
    const now = make();
    return now === null ? [] : [{ name, now }];
  });

  it("by each edit alone", () => {
    const faults = made.flatMap(({ name, now }) =>
      unlistedBetween(flow.definition, now).map((what) => `${name}: ${what}`),
    );
    expect(faults).toEqual([]);
  });

  it("by one edit after another", () => {
    const faults: string[] = [];
    // Long strides, so that the few made are of every kind, and the same ones each run.
    for (let at = 0; at < FIRSTS; at += 1) {
      const first = made[(at * 7919) % made.length];
      if (first === undefined) break;
      const then = editsOf({ ...flow, definition: first.now });
      for (let one = 0; one < SECONDS; one += 1) {
        const [name, make] = then[(at * 104_729 + one * 15_485_863) % then.length] ?? [];
        const now = make?.();
        if (now === undefined || now === null) continue;
        faults.push(...unlistedBetween(flow.definition, now).map((what) => `${first.name}, ${String(name)}: ${what}`));
      }
    }
    expect(faults).toEqual([]);
  });
});
