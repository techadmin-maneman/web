// What a draft changes of the version in force, one entry for each change ops made, for the page to count and to say in
// words. A step that follows another only because one between them was added, taken out or moved is no change of its own.

import { textOf } from "./flow-edits.ts";
import { followsOf, type Fall, type FlowDefinition, type FlowStep } from "./flows.ts";

type Branch = Extract<FlowStep, { kind: "branch" }>;

/** What of a step may be told apart: how long it waits, when it goes, until when it may, whether it is on; or a call's rest. */
const PARTS = ["until", "goes", "late", "unless", "off", "call"] as const;
type Part = (typeof PARTS)[number];
/** Every change told by its step's ID alone. */
export const STEP_CHANGES = [
  "added",
  "removed",
  "moved",
  "until",
  "past",
  "goes",
  "late",
  "unless",
  "off",
  "call",
  "paths_order",
] as const satisfies readonly FlowChange["change"][];

export type FlowChange =
  /** `past`: where someone goes whose time had come already, or for whom nothing came. */
  | { readonly change: "added" | "removed" | "moved" | "past"; readonly step: string }
  /** A path aside given another name, or that begins elsewhere. */
  | { readonly change: "aside_named" | "aside_leads"; readonly aside: string }
  | { readonly change: Part; readonly step: string }
  /** What follows a step, or a branch's everyone else, `path` null; the start's own with no step. */
  | { readonly change: "leads"; readonly step: string | null; readonly path: number | null }
  /** A path by its place: in the draft, or, taken out, in the version in force. */
  | { readonly change: "path_added" | "path_removed" | "path_asks"; readonly step: string; readonly path: number }
  | { readonly change: "paths_order"; readonly step: string }
  | { readonly change: "fall_added" | "fall_removed" | "fall_changed"; readonly fall: string };

const NOWHERE = "nowhere";

/** A version with some of its steps passed over, so that what it leads to can be held against another's. */
interface Read {
  readonly steps: ReadonlyMap<string, FlowStep>;
  readonly passed: ReadonlySet<string>;
}

/** The step a way comes to, past those passed over; an end by its outcome, as any end of one outcome is the same. */
function comesTo({ steps, passed }: Read, from: string): string {
  const seen = new Set<string>();
  let id = from;
  for (;;) {
    const step = steps.get(id);
    if (step === undefined || seen.has(id)) return NOWHERE;
    if (step.kind === "end") return `end ${step.outcome}`;
    if (!passed.has(id)) return id;
    seen.add(id);
    id = step.kind === "branch" ? step.otherwise : step.next;
  }
}

/** A branch's paths in both versions: those that ask the same, then those left over that lead to one place. */
function pairsOf(was: Branch, now: Branch, before: Read, after: Read) {
  const left = new Set(was.paths.keys());
  const pairs = new Map<number, number>();
  const pairUp = (same: (old: Branch["paths"][number], path: Branch["paths"][number]) => boolean): void => {
    for (const [at, path] of now.paths.entries()) {
      if (pairs.has(at)) continue;
      const found = [...left].find((old) => same(was.paths[old] ?? path, path));
      if (found === undefined) continue;
      left.delete(found);
      pairs.set(at, found);
    }
  };
  pairUp((old, path) => textOf(old.when) === textOf(path.when));
  const alike = new Set(pairs.keys());
  pairUp((old, path) => comesTo(before, old.next) === comesTo(after, path.next));
  return { pairs, alike, gone: [...left] };
}

/** Where each way of a version's surviving steps comes to in both, by the change it would be told as. */
function waysOf(was: FlowDefinition, now: FlowDefinition, before: Read, after: Read) {
  const changed: FlowChange[] = [];
  const hold = (step: string | null, path: number | null, from: string | undefined, to: string | undefined): void => {
    if (from === undefined || to === undefined || comesTo(before, from) === comesTo(after, to)) return;
    changed.push({ change: "leads", step, path });
  };
  hold(null, null, was.steps[0]?.id, now.steps[0]?.id);
  for (const { id, next } of now.asides ?? []) {
    const old = was.asides?.find((each) => each.id === id);
    if (old !== undefined && comesTo(before, old.next) !== comesTo(after, next))
      changed.push({ change: "aside_leads", aside: id });
  }
  for (const step of now.steps) {
    const old = before.steps.get(step.id);
    if (old?.kind !== step.kind || after.passed.has(step.id)) continue;
    if (step.kind === "branch" && old.kind === "branch") {
      for (const [at, from] of pairsOf(old, step, before, after).pairs)
        hold(step.id, at, old.paths[from]?.next, step.paths[at]?.next);
      hold(step.id, null, old.otherwise, step.otherwise);
    } else {
      const [[from, pastFrom], [to, pastTo]] = [followsOf(old), followsOf(step)];
      hold(step.id, null, from, to);
      // Without a way of its own someone goes on as all do.
      const isOwn = pastFrom !== undefined || pastTo !== undefined;
      if (isOwn && comesTo(before, pastFrom ?? from ?? "") !== comesTo(after, pastTo ?? to ?? ""))
        changed.push({ change: "past", step: step.id });
    }
  }
  return changed;
}

/** Whether a step moved sends those it is past for elsewhere too: a way of its own it had not, or has no more, among them. */
function isPastElsewhere(was: FlowStep, now: FlowStep, before: Read, after: Read): boolean {
  const [[, from], [, to]] = [followsOf(was), followsOf(now)];
  if (from === undefined || to === undefined) return from !== to;
  return comesTo(before, from) !== comesTo(after, to);
}

/** The paths aside in both versions whose name is another. */
function renamed({ asides: was = [] }: FlowDefinition, { asides: now = [] }: FlowDefinition): FlowChange[] {
  const names = new Map(was.map(({ id, name }) => [id, name]));
  return now
    .filter(({ id, name }) => names.has(id) && names.get(id) !== name)
    .map(({ id }) => ({ change: "aside_named", aside: id }));
}

/** The parts of a step that differ. */
function partsOf(was: FlowStep, now: FlowStep): Part[] {
  const of = (step: FlowStep, part: Part): unknown => {
    if (part !== "call") return Object.entries(step).find(([key]) => key === part)?.[1] ?? null;
    if (step.kind !== "call") return null;
    const { next: _, if_none: _none, off: _off, ...rest } = step;
    return rest;
  };
  // Where a wait sends someone it comes too late for is a way of its own.
  const bare = (value: unknown): unknown =>
    typeof value === "object" && value !== null
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "if_past" && key !== "if_none"))
      : value;
  return PARTS.filter((part) => textOf(bare(of(was, part))) !== textOf(bare(of(now, part))));
}

/** What fall-offs watch, by one key in both versions: a branch's path by its place in the version in force. */
type Watched = ReadonlyMap<string, readonly Fall[]>;

function watchedIn(
  { steps, falls = [], asides = [] }: FlowDefinition,
  pathOf: (branch: Branch, at: number) => string,
): Watched {
  return new Map([
    ["flow", falls],
    ...asides.map((aside) => [`aside ${aside.id}`, aside.falls] as const),
    ...steps.flatMap((step) =>
      step.kind === "branch"
        ? [
            ...step.paths.map((path, at) => [`${step.id} ${pathOf(step, at)}`, path.falls ?? []] as const),
            [`${step.id} else`, step.else_falls ?? []] as const,
          ]
        : [],
    ),
  ]);
}

/** What the draft's fall-offs watch: a path that asks something else now is still the one it was. */
function watchedNow(now: FlowDefinition, before: Read, after: Read): Watched {
  const paired = new Map(
    now.steps.flatMap((branch) => {
      const old = before.steps.get(branch.id);
      const isBoth = branch.kind === "branch" && old?.kind === "branch";
      return isBoth ? [[branch.id, pairsOf(old, branch, before, after).pairs] as const] : [];
    }),
  );
  return watchedIn(now, (branch, at) => {
    const from = paired.get(branch.id)?.get(at);
    return from === undefined ? `added ${String(at)}` : String(from);
  });
}

/** Each fall-off by its ID, with what it watches and those of `others` looked at before it there. */
function fallsIn(watched: Watched, others: ReadonlySet<string>) {
  return new Map(
    [...watched].flatMap(([on, falls]) =>
      falls.map((fall, at) => {
        const first = falls.slice(0, at).filter(({ id }) => others.has(id));
        return [fall.id, { fall, on, first: first.map(({ id }) => id).join(" ") }] as const;
      }),
    ),
  );
}

const idsIn = (watched: Watched): ReadonlySet<string> => new Set([...watched.values()].flat().map(({ id }) => id));

function fallChanges(was: FlowDefinition, now: FlowDefinition, before: Read, after: Read): FlowChange[] {
  const [oldPaths, newPaths] = [watchedIn(was, (_, at) => String(at)), watchedNow(now, before, after)];
  const [old, held] = [fallsIn(oldPaths, idsIn(newPaths)), fallsIn(newPaths, idsIn(oldPaths))];
  const saysOf = (read: Read, { fall }: { readonly fall: Fall }): string =>
    `${fall.happens} ${"next" in fall ? comesTo(read, fall.next) : "back"}`;
  // One that came or went with its path is told of with it, but for a path aside whose steps still stand: nothing else tells.
  const isTold = (on: string, paths: Watched, { asides = [] }: FlowDefinition, steps: Read["steps"]): boolean =>
    paths.has(on) || asides.some(({ id, next }) => on === `aside ${id}` && steps.has(next));
  return [
    ...[...held].flatMap(([id, each]): FlowChange[] => {
      const from = old.get(id);
      if (from === undefined) {
        return isTold(each.on, oldPaths, now, before.steps) ? [{ change: "fall_added", fall: id }] : [];
      }
      const isWatching = from.on === each.on && from.first === each.first;
      const isSame = saysOf(before, from) === saysOf(after, each) && isWatching;
      return isSame ? [] : [{ change: "fall_changed", fall: id }];
    }),
    ...[...old].flatMap(([id, each]): FlowChange[] =>
      held.has(id) || !isTold(each.on, newPaths, was, after.steps) ? [] : [{ change: "fall_removed", fall: id }],
    ),
  ];
}

function branchChanges(was: Branch, now: Branch, before: Read, after: Read): FlowChange[] {
  const { pairs, alike, gone } = pairsOf(was, now, before, after);
  const order = [...pairs].toSorted(([a], [b]) => a - b).map(([, from]) => from);
  const turned = order.some((from, at) => at > 0 && from < (order[at - 1] ?? from));
  return [
    ...now.paths.flatMap((_, path): FlowChange[] => {
      if (!pairs.has(path)) return [{ change: "path_added", step: now.id, path }];
      return alike.has(path) ? [] : [{ change: "path_asks", step: now.id, path }];
    }),
    ...gone.map((path): FlowChange => ({ change: "path_removed", step: now.id, path })),
    ...(turned ? [{ change: "paths_order" as const, step: now.id }] : []),
  ];
}

/** What a draft changes of the version in force, in the order of its steps; empty where the two say the same. */
export function flowChanges(was: FlowDefinition, now: FlowDefinition): FlowChange[] {
  const old = new Map(was.steps.map((step) => [step.id, step]));
  const held = new Map(now.steps.map((step) => [step.id, step]));
  const added = now.steps.filter(({ id, kind }) => old.get(id)?.kind !== kind);
  const removed = was.steps.filter(({ id, kind }) => held.get(id)?.kind !== kind);
  const passed = new Set([...added, ...removed].map(({ id }) => id));
  const read = (more: readonly string[]): [Read, Read] => {
    const all = new Set([...passed, ...more]);
    return [
      { steps: old, passed: all },
      { steps: held, passed: all },
    ];
  };
  // A step was moved where passing it over in both versions puts right more ways than one.
  const moved: string[] = [];
  let ways = waysOf(was, now, ...read(moved));
  for (const { id, kind } of now.steps) {
    if (ways.length < 2) break;
    if (passed.has(id) || kind === "branch" || kind === "end") continue;
    const without = waysOf(was, now, ...read([...moved, id]));
    if (without.length > ways.length - 2) continue;
    moved.push(id);
    ways = without;
  }
  const [before, after] = read(moved);
  const told = (steps: readonly FlowStep[], change: "added" | "removed"): FlowChange[] =>
    steps.filter(({ kind }) => kind !== "end").map(({ id }) => ({ change, step: id }));
  return [
    ...told(added, "added"),
    ...told(removed, "removed"),
    ...now.steps.flatMap((step): FlowChange[] => {
      const from = old.get(step.id);
      if (from?.kind !== step.kind) return [];
      const parts = partsOf(from, step).map((change): FlowChange => ({ change, step: step.id }));
      const isMoved = moved.includes(step.id);
      const place: FlowChange[] = [
        ...(isMoved ? [{ change: "moved" as const, step: step.id }] : []),
        ...(isMoved && isPastElsewhere(from, step, before, after) ? [{ change: "past" as const, step: step.id }] : []),
      ];
      const paths = from.kind === "branch" && step.kind === "branch" ? branchChanges(from, step, before, after) : [];
      return [...parts, ...place, ...paths];
    }),
    ...ways,
    ...renamed(was, now),
    ...fallChanges(was, now, before, after),
  ];
}
