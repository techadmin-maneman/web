// What the drawers of a flow's page say of a step, a path or a fall-off, put together from the flow and the page's words
// (../content/flow-drawers.ts): why it is locked, what it comes after and where it leads.

import type { PutOn } from "@rules/policy/flow-diff.ts";
import { fallsOf, reachedFrom, type Fall, type FlowDefinition, type FlowStep } from "@rules/policy/flows.ts";
import { CHANGES, flowPage } from "../content/flows.ts";
import { drawers as copy, editing } from "../content/flow-drawers.ts";
import {
  allPaths,
  otherWay,
  pathOf,
  pathsAround,
  stepsIn,
  stopsHere,
  treeOf,
  type Drop,
  type FlowTree,
  type Path,
  type TreeNode,
} from "./flow-tree.ts";
import { standsAt, waitAhead } from "./flow-ways.ts";
import { lockOf, type FlowView } from "./flow-view.ts";
import { askWords, lateWords, lower, nameWords, placeWords, upper, waitWords, type FlowRead } from "./step-words.ts";

type Of<Kind extends FlowStep["kind"]> = Extract<FlowStep, { kind: Kind }>;

/** A step by its own name: a message's, a wait's length, a branch's question. */
function stepName(flow: FlowRead, step: FlowStep): string {
  if (step.kind === "wait") return waitWords(flow, step);
  if (step.kind === "branch") return askWords(flow, step.id);
  return step.kind === "end" ? placeWords(flow, step.id) : nameWords(flow, step);
}

/** Why a step may not be changed, or its time and place; null where it may. */
export function lockNote(flow: FlowView, step: FlowStep): string | null {
  if (flow.locked || flow.step_locks === null) return copy.locks.flow(flow.name);
  const lock = lockOf(flow, step.id);
  if (lock === null) return null;
  if (lock === "place") return copy.locks.place;
  if (step.kind !== "message") return copy.locks.others;
  return flow.id === "day" && step.id === "arrived" ? copy.locks.arrived : copy.locks.money;
}

/**
 * The messages whose words a changed step makes untrue, which hold the draft from going live; null for none. The step is
 * the wait before them, or the message itself where its own hour, or how late it may go, is what changed.
 */
export function untrueNote(flow: FlowView, step: string): string | null {
  const says = (flow.draft_state?.faults ?? []).flatMap((fault) => {
    const isBy = fault.check === "untrue" && (fault.wait ?? fault.step) === step;
    const message = isBy && flow.definition.steps.find(byId(fault.step));
    return message ? [copy.untrue.says(stepName(flow, message), fault.word)] : [];
  });
  return says.length === 0 ? null : [...says, copy.untrue.change(says.length)].join(" ");
}

const byId =
  (id: string) =>
  (step: FlowStep): boolean =>
    step.id === id;

/** The steps one leads to straight on. */
function leadsTo(step: FlowStep): readonly (string | null)[] {
  if (step.kind === "end") return [];
  return step.kind === "branch" ? [...step.paths.map(({ next }) => next), step.otherwise] : [step.next, otherWay(step)];
}

/** The nearest step that every way to this one passes, which is where the ways that meet at it parted. */
function partedAt(steps: readonly FlowStep[], id: string): FlowStep | undefined {
  /** The steps on the ways to this one, nearest first, a step left out with all that lead here by it alone. */
  const waysHere = (without?: FlowStep): FlowStep[] => {
    const found: FlowStep[] = [];
    const left = [id];
    for (let at = left.shift(); at !== undefined; at = left.shift()) {
      const next = at;
      const before = steps.filter((step) => step !== without && !found.includes(step) && leadsTo(step).includes(next));
      found.push(...before);
      left.push(...before.map((step) => step.id));
    }
    return found;
  };
  const isStart = (step: FlowStep): boolean => !steps.some((each) => leadsTo(each).includes(step.id));
  return waysHere().find((step) => !waysHere(step).some(isStart));
}

/** What a step comes after, of the steps that lead to it: where they differ, the branch they parted at. */
function afterStep(flow: FlowRead, id: string): string | null {
  const { steps } = flow.definition;
  const before = steps.filter((step) => leadsTo(step).includes(id));
  const [first] = before;
  if (first === undefined) return null;
  if (new Set(before.map((step) => stepName(flow, step))).size === 1) return stepName(flow, first);
  const parted = partedAt(steps, id);
  // A message some are sent on the way, where the others come straight on, is what the step follows.
  const [only, ...others] = before.filter((step) => step !== parted);
  return stepName(flow, only?.kind === "message" && others.length === 0 ? only : (parted ?? first));
}

/** The one thing a step comes after: the step before it, else the path or the fall-off that leads to it. */
export function afterWhat(flow: FlowRead, id: string): string {
  const { steps, asides = [], falls = [] } = flow.definition;
  if (steps[0]?.id === id) return copy.theStart;
  const before = afterStep(flow, id);
  if (before !== null) return before;
  const aside = asides.find(({ next }) => next === id);
  if (aside !== undefined) return aside.name;
  const ofBranches = steps.flatMap((step) =>
    step.kind === "branch" ? [...step.paths.flatMap((path) => path.falls ?? []), ...(step.else_falls ?? [])] : [],
  );
  const fall = [...falls, ...asides.flatMap((each) => each.falls), ...ofBranches].find(
    (each) => "next" in each && each.next === id,
  );
  return fall === undefined ? copy.nothing : CHANGES[fall.happens];
}

/**
 * Every place a step can be put (./flow-ways.ts), each by its words: the start, after a step, first on a path, or first
 * of a fall-off's own steps.
 */
export function placesIn(flow: FlowRead, tree: FlowTree): (readonly [place: string, words: string])[] {
  const steps = flow.definition.steps.filter(({ kind }) => kind !== "end");
  const names = new Map(
    tellApart(
      flow,
      steps.map((step) => [step.id, stepName(flow, step)] as const),
    ),
  );
  /** A path by its step's name as that is told from another's. */
  const onPath = (path: Path) => {
    const name = names.get(path.id.split(":")[0] ?? "");
    return [`path:${path.id}`, name === undefined ? watchedWords(flow, path) : `${name} ${path.label}`] as const;
  };
  const paths = allPaths(tree);
  const falls = [...tree.falls, ...paths.flatMap((path) => path.falls)].filter(({ steps }) => steps !== null);
  return tellApart(flow, [
    ["start", copy.theStart] as const,
    ...flow.definition.steps.flatMap((step) =>
      step.kind === "end"
        ? []
        : [
            [step.id, stepName(flow, step)] as const,
            ...paths.filter(({ id }) => id.startsWith(`${step.id}:`)).map(onPath),
          ],
    ),
    ...tree.asides.map((path) => onPath(path)),
    ...falls.map(({ fall }) => [`fall:${fall.id}`, CHANGES[fall.happens]] as const),
  ]);
}

/**
 * Steps with their words, those that read the same each with the path it is first on, by the path's own name where it
 * is on several, or the step it follows; and those that still do with the branch that path is of, or the path they are on.
 */
export function tellApart<Told extends readonly [step: string | null, words: string]>(
  flow: FlowRead,
  said: readonly Told[],
): (readonly [Told[0], string])[] {
  const isAlone = (all: readonly (readonly [unknown, string])[]) => {
    const times = Map.groupBy(all, ([, words]) => words);
    return (words: string) => times.get(words)?.length === 1;
  };
  const isTold = isAlone(said);
  if (said.every(([, words]) => isTold(words))) return [...said];
  const firstOn = Map.groupBy(allPaths(treeOf(flow)), ({ to }) => to);
  const kinds = new Map(flow.definition.steps.map((step) => [step.id, step.kind]));
  const by = (watched: (path: Path) => string, around: (id: string) => Path | undefined = () => undefined) =>
    said.map(([id, words]) => {
      const isStep = id !== null && kinds.has(id) && kinds.get(id) !== "end";
      if (!isStep || isTold(words)) return [id, words] as const;
      const paths = firstOn.get(id) ?? [];
      const path =
        paths.find(({ label }) => label === placeWords(flow, id)) ??
        paths.findLast((each) => !each.id.endsWith(":past")) ??
        paths.at(-1) ??
        around(id);
      return [id, copy.told(words, path === undefined ? afterWhat(flow, id) : watched(path))] as const;
    });
  const told = by(({ label }) => label);
  const isToldNow = isAlone(told);
  if (told.every(([, words]) => isToldNow(words))) return told;
  const whole = by(
    (path) => watchedWords(flow, path),
    (id) => pathAround(flow, id),
  );
  return told.map((each, at) => (isToldNow(each[1]) ? each : (whole[at] ?? each)));
}

/** The innermost path a step is on; none for one before any branch. */
export const pathAround = (flow: FlowRead, id: string): Path | undefined =>
  allPaths(treeOf(flow)).findLast((path) => stepsIn(path.steps).some((step) => step.id === id));

const PLACES = new WeakMap<FlowRead, ReadonlyMap<string, string>>();

function placesCalled(flow: FlowRead): ReadonlyMap<string, string> {
  const places = PLACES.get(flow) ?? new Map(placesIn(flow, treeOf(flow)));
  PLACES.set(flow, places);
  return places;
}

/** A place a step can be put, by the words it is chosen by: a step by its id, those that read the same told apart. */
export const placeCalled = (flow: FlowRead, place: string): string | undefined => placesCalled(flow).get(place);

/** The place a step was put on, as its drawer names it. */
export function putWords(flow: FlowRead, on: PutOn): string | undefined {
  if ("aside" in on) return placeCalled(flow, `path:aside:${on.aside}`);
  if ("fall" in on) return placeCalled(flow, `fall:${on.fall}`);
  if (on.step === null) return placeCalled(flow, "start");
  const path = on.path ?? (flow.definition.steps.find(({ id }) => id === on.step)?.kind === "branch" ? "else" : null);
  return placeCalled(flow, path === null ? on.step : `path:${on.step}:${String(path)}`);
}

/** Every way to a step, that of whoever a wait is past for included. */
function placesOf({ definition: { steps, asides = [] } }: FlowRead, id: string): PutOn[] {
  return [
    ...(steps[0]?.id === id ? [{ step: null, path: null }] : []),
    ...steps.flatMap((step): PutOn[] => {
      if (step.kind === "end") return [];
      if (step.kind !== "branch") {
        return [
          ...(step.next === id ? [{ step: step.id, path: null }] : []),
          ...(otherWay(step) === id ? [{ step: step.id, path: "past" as const }] : []),
        ];
      }
      const paths = step.paths.flatMap(({ next }, path) => (next === id ? [{ step: step.id, path }] : []));
      return [...paths, ...(step.otherwise === id ? [{ step: step.id, path: null }] : [])];
    }),
    ...asides.flatMap(({ id: aside, next }) => (next === id ? [{ aside }] : [])),
  ];
}

/**
 * What a step comes after, by the name that place is chosen by: the place all who come to it come by, or, where that is
 * no one place, each way there, in quotes as the names hold commas of their own.
 */
export function comesAfter(flow: FlowRead, id: string): string {
  const place = [...placesCalled(flow)].find(([each]) => standsAt(flow, id, each));
  if (place !== undefined) return place[1];
  const ways = placesOf(flow, id).flatMap((on) => putWords(flow, on) ?? []);
  return ways.length > 1 ? copy.each(ways) : afterWhat(flow, id);
}

/** Where a way leads: by the path it is first on, or, where that or its own words are another's too, as a place is. */
export function goalWords(flow: FlowRead, id: string): string {
  const words = placeWords(flow, id);
  const isAlike = flow.definition.steps.some(
    (step) => step.id !== id && [placeWords(flow, step.id), stepName(flow, step)].includes(words),
  );
  return (isAlike ? placeCalled(flow, id) : undefined) ?? words;
}

/** The steps a way may lead to: of the ends of one outcome, which all do the same, the one it leads to now or the first. */
export function goals(steps: readonly FlowStep[], now?: string): FlowStep[] {
  const ends = steps
    .filter((step) => step.kind === "end")
    .toSorted((a, b) => Number(b.id === now) - Number(a.id === now));
  return steps.filter(
    (step) => step.kind !== "end" || ends.find(({ outcome }) => outcome === step.outcome)?.id === step.id,
  );
}

/** The steps after one, each by its words: a flow never goes back. `now` is the one led to now. */
export function laterThan(flow: FlowRead, from: string, now?: string): (readonly [step: string, words: string])[] {
  const later = reachedFrom(new Map(flow.definition.steps.map((step) => [step.id, step])), from);
  // Those ahead first: among a fall-off's own steps the end ahead is its own, not the flow's.
  const ahead = flow.definition.steps.filter(({ id }) => later.has(id));
  return goals(ahead, now).map(({ id }) => [id, goalWords(flow, id)]);
}

/** How late a message may still go, as a row of its own. */
export function howLate(flow: FlowRead, step: Of<"message">): string {
  const late = lateWords(flow, step);
  return late === null ? copy.whenever : upper(late.replace(/^or /, ""));
}

/**
 * The wait a skip leads to, by its time, and by what it follows where another comes then: "Already past" is the skip
 * itself. Those that follow the same go by their places.
 */
export function skipWords(flow: FlowRead, id: string): string {
  const { steps } = flow.definition;
  const timeOf = (step: FlowStep | undefined) => (step?.kind === "wait" ? waitWords(flow, step) : null);
  const time = timeOf(steps.find((step) => step.id === id));
  if (time === null) return goalWords(flow, id);
  const others = steps.filter((step) => step.id !== id && timeOf(step) === time);
  if (others.length === 0) return time;
  const follows = afterWhat(flow, id);
  const isAlike = others.some((step) => afterWhat(flow, step.id) === follows);
  return (isAlike ? placeCalled(flow, id) : undefined) ?? copy.told(time, follows);
}

/** Whether a wait skips to the one that everyone who goes on from it comes to next. */
export const skipsToNext = ({ definition }: FlowRead, step: Of<"wait">): boolean =>
  otherWay(step) === waitAhead(definition, step.next);

/** Where someone goes whose time had come already; null for a wait of no time. */
export function ifPast(flow: FlowRead, step: Of<"wait">): string | null {
  if ("events" in step.until) return null;
  const other = otherWay(step);
  if (other === null) return copy.goesStraightOn;
  const to = flow.definition.steps.find(({ id }) => id === other);
  if (to?.kind === "end") return copy.leaves;
  if (to?.kind !== "wait") return copy.goTo(placeWords(flow, other));
  return skipsToNext(flow, step) ? copy.skips : copy.skipsTo(skipWords(flow, other));
}

/** Where a path leads once its steps are done, for the middle of a line. */
function onwards(flow: FlowRead, { steps }: Path): string {
  const last = steps.at(-1);
  if (last === undefined || !stopsHere(steps)) return copy.goesOn;
  if (last.kind === "jump") return copy.goesTo(goalWords(flow, last.id));
  if (last.kind === "step") return copy.splitsAgain;
  const isDone = flow.definition.steps.some(
    (step) => step.id === last.id && step.kind === "end" && step.outcome === "done",
  );
  return isDone ? copy.ends : lower(last.words);
}

/** A path in one line, under its condition: "1 step · 1 fall-off · goes on". */
export function pathLine(flow: FlowRead, path: Path): string {
  const steps = stepsIn(path.steps).length;
  const parts = [
    ...(steps === 0 ? [] : [copy.stepCount(steps)]),
    ...(path.falls.length === 0 ? [] : [copy.fallOffCount(path.falls.length)]),
  ];
  return parts.length === 0 ? upper(onwards(flow, path)) : [...parts, onwards(flow, path)].join(" · ");
}

/** Where a path leads once its steps are done, as a row of its own: an end or a step by its name. */
export function thenWords(flow: FlowRead, path: Path): string {
  const last = path.steps.at(-1);
  if (last?.kind === "end") return last.words;
  return last?.kind === "jump" ? goalWords(flow, last.id) : upper(onwards(flow, path));
}

/** What a fall-off watches: the whole flow, a path aside, or a branch's path by its question. */
export function watchedWords(flow: FlowRead, path: Path | null): string {
  if (path === null) return copy.wholeFlow;
  if (path.id.startsWith("aside:")) return path.label;
  const step = flow.definition.steps.find(({ id }) => id === path.id.split(":")[0]);
  return step === undefined ? path.label : `${stepName(flow, step)} ${path.label}`;
}

/** Where a fall-off leads, by the drawer that says it. */
export function fallTo(flow: FlowRead, { fall, steps }: Drop): string {
  if (steps !== null) return copy.ownSteps;
  return "back" in fall ? copy.whereTheyWere : goalWords(flow, fall.next);
}

/** The same, under a fall-off's name in its path's drawer. */
export function fallLine(flow: FlowRead, drop: Drop): string {
  if (drop.steps !== null) return copy.ownSteps;
  return "back" in drop.fall ? copy.goBack : copy.goTo(goalWords(flow, drop.fall.next));
}

/** What ends the flow wherever someone stands in it. */
export function endsIf({ definition: { falls = [], steps } }: FlowRead): string {
  const isEnd = (fall: Fall): boolean =>
    "next" in fall && steps.some(({ id, kind }) => id === fall.next && kind === "end");
  const said = falls.filter(isEnd).map(({ happens }) => CHANGES[happens]);
  return said.map((words, at) => (at === 0 ? words : lower(words))).join(", or ") || copy.nothing;
}

/** The fall-offs that lead to a path aside. */
export const comingTo = ({ falls }: FlowTree, path: Path): readonly Drop[] =>
  falls.filter(({ fall }) => "next" in fall && fall.next === path.to);

/** How many steps an edit takes out; where the flow ends is none. */
export function stepsGone(was: FlowDefinition, now: FlowDefinition): number {
  const left = new Set(now.steps.map(({ id }) => id));
  return was.steps.filter(({ id, kind }) => kind !== "end" && !left.has(id)).length;
}

/** What goes with a step, and who is still sent it: the first of these that holds. */
export function removingWords(was: FlowDefinition, now: FlowDefinition, id: string): string {
  const others = stepsGone(was, now) - 1;
  if (others > 0) return editing.remove.withIt(others);
  const led = fallsOf(now).filter((fall) => "next" in fall && fall.next === id).length;
  if (led > 0) return editing.remove.led(led);
  const step = was.steps.find((each) => each.id === id);
  return step?.kind === "message" || step?.kind === "call" ? editing.remove.stillGet : editing.remove.stillThere;
}

/** What the line that joins a message to a call right after it says: whether a reply stops the call. */
export function betweenWords(tree: FlowTree, was: TreeNode | undefined, now: TreeNode): string | null {
  if (was?.kind !== "step" || was.step.kind !== "message" || now.kind !== "step" || now.step.kind !== "call")
    return null;
  const around = pathsAround(tree, now.id).flatMap((id) => pathOf(tree, id)?.falls ?? []);
  const stops = [...tree.falls, ...around].some(({ fall }) => fall.happens === "replied");
  return stops ? flowPage.unlessReply : flowPage.rightAfter;
}
