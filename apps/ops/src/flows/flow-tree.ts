// A flow's steps, rows that each name the step that follows, as the tree the canvas and a phone's list both draw: the
// paths of a branch side by side, each till the step where they meet again.

import type { Fall, FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { EVENTS, OTHERWISE, steps as copy, tree as words } from "../content/flows.ts";
import { restOf } from "./branch-reads.ts";
import { asksAsBrought, eitherWords, isByStart, namedReads, pathWords, type FlowRead } from "./step-words.ts";

type EndStep = Extract<FlowStep, { kind: "end" }>;
export type WorkStep = Exclude<FlowStep, EndStep>;
type BranchStep = Extract<FlowStep, { kind: "branch" }>;

/** A fall-off as drawn: with steps only where nothing else leads to them. */
export interface Drop {
  readonly fall: Fall;
  readonly steps: readonly TreeNode[] | null;
}
export interface Path {
  readonly id: string;
  readonly label: string;
  /** The step it leads to first. */
  readonly to: string;
  readonly steps: readonly TreeNode[];
  readonly falls: readonly Drop[];
}
export type TreeNode =
  | { readonly kind: "step"; readonly id: string; readonly step: WorkStep; readonly paths: readonly Path[] }
  | { readonly kind: "end"; readonly id: string; readonly words: string }
  /** A step drawn elsewhere, gone to from here. */
  | { readonly kind: "jump"; readonly id: string };
export interface FlowTree {
  readonly steps: readonly TreeNode[];
  readonly falls: readonly Drop[];
  readonly asides: readonly Path[];
}

/** Where a wait or a call leads besides `next`: a time already past, or nothing heard; null where that is the same. */
export function otherWay(step: FlowStep): string | null {
  if (step.kind !== "call" && step.kind !== "wait") return null;
  const other = step.kind === "call" ? step.if_none : afterWait(step.until);
  return other === undefined || other === step.next ? null : other;
}
function afterWait(until: Extract<FlowStep, { kind: "wait" }>["until"]): string | undefined {
  return "events" in until ? (until.if_none ?? undefined) : until.if_past;
}

/** A way out of a step, before the steps along it are walked. */
interface Way {
  readonly key: string;
  readonly label: string;
  readonly to: string;
  readonly falls: readonly Fall[];
}

/** A branch's ways, each with its label; those of a branch by start in the order the flow lists its starts. */
function branchWays(flow: FlowRead, step: BranchStep): Way[] {
  const { starts } = flow.definition;
  const byStart = isByStart(flow, step);
  const asked = (path: BranchStep["paths"][number]): string[] =>
    path.when.flatMap((each) => ("event" in each ? [each.event] : []));
  const left = starts.filter(({ event }) => !step.paths.some((path) => asked(path).includes(event)));
  const [only] = step.paths;
  const isBrought = asksAsBrought(flow, step);
  const reads = namedReads(flow, step);
  const rest = reads === null ? null : restOf(reads, step);
  const isYesOrNo =
    isBrought &&
    (reads === null || reads.kind === "replied") &&
    step.paths.length === 1 &&
    only?.when.length === 1 &&
    only.falls === undefined &&
    step.else_falls === undefined &&
    OTHERWISE[`${flow.id}.${step.id}`] === undefined;
  const unasked = byStart ? eitherWords(left.map(({ event }) => EVENTS[event])) : words.everyoneElse;
  const named = isBrought ? OTHERWISE[`${flow.id}.${step.id}`] : undefined;
  const otherwise = named ?? (rest === null ? null : copy.rest[rest]) ?? (isYesOrNo && !byStart ? words.no : unasked);
  const ways = [
    ...step.paths.map((path, at) => ({
      key: String(at),
      label: isYesOrNo && !byStart ? words.yes : pathWords(flow, step, path.when),
      to: path.next,
      falls: path.falls ?? [],
      event: asked(path)[0],
    })),
    { key: "else", label: otherwise, to: step.otherwise, falls: step.else_falls ?? [], event: left[0]?.event },
  ];
  const placeOf = ({ event }: { event?: string }): number => starts.findIndex((start) => start.event === event);
  return byStart ? ways.sort((a, b) => placeOf(a) - placeOf(b)) : ways;
}

/** The steps by their ways out: where each leads, all it reaches, and where ways that part meet again. */
function waysThrough(flow: FlowRead) {
  const { steps } = flow.definition;
  const byId = new Map(steps.map((step) => [step.id, step]));
  const isEnd = (id: string): boolean => byId.get(id)?.kind === "end";

  /** The ways out of a step that are drawn; a wait or a call whose other way only ends is one line. */
  const waysOf = (step: FlowStep): Way[] => {
    if (step.kind === "end") return [];
    if (step.kind === "branch") return branchWays(flow, step);
    const other = otherWay(step);
    const isTimed = step.kind === "wait" && !("events" in step.until);
    return [
      { key: "0", label: words.whenItComes, to: step.next, falls: [] },
      ...(other === null || isEnd(other)
        ? []
        : [{ key: "past", label: isTimed ? words.alreadyPast : words.ifItDoesnt, to: other, falls: [] }]),
    ];
  };

  const known = new Map<string, ReadonlySet<string>>();
  /** A step and every step after it. */
  const reachOf = (from: string): ReadonlySet<string> => {
    const already = known.get(from);
    if (already !== undefined) return already;
    const seen = new Set<string>();
    const left = [from];
    for (let id = left.pop(); id !== undefined; id = left.pop()) {
      const step = byId.get(id);
      if (step === undefined || seen.has(id)) continue;
      seen.add(id);
      left.push(...waysOf(step).map(({ to }) => to));
    }
    known.set(from, seen);
    return seen;
  };

  /** Where the most ways meet again, the first such step; a way that ends keeps no other from meeting. */
  const meetingOf = (ways: readonly Way[]): string | null => {
    const reaches = ways.map(({ to }) => reachOf(to));
    const met = [...new Set(reaches.flatMap((reach) => [...reach]))]
      .map((id) => ({ id, ways: reaches.filter((reach) => reach.has(id)).length }))
      .filter((each) => each.ways > 1 && !isEnd(each.id));
    met.sort((a, b) => b.ways - a.ways || reachOf(b.id).size - reachOf(a.id).size);
    return met[0]?.id ?? null;
  };
  return { byId, waysOf, reachOf, meetingOf };
}

const TREES = new WeakMap<FlowRead, FlowTree>();

/** A flow as its page draws it, worked out once: what a step may be moved to asks it many times over. */
export function treeOf(flow: FlowRead): FlowTree {
  const tree = TREES.get(flow) ?? treeIn(flow);
  TREES.set(flow, tree);
  return tree;
}

function treeIn(flow: FlowRead): FlowTree {
  const { steps, falls = [], asides = [] }: FlowDefinition = flow.definition;
  const { byId, waysOf, reachOf, meetingOf } = waysThrough(flow);
  const main = reachOf(steps[0]?.id ?? "");
  const drawn = new Set<string>();
  // While a fall-off's own steps are walked, a step the flow leads to by itself stays where it is, and is gone to.
  let isOfFall = false;

  /** The steps from one on, till the nearest of `meetings`; one drawn already, or a further meeting, is gone to. */
  function walk(from: string, meetings: readonly string[]): TreeNode[] {
    const nodes: TreeNode[] = [];
    let id = from;
    while (id !== meetings[0]) {
      const step = byId.get(id);
      if (step === undefined) return [...nodes, { kind: "end", id, words: copy.nowhere }];
      if (step.kind === "end") return [...nodes, { kind: "end", id, words: copy.ends[step.outcome] }];
      if (drawn.has(id) || meetings.includes(id) || (isOfFall && main.has(id))) return [...nodes, { kind: "jump", id }];
      drawn.add(id);
      const ways = waysOf(step);
      if (step.kind !== "branch" && ways.length < 2) {
        nodes.push({ kind: "step", id, step, paths: [] });
        id = step.next;
        continue;
      }
      const meeting = meetingOf(ways);
      const isNew = meeting !== null && meeting !== meetings[0];
      const within = isNew ? [meeting, ...meetings] : meetings;
      const paths = ways.map((way) => ({
        id: `${step.id}:${way.key}`,
        label: way.label,
        to: way.to,
        steps: walk(way.to, within),
        falls: dropsOf(way.falls, within),
      }));
      nodes.push({ kind: "step", id, step, paths });
      if (!isNew) return nodes;
      id = meeting;
    }
    return nodes;
  }

  function dropsOf(all: readonly Fall[], meetings: readonly string[]): Drop[] {
    return all.map((fall) => {
      const isOwn =
        "next" in fall && byId.has(fall.next) && !main.has(fall.next) && !asides.some(({ next }) => next === fall.next);
      if (!isOwn) return { fall, steps: null };
      const was = isOfFall;
      isOfFall = true;
      const own = walk(fall.next, meetings);
      isOfFall = was;
      return { fall, steps: own };
    });
  }

  const tree = steps[0] === undefined ? [] : walk(steps[0].id, []);
  const beside = asides.map((aside) => ({
    id: `aside:${aside.id}`,
    label: aside.name,
    to: aside.next,
    steps: walk(aside.next, []),
    falls: dropsOf(aside.falls, []),
  }));
  return { steps: tree, falls: dropsOf(falls, []), asides: beside };
}

const pathsOf = (node: TreeNode): readonly Path[] => (node.kind === "step" ? node.paths : []);

/** Every path of a tree, those inside paths, fall-offs' own steps and asides with them. */
export function allPaths({ steps, falls, asides }: FlowTree): Path[] {
  const within = (nodes: readonly TreeNode[]): Path[] => nodes.flatMap(pathsOf).flatMap(withInner);
  const ofDrops = (drops: readonly Drop[]): Path[] => drops.flatMap((drop) => within(drop.steps ?? []));
  const withInner = (path: Path): Path[] => [path, ...within(path.steps), ...ofDrops(path.falls)];
  return [...within(steps), ...ofDrops(falls), ...asides.flatMap(withInner)];
}

export const pathOf = (tree: FlowTree, id: string): Path | undefined => allPaths(tree).find((path) => path.id === id);

/** A step's ways out, each a path; none for a step that only goes on. */
export const pathsOfStep = (tree: FlowTree, id: string): Path[] =>
  allPaths(tree).filter((path) => path.id.startsWith(`${id}:`));

/**
 * The step a fall-off goes to; null where it has steps of its own, goes back, leads nowhere or ends: many paths end, so
 * an end is no one place.
 */
export function placeOf({ definition }: FlowRead, { fall, steps }: Drop): string | null {
  if (steps !== null || "back" in fall) return null;
  const to = definition.steps.find(({ id }) => id === fall.next);
  return to === undefined || to.kind === "end" ? null : to.id;
}

/** Whether a fall-off leads nowhere, the step it led to taken out: ops say where instead before they publish. */
export const isLost = ({ definition }: FlowRead, { fall }: Drop): boolean =>
  "next" in fall && !definition.steps.some(({ id }) => id === fall.next);

/** A fall-off, and the path it watches; null for one of the whole flow. */
export function dropOf(tree: FlowTree, id: string): { readonly drop: Drop; readonly path: Path | null } | null {
  const ofFlow = tree.falls.find(({ fall }) => fall.id === id);
  if (ofFlow !== undefined) return { drop: ofFlow, path: null };
  for (const path of allPaths(tree)) {
    const drop = path.falls.find(({ fall }) => fall.id === id);
    if (drop !== undefined) return { drop, path };
  }
  return null;
}

/** The steps drawn in a run of nodes, those on their paths with them; an end or a step gone to is none. */
export const stepsIn = (nodes: readonly TreeNode[]): WorkStep[] =>
  nodes.flatMap((node) =>
    node.kind === "step" ? [node.step, ...node.paths.flatMap((path) => stepsIn(path.steps))] : [],
  );

/** Whether a run of nodes ends there, or goes elsewhere, and so leads no further down. */
export function stopsHere(nodes: readonly TreeNode[]): boolean {
  const last = nodes.at(-1);
  if (last === undefined) return false;
  if (last.kind !== "step") return true;
  return last.paths.length > 0 && last.paths.every((path) => stopsHere(path.steps));
}

/** Whether a path splits again, so it can be folded. */
export const splits = (path: Path): boolean => path.steps.some((node) => pathsOf(node).length > 0);

/** Every path that can be folded. */
export const foldable = (nodes: readonly TreeNode[]): Path[] =>
  nodes.flatMap(pathsOf).flatMap((path) => [...(splits(path) ? [path] : []), ...foldable(path.steps)]);

const holds = (nodes: readonly TreeNode[], id: string): boolean =>
  nodes.some(
    (node) =>
      (node.id === id && node.kind !== "jump") ||
      pathsOf(node).some(
        ({ steps, falls }) => holds(steps, id) || falls.some((drop) => drop.steps !== null && holds(drop.steps, id)),
      ),
  );
/** The paths a step stands inside: folded, they would hide it. */
export const pathsAround = (tree: FlowTree, id: string): string[] =>
  allPaths(tree).flatMap((path) => (holds(path.steps, id) ? [path.id] : []));

/** How many columns a run of steps takes; a folded path takes one, as do a fall-off's own steps. */
function columnsOf(nodes: readonly TreeNode[], folded: ReadonlySet<string>): number {
  const widths = nodes.map((node) =>
    pathsOf(node).reduce(
      (sum, path) =>
        sum +
        (folded.has(path.id) ? 1 : columnsOf(path.steps, folded)) +
        path.falls.filter((drop) => drop.steps !== null).length,
      0,
    ),
  );
  return Math.max(1, ...widths);
}

// How many columns a laptop shows at once, and how many still read by scrolling across once.
const COLUMNS_IN_VIEW = 5;
const COLUMNS_IN_REACH = 8;

/** The paths folded as a flow opens: where it is wide, those that split again, all but the first if that still reads. */
export function foldedAtFirst(nodes: readonly TreeNode[]): ReadonlySet<string> {
  if (columnsOf(nodes, new Set()) <= COLUMNS_IN_VIEW) return new Set();
  const split = nodes.find((node) => pathsOf(node).length > 0);
  const [first, ...others] = split === undefined ? [] : pathsOf(split).filter(splits);
  if (first === undefined) return new Set();
  const rest = others.map(({ id }) => id);
  const inner = foldable(first.steps).map(({ id }) => id);
  const open = [new Set(rest), new Set([...rest, ...inner])];
  const fits = (folded: ReadonlySet<string>, at: number): boolean =>
    columnsOf(nodes, folded) <= (at === 0 ? COLUMNS_IN_VIEW : COLUMNS_IN_REACH);
  return open.find(fits) ?? new Set([first.id, ...rest]);
}
