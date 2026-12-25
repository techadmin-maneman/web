// What a draft changes of the version in force, one entry for each change ops made, for the page to count and to say in
// words. Each way through the flow is held against where it led: a step added or moved excuses the one way it was put
// on, one taken out those that led to it, and every other way that leads elsewhere is a change of its own.

import { textOf } from "./flow-edits.ts";
import { skipsOver } from "./flow-skips.ts";
import { followsOf, type Fall, type FlowDefinition, type FlowStep } from "./flows.ts";

type Branch = Extract<FlowStep, { kind: "branch" }>;

/** What of a step may be told apart: how long it waits, when it goes, until when it may, whether it is on, its kind; or its rest. */
const PARTS = ["until", "goes", "late", "unless", "off", "call_kind", "call"] as const;
type Part = (typeof PARTS)[number];

/**
 * The way a step was put on: after a step, or on a branch's path by its place, everyone else's null, or that of those a
 * wait is past for; the start with no step; or first on a path aside, or of a fall-off's own.
 */
export type PutOn =
  | { readonly step: string | null; readonly path: number | "past" | null }
  | { readonly aside: string }
  | { readonly fall: string };

export type FlowChange =
  /** `on` null where the step was put on no one way: each that leads to it is told itself. */
  | { readonly change: "added" | "moved"; readonly step: string; readonly on: PutOn | null }
  /** `past`: where someone goes whose time had come already, or for whom nothing came; or the steps they miss by it. */
  | { readonly change: "removed" | "past"; readonly step: string }
  /** A path aside given another name; or that begins elsewhere, came, or went. */
  | { readonly change: "aside_named" | "aside_leads"; readonly aside: string }
  | { readonly change: Part; readonly step: string }
  /** What follows a step, or a branch's everyone else, `path` null; the start's own with no step. */
  | { readonly change: "leads"; readonly step: string | null; readonly path: number | null }
  /** A path by its place: in the draft, or, taken out, in the version in force. */
  | { readonly change: "path_added" | "path_removed" | "path_asks"; readonly step: string; readonly path: number }
  | { readonly change: "paths_order"; readonly step: string }
  | { readonly change: "fall_added" | "fall_removed" | "fall_changed"; readonly fall: string };

const NOWHERE = "nowhere";
/** Where the steps of a fall-off's own begin, before any is put there. */
const DONE = "end done";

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

/** The step a way names, as it is written. */
const names = ({ steps }: Read, to: string): string => comesTo({ steps, passed: new Set() }, to);

// ————— The two versions side by side —————

interface Paired {
  /** A path's place in the version in force, by its place in the draft. */
  readonly pairs: ReadonlyMap<number, number>;
  /** Those that ask the same. */
  readonly alike: ReadonlySet<number>;
  readonly gone: readonly number[];
}

/** Both versions, the first read past what was taken out, the draft past what was added, and both past what moved. */
interface Both {
  readonly was: FlowDefinition;
  readonly now: FlowDefinition;
  readonly before: Read;
  readonly after: Read;
  readonly moved: ReadonlySet<string>;
  readonly paired: ReadonlyMap<string, Paired>;
}

/** A branch's paths in both versions: those that ask the same, then those left over that lead to one place. */
function pairsOf(was: Branch, now: Branch, before: Read, after: Read): Paired {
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
  pairUp((old, path) => names(before, old.next) === names(after, path.next));
  pairUp((old, path) => comesTo(before, old.next) === comesTo(after, path.next));
  return { pairs, alike, gone: [...left] };
}

function sideBySide(was: FlowDefinition, now: FlowDefinition, moved: ReadonlySet<string>): Both {
  const old = new Map(was.steps.map((step) => [step.id, step]));
  const held = new Map(now.steps.map((step) => [step.id, step]));
  const only = (steps: readonly FlowStep[], other: Read["steps"]) =>
    steps.flatMap(({ id, kind }) => (other.get(id)?.kind === kind ? [] : [id]));
  const before: Read = { steps: old, passed: new Set([...only(was.steps, held), ...moved]) };
  const after: Read = { steps: held, passed: new Set([...only(now.steps, old), ...moved]) };
  const paired = now.steps.flatMap((step) => {
    const from = old.get(step.id);
    const isBoth = step.kind === "branch" && from?.kind === "branch";
    return isBoth ? [[step.id, pairsOf(from, step, before, after)] as const] : [];
  });
  return { was, now, before, after, moved, paired: new Map(paired) };
}

// ————— The ways that lead elsewhere —————

/** A way of both versions, with the change it is told as where it leads elsewhere. */
interface Way {
  readonly told: FlowChange;
  /** What a step put on it is told to be on. */
  readonly put: PutOn;
  readonly from: string;
  readonly to: string;
  /** The step moved that it goes straight on from: told as moved, where that was put on a way. */
  readonly on?: string;
  /** Another way than it was, whatever was taken out between. */
  readonly isOther?: boolean;
}

const leads = (step: string | null, path: number | null, from: string, to: string): Way => ({
  told: { change: "leads", step, path },
  put: { step, path },
  from,
  to,
});

function waysOfStep(step: FlowStep, { before, after, moved, paired }: Both): Way[] {
  const old = before.steps.get(step.id);
  if (old?.kind !== step.kind) return [];
  const { id } = step;
  if (step.kind === "branch" && old.kind === "branch") {
    const paths = [...(paired.get(id)?.pairs ?? [])].flatMap(([path, at]): Way[] => {
      const [from, to] = [old.paths[at]?.next, step.paths[path]?.next];
      return from === undefined || to === undefined ? [] : [leads(id, path, from, to)];
    });
    return [...paths, leads(id, null, old.otherwise, step.otherwise)];
  }
  const [[from, pastFrom], [to, pastTo]] = [followsOf(old), followsOf(step)];
  if (from === undefined || to === undefined) return [];
  const straight: Way = { ...leads(id, null, from, to), ...(moved.has(id) ? { on: id } : {}) };
  /** Whether those it is past for go another way than the rest. */
  const isApart = (read: Read, past: string | undefined, next: string): boolean =>
    past !== undefined && names(read, past) !== names(read, next);
  const [wasApart, nowApart] = [isApart(before, pastFrom, from), isApart(after, pastTo, to)];
  if (!wasApart && !nowApart) return [straight];
  // They went on as all do and do not now, though it be past a step taken out; or, for a step moved, the other way about.
  const isOther = wasApart !== nowApart && (nowApart || moved.has(id));
  const put = { step: id, path: "past" } as const;
  return [straight, { told: { change: "past", step: id }, put, from: pastFrom ?? from, to: pastTo ?? to, isOther }];
}

/** Every way of both versions, in the order the page draws them. */
function waysOf(both: Both): Way[] {
  const { was, now } = both;
  const [first, start] = [was.steps[0]?.id, now.steps[0]?.id];
  const asides = (now.asides ?? []).flatMap(({ id, next }): Way[] => {
    const old = was.asides?.find((each) => each.id === id);
    const told = { change: "aside_leads", aside: id } as const;
    return old === undefined ? [] : [{ told, put: { aside: id }, from: old.next, to: next }];
  });
  /** A fall-off to a path aside leads there still, wherever that begins. */
  const isToAside = (from: string, to: string): boolean =>
    (was.asides ?? []).some(
      ({ id, next }) => next === from && now.asides?.some((each) => each.id === id && each.next === to) === true,
    );
  const old = new Map(fallsIn(watchedIn(was)).map(({ fall }) => [fall.id, fall]));
  const falls = fallsIn(watchedIn(now)).flatMap(({ fall }): Way[] => {
    const from = old.get(fall.id);
    if (from === undefined || !("next" in from) || !("next" in fall) || isToAside(from.next, fall.next)) return [];
    return [
      { told: { change: "fall_changed", fall: fall.id }, put: { fall: fall.id }, from: from.next, to: fall.next },
    ];
  });
  return [
    ...(first === undefined || start === undefined ? [] : [leads(null, null, first, start)]),
    ...now.steps.flatMap((step) => waysOfStep(step, both)),
    ...asides,
    ...falls,
  ];
}

/** The ways only the draft has, and those of a step moved, each with where it would lead with nothing put on it. */
function newWays({ was, now, after, paired }: Both): (Pick<Way, "to"> & { put: PutOn; comes: string })[] {
  const old = new Set(fallsIn(watchedIn(was)).map(({ fall }) => fall.id));
  return [
    ...now.steps.flatMap((step) => {
      const comes = comesTo(after, step.id);
      if (after.passed.has(step.id)) {
        const others = step.kind === "branch" ? null : "past";
        const straight = step.kind === "branch" ? step.paths.length : 0;
        const pathAt = (at: number): number | "past" | null => {
          if (at === straight) return null;
          return others ?? at;
        };
        return followsOf(step).map((to, at) => ({ to, put: { step: step.id, path: pathAt(at) }, comes }));
      }
      const paths = paired.get(step.id);
      if (step.kind !== "branch" || paths === undefined) return [];
      return step.paths.flatMap(({ next }, at) =>
        paths.pairs.has(at)
          ? []
          : [{ to: next, put: { step: step.id, path: at }, comes: comesTo(after, step.otherwise) }],
      );
    }),
    ...fallsIn(watchedIn(now)).flatMap(({ fall }) =>
      old.has(fall.id) || !("next" in fall) ? [] : [{ to: fall.next, put: { fall: fall.id }, comes: DONE }],
    ),
  ];
}

/** Whether a way leads where it did, or to what came after a step taken out or moved away. */
function isKept({ from, to, isOther }: Way, { before, after }: Both): boolean {
  const step = names(after, to);
  return isOther !== true && (step === names(before, from) || step === comesTo(before, from));
}

interface Put {
  readonly on: PutOn;
  readonly way: Way | null;
}

/**
 * The one way each step added or moved was put on: the first that led to what the step now goes on to, and does not
 * lead where it did. `way` is null for one that is new itself; a step put on none is not here.
 */
function putOn(both: Both, ways: readonly Way[]): ReadonlyMap<string, Put> {
  const { before, after, moved } = both;
  const put = new Map<string, Put>();
  const take = (to: string, comes: string, on: PutOn, way: Way | null): void => {
    if (!after.passed.has(to) || put.has(to) || comes === NOWHERE || comesTo(after, to) !== comes) return;
    put.set(to, { on, way });
  };
  for (const { to, comes, put: on } of newWays(both)) take(to, comes, on, null);
  for (const way of ways) {
    const isOfMoved = "step" in way.told && way.told.step !== null && moved.has(way.told.step);
    if (!isOfMoved && !isKept(way, both)) take(way.to, comesTo(before, way.from), way.put, way);
  }
  return put;
}

/** The ways that lead elsewhere, but for the one each step added or moved was put on. */
function ledElsewhere(both: Both): FlowChange[] {
  const ways = waysOf(both);
  const put = putOn(both, ways);
  return ways.flatMap((way) => {
    const isPut = put.get(way.to)?.way === way || (way.on !== undefined && put.has(way.on));
    return isPut || isKept(way, both) ? [] : [way.told];
  });
}

/** Whether a step has left its place: ways led to it, fall-offs aside, and none of them does now. */
function hasLeft(id: string, { before, after }: Both, ways: readonly Way[]): boolean {
  const led = ways.filter(({ told, from }) => !("fall" in told) && comesTo(before, from) === id);
  return led.length > 0 && led.every(({ to }) => comesTo(after, to) !== id);
}

/** The two versions past each step that was moved: one that left its place, where saying so spares more ways than one. */
function pastMoved(was: FlowDefinition, now: FlowDefinition): Both {
  let both = sideBySide(was, now, new Set());
  const [still, ways] = [both, waysOf(both)];
  let told = ledElsewhere(both).length;
  for (const step of now.steps) {
    if (told < 2) break;
    if (step.kind === "branch" || step.kind === "end" || !hasLeft(step.id, still, ways)) continue;
    const without = sideBySide(was, now, new Set([...both.moved, step.id]));
    const left = ledElsewhere(without).length;
    if (left > told - 2) continue;
    [both, told] = [without, left];
  }
  return both;
}

// ————— The rest of a step, a branch and a path aside —————

/** The paths aside whose name is another; and those that came or went while their steps stand, which nothing else tells. */
function asideChanges({ was, now, before, after }: Both): FlowChange[] {
  const [old, held] = [was.asides ?? [], now.asides ?? []];
  const named = new Map(old.map(({ id, name }) => [id, name]));
  const ids = new Set(held.map(({ id }) => id));
  const alone = [
    ...held.filter(({ id, next }) => !named.has(id) && before.steps.has(next)),
    ...old.filter(({ id, next }) => !ids.has(id) && after.steps.has(next)),
  ];
  return [
    ...held
      .filter(({ id, name }) => named.has(id) && named.get(id) !== name)
      .map(({ id }): FlowChange => ({ change: "aside_named", aside: id })),
    ...alone.map(({ id }): FlowChange => ({ change: "aside_leads", aside: id })),
  ];
}

/** What of a step is told by its ways, or as a part of its own: all else is its rest. */
const NOT_REST: ReadonlySet<string> = new Set([
  ...PARTS,
  ...["next", "if_none", "paths", "otherwise", "else_falls", "outcome"],
]);

/** The parts of a step that differ. */
function partsOf(was: FlowStep, now: FlowStep): Part[] {
  // What a call of a kind finds out is its kind's, and no change of the flow's.
  const isOfKind = now.kind === "call" && now.call_kind !== undefined;
  const of = (step: FlowStep, part: Part): unknown =>
    part === "call"
      ? Object.fromEntries(Object.entries(step).filter(([key]) => !NOT_REST.has(key) && !(isOfKind && key === "asks")))
      : (Object.entries(step).find(([key]) => key === part)?.[1] ?? null);
  // Where a wait sends someone it comes too late for is a way of its own.
  const bare = (value: unknown): unknown =>
    typeof value === "object" && value !== null
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "if_past" && key !== "if_none"))
      : value;
  return PARTS.filter((part) => textOf(bare(of(was, part))) !== textOf(bare(of(now, part))));
}

function branchChanges(now: Branch, { pairs, alike, gone }: Paired): FlowChange[] {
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

// ————— Fall-offs —————

/** What fall-offs watch, by one key in both versions: a branch's path by its place in the version in force. */
type Watched = ReadonlyMap<string, readonly Fall[]>;

function watchedIn(
  { steps, falls = [], asides = [] }: FlowDefinition,
  pathOf: (branch: Branch, at: number) => string = (_, at) => String(at),
): Watched {
  return new Map([
    ["flow", falls],
    ...asides.map((aside) => [`aside:${aside.id}`, aside.falls] as const),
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

/** Each fall-off with what it watches. */
const fallsIn = (watched: Watched): { readonly fall: Fall; readonly on: string }[] =>
  [...watched].flatMap(([on, falls]) => falls.map((fall) => ({ fall, on })));

/** Each fall-off by its ID, with what it watches and those looked at before it there in the other version as well. */
function inTurn(watched: Watched, other: Watched) {
  return new Map(
    [...watched].flatMap(([on, falls]) =>
      falls.map((fall, at) => {
        const first = falls.slice(0, at).filter(({ id }) => other.get(on)?.some((each) => each.id === id) === true);
        return [fall.id, { fall, on, first: first.map(({ id }) => id).join(" ") }] as const;
      }),
    ),
  );
}

/** What the fall-offs that came, went or changed are told as; `led` are those that lead elsewhere. */
function fallChanges({ was, now, after, paired }: Both, led: ReadonlySet<string>): FlowChange[] {
  const oldPaths = watchedIn(was);
  // A path that asks something else now is still the one it was.
  const newPaths = watchedIn(now, (branch, at) => {
    const from = paired.get(branch.id)?.pairs.get(at);
    return from === undefined ? `added ${String(at)}` : String(from);
  });
  const [old, held] = [inTurn(oldPaths, newPaths), inTurn(newPaths, oldPaths)];
  /** All a fall-off says but the step it leads to. */
  const saysOf = (fall: Fall): string => textOf({ ...fall, ...("next" in fall ? { next: true } : {}) });
  // One that went with its path is told of with it, but for a path aside whose steps still stand: nothing else tells.
  // One that came with its path is told itself, as the path's own line does not say it.
  const isToldGone = (on: string): boolean =>
    newPaths.has(on) || (was.asides ?? []).some(({ id, next }) => on === `aside:${id}` && after.steps.has(next));
  return [
    ...[...held].flatMap(([id, each]): FlowChange[] => {
      const from = old.get(id);
      if (from === undefined) return [{ change: "fall_added", fall: id }];
      const isWatching = from.on === each.on && from.first === each.first;
      const isSame = !led.has(id) && isWatching && saysOf(from.fall) === saysOf(each.fall);
      return isSame ? [] : [{ change: "fall_changed", fall: id }];
    }),
    ...[...old].flatMap(([id, each]): FlowChange[] =>
      held.has(id) || !isToldGone(each.on) ? [] : [{ change: "fall_removed", fall: id }],
    ),
  ];
}

/** What a draft changes of the version in force, in the order of its steps; empty where the two say the same. */
export function flowChanges(was: FlowDefinition, now: FlowDefinition): FlowChange[] {
  const both = pastMoved(was, now);
  const { before, after, moved, paired } = both;
  const led = ledElsewhere(both);
  const put = putOn(both, waysOf(both));
  const falls = new Set(led.flatMap((each) => ("fall" in each ? [each.fall] : [])));
  const skips = skipsOver(was, now);
  /** A step added or moved, with the way it was put on. */
  const placed = (change: "added" | "moved", step: string): FlowChange => ({
    change,
    step,
    on: put.get(step)?.on ?? null,
  });
  const only = (steps: readonly FlowStep[], other: Read): string[] =>
    steps.flatMap(({ id, kind }) => (kind === "end" || other.steps.get(id)?.kind === kind ? [] : [id]));
  return [
    ...only(now.steps, before).map((step) => placed("added", step)),
    ...only(was.steps, after).map((step): FlowChange => ({ change: "removed", step })),
    ...now.steps.flatMap((step): FlowChange[] => {
      const from = before.steps.get(step.id);
      if (from?.kind !== step.kind) return [];
      const paths = paired.get(step.id);
      return [
        ...partsOf(from, step).map((change): FlowChange => ({ change, step: step.id })),
        ...(skips.has(step.id) ? [{ change: "past" as const, step: step.id }] : []),
        ...(moved.has(step.id) ? [placed("moved", step.id)] : []),
        ...(step.kind === "branch" && paths !== undefined ? branchChanges(step, paths) : []),
      ];
    }),
    ...led.filter((each) => !("fall" in each)),
    ...asideChanges(both),
    ...fallChanges(both, falls),
  ];
}
