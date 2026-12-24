// Which waits each job serves (docs/decisions/0439-the-flow-engine.md): those its source lists, and each wait ops added
// or set to a time of its own, by the source of the listed wait nearest to it.

import { countsFromStep, waitsBefore } from "../../policy/flow-place.ts";
import { isBranch, isEnd, isWait, type Action, type Wait, type Walkable } from "../../policy/flow-walk.ts";
import type { FlowToRun, Pass, Source } from "./pass.ts";
import { TIMED_SOURCES } from "./sources.ts";

type Steps = Walkable["steps"];

/** A wait as a source serves it: by the moment its runs are kept with, or by the runs that stand at it. */
export interface Served {
  readonly wait: string;
  readonly by: "moment" | "standing";
}

/** The waits something is judged by, as they stand in the list. One that counts from a call follows its result instead. */
function judging(steps: Steps): Wait[] {
  const does = steps.filter((step): step is Action => !isWait(step) && !isBranch(step) && !isEnd(step));
  const found = new Set(does.flatMap(({ id }) => waitsBefore({ steps }, id)));
  const calls = new Set(does.filter((step) => step.longest !== undefined).map(({ id }) => id));
  return steps.filter(
    (step): step is Wait => isWait(step) && found.has(step) && !calls.has(countsFromStep(step) ?? ""),
  );
}

function nextsOf(step: Steps[number]): (string | undefined)[] {
  if (isEnd(step)) return [];
  if (isBranch(step)) return [...step.paths.map(({ next }) => next), step.otherwise];
  if (!isWait(step)) return [step.next, step.if_none];
  return [step.next, "events" in step.until ? (step.until.if_none ?? undefined) : step.until.if_past];
}

/** The first of some waits met from one, a step further at a time; `to` gives the steps beside each. */
function nearest(from: string, listed: ReadonlySet<string>, to: (id: string) => readonly string[]): string | undefined {
  const met = new Set([from]);
  for (const id of met) {
    if (id !== from && listed.has(id)) return id;
    for (const next of to(id)) met.add(next);
  }
  return undefined;
}

/** The listed wait whose source serves another: the nearest before it, else after it; none where neither is there. */
function besideOf(steps: Steps, wait: string, listed: ReadonlySet<string>): string | undefined {
  const after = (id: string) =>
    steps.filter((step) => step.id === id).flatMap((step) => nextsOf(step).filter((next) => next !== undefined));
  const before = (id: string) => steps.filter((step) => nextsOf(step).includes(id)).map((step) => step.id);
  return nearest(wait, listed, before) ?? nearest(wait, listed, after);
}

/** Every source of the flow one is of, itself first. */
export const sourcesOf = (source: Source): Source[] => [
  source,
  ...TIMED_SOURCES.filter((each) => each !== source && each.flow === source.flow),
];

/** The waits a source serves over the versions runs are on, those of the version in force first. */
export function servedBy(pass: Pass, flow: FlowToRun, source: Source): Served[] {
  const listed = new Set(sourcesOf(source).flatMap(({ waits }) => waits));
  // The step done by the write that starts a run is counted from by the run's own moment.
  const known = source.reads(pass, () => "NULL").known?.step;
  const versions = [...flow.versions].toSorted(([a], [b]) => Number(b === flow.version) - Number(a === flow.version));
  const found = versions.flatMap(([, { steps }]) =>
    judging(steps).flatMap((wait): Served[] => {
      const beside = listed.has(wait.id) ? wait.id : besideOf(steps, wait.id, listed);
      if (beside !== undefined && !source.waits.includes(beside)) return [];
      const from = countsFromStep(wait);
      return [{ wait: wait.id, by: from === null || from === known ? "moment" : "standing" }];
    }),
  );
  return [...new Map(found.map((each) => [`${each.wait} ${each.by}`, each])).values()];
}
