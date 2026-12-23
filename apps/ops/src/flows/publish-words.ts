// What a flow's draft changes and what stops it going live, each a line of words, for the drawer that publishes it.

import type { PublishFault } from "@rules/policy/flow-checks.ts";
import type { FlowChange } from "@rules/policy/flow-diff.ts";
import type { FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { drawers, editing } from "../content/flow-drawers.ts";
import { CHANGES, steps } from "../content/flows.ts";
import { afterWhat, fallTo, howLate, ifPast, stepName, tellApart, watchedWords } from "./drawer-words.ts";
import { allPaths, dropOf, pathOf, stepsIn, treeOf } from "./flow-tree.ts";
import { goesWords, lower, placeWords, waitWords, type FlowRead } from "./step-words.ts";

const { changes: copy, faults: wrong, checks: right, ours } = editing;

interface StepChange {
  readonly change: "until" | "goes" | "late" | "off" | "moved";
  readonly step: string;
}

const stepIn = ({ definition }: FlowRead, id: string): FlowStep | undefined =>
  definition.steps.find((step) => step.id === id);

const named = (flow: FlowRead, id: string): string => {
  const step = stepIn(flow, id);
  return step === undefined ? placeWords(flow, id) : stepName(flow, step);
};

function kindWords(flow: FlowRead, id: string): string {
  const step = stepIn(flow, id);
  if (step === undefined) return named(flow, id);
  const name = stepName(flow, step);
  return step.kind === "branch" ? copy.kinds.branch(name, step.paths.length + 1) : copy.kinds[step.kind](name);
}

/** One part of a step, as a version has it. */
function partWords(flow: FlowRead, { change, step: id }: StepChange): string {
  if (change === "moved") return copy.after(afterWhat(flow, id));
  const step = stepIn(flow, id);
  if (step?.kind === "message" && change === "goes") return lower(goesWords(flow, step));
  if (step?.kind === "message" && change === "late") return lower(howLate(flow, step));
  if (change !== "off" || step === undefined) return named(flow, id);
  return lower("off" in step && step.off === true ? drawers.off : drawers.on);
}

const pathLabel = (flow: FlowRead, step: string, key: number | "else"): string =>
  pathOf(treeOf(flow), `${step}:${String(key)}`)?.label ?? "";

/** Where a step, a branch's path or the flow's start leads now. */
function leadsWords(now: FlowRead, { step: id, path }: Extract<FlowChange, { change: "leads" }>): string {
  if (id === null) return copy.starts(named(now, now.definition.steps[0]?.id ?? ""));
  const step = stepIn(now, id);
  if (step?.kind === "branch") {
    const to = path === null ? step.otherwise : (step.paths[path]?.next ?? "");
    return copy.pathLeads(named(now, id), pathLabel(now, id, path ?? "else"), placeWords(now, to));
  }
  return copy.leads(named(now, id), placeWords(now, step !== undefined && "next" in step ? step.next : ""));
}

/** A wait by its place among the flow's, those that come at one time as one; "Wait" where it has no other. */
function whichWait(flow: FlowRead, id: string): string {
  const times = [
    ...new Set(flow.definition.steps.flatMap((step) => (step.kind === "wait" ? [waitWords(flow, step)] : []))),
  ];
  return (times.length > 1 ? copy.nth[times.indexOf(named(flow, id))] : undefined) ?? drawers.titles.wait;
}

/** Where a fall-off led and leads now, on the path it was on; null where it is on another, or waits for something else. */
function fallMoved(was: FlowRead, now: FlowRead, id: string): string | null {
  const [before, after] = [dropOf(treeOf(was), id), dropOf(treeOf(now), id)];
  if (before === null || after === null) return null;
  const { happens } = after.drop.fall;
  if (before.path?.id !== after.path?.id || before.drop.fall.happens !== happens) return null;
  const to = fallTo(now, after.drop);
  return copy.fallTo(CHANGES[happens], fallTo(was, before.drop), to === steps.nowhere ? lower(to) : copy.to(to));
}

function fallWords(flow: FlowRead, { change, fall: id }: Extract<FlowChange, { fall: string }>): string {
  const found = dropOf(treeOf(flow), id);
  if (found === null) return "";
  const happens = CHANGES[found.drop.fall.happens];
  if (change === "fall_added") return copy.fallAdded(happens);
  if (change === "fall_removed") return copy.fallRemoved(happens);
  return copy.fall(happens, watchedWords(flow, found.path), lower(fallTo(flow, found.drop)));
}

/** One change, from the version in force to the draft. */
export function changeWords(was: FlowRead, now: FlowRead, change: FlowChange): string {
  switch (change.change) {
    case "added":
      return copy.added(kindWords(now, change.step));
    case "removed":
      return copy.removed(kindWords(was, change.step));
    case "leads":
      return leadsWords(now, change);
    case "path_added":
      return copy.pathAdded(named(now, change.step), pathLabel(now, change.step, change.path));
    case "path_removed":
      return copy.pathRemoved(named(was, change.step), pathLabel(was, change.step, change.path));
    case "path_asks":
      return copy.pathAsks(named(now, change.step), pathLabel(now, change.step, change.path));
    case "paths_order":
      return copy.order(named(now, change.step));
    case "fall_removed":
      return fallWords(was, change);
    case "fall_changed":
      return fallMoved(was, now, change.fall) ?? fallWords(now, change);
    case "fall_added":
      return fallWords(now, change);
    case "aside_named": {
      const nameIn = ({ definition }: FlowRead): string =>
        definition.asides?.find(({ id }) => id === change.aside)?.name ?? "";
      return copy.now(copy.path, nameIn(was), nameIn(now));
    }
    case "aside_leads": {
      const aside = now.definition.asides?.find(({ id }) => id === change.aside);
      return copy.asideLeads(aside?.name ?? "", placeWords(now, aside?.next ?? ""));
    }
    case "past": {
      const pastIn = (flow: FlowRead): string => {
        const step = stepIn(flow, change.step);
        return (step?.kind === "wait" ? ifPast(flow, step) : null) ?? drawers.goesStraightOn;
      };
      return copy.now(copy.past(named(now, change.step)), lower(pastIn(was)), lower(pastIn(now)));
    }
    case "unless":
    case "call":
      return copy.call(named(now, change.step));
    case "until":
    case "goes":
    case "late":
    case "off":
    case "moved": {
      const what = change.change === "until" ? whichWait(was, change.step) : named(now, change.step);
      const part = { change: change.change, step: change.step };
      return copy.now(what, partWords(was, part), partWords(now, part));
    }
  }
}

/** Every change of a draft, a line each, so there are as many as the page counts. */
export const changesSaid = (was: FlowRead, now: FlowRead, changes: readonly FlowChange[]): string[] =>
  tellApart(
    now,
    changes.map((change) => ["step" in change ? change.step : null, changeWords(was, now, change)] as const),
  ).map(([, words]) => words);

/** The innermost path a step is on; none for one before any branch. */
const pathAround = (flow: FlowRead, id: string) =>
  allPaths(treeOf(flow)).findLast((path) => stepsIn(path.steps).some((step) => step.id === id));

export interface MessageStep {
  readonly template: string;
  readonly name: string;
}

/** Every message whose words are ours to approve, each once: a draft, or ones that never reached WhatsApp. */
export function stepsToApprove(flow: FlowRead, faults: readonly PublishFault[]): MessageStep[] {
  const found = faults.flatMap((fault) => {
    if (fault.check !== "words" || (fault.standing !== "draft" && fault.standing !== "not_received")) return [];
    const step = stepIn(flow, fault.step);
    return step?.kind === "message" ? [{ template: step.template, name: named(flow, step.id) }] : [];
  });
  return found.filter(({ template }, at) => found.findIndex((each) => each.template === template) === at);
}

/** The messages with a draft of ours, by name: one approval takes them all, so one line tells of them. */
const drafted = (flow: FlowRead, faults: readonly PublishFault[]): string[] => [
  ...new Set(
    faults.flatMap((each) => (each.check === "words" && each.standing === "draft" ? [named(flow, each.step)] : [])),
  ),
];

function faultWords(flow: FlowRead, fault: PublishFault, all: readonly PublishFault[]): string {
  switch (fault.check) {
    case "launches": {
      const path = pathAround(flow, fault.step);
      const message = named(flow, fault.step);
      return path === undefined ? wrong.launches(message) : wrong.launchesOn(message, path.label);
    }
    case "waits":
      return wrong.waits(named(flow, fault.step), named(flow, fault.before));
    case "nowhere": {
      if (fault.of === "step") return wrong.nowhere(named(flow, fault.id));
      if (fault.of === "aside") {
        return wrong.nowhere(flow.definition.asides?.find(({ id }) => id === fault.id)?.name ?? "");
      }
      const found = dropOf(treeOf(flow), fault.id);
      return found === null
        ? wrong.whole
        : wrong.fall(watchedWords(flow, found.path), CHANGES[found.drop.fall.happens]);
    }
    case "words":
      if (fault.standing === "draft") return wrong.words.draft(drafted(flow, all));
      return wrong.words[fault.standing](named(flow, fault.step));
    case "untrue": {
      const message = named(flow, fault.step);
      if (fault.wait === null) return wrong.untrueNow(message, fault.word);
      return wrong.untrue(message, fault.word, lower(named(flow, fault.wait)));
    }
    case "whole":
      return wrong.whole;
    case "unreached":
    case "approved":
      return wrong[fault.check](named(flow, fault.step));
  }
}

/** Which of the checks a fault fails; null for one that is only told where it is wrong. */
const CHECK_OF = {
  waits: "waits",
  launches: "launches",
  nowhere: "leads",
  unreached: "leads",
  whole: "leads",
  approved: "approved",
  words: "approved",
  untrue: null,
} as const satisfies Record<PublishFault["check"], keyof typeof right | null>;

export interface Check {
  readonly isMet: boolean;
  readonly words: string;
}

/** Every check in words: what is wrong first, then each that is met. */
export function checksOf(flow: FlowRead, faults: readonly PublishFault[]): Check[] {
  const failed = new Set<string | null>(faults.map(({ check }) => CHECK_OF[check]));
  const bad = [...new Set(faults.map((fault) => faultWords(flow, fault, faults)))];
  const held = faults.flatMap((fault) => (fault.check === "words" ? [fault.standing] : []));
  const isWithWhatsApp = held.length > 0 && held.every((each) => each === "approved" || each === "with_whatsapp");
  return [
    ...bad.map((words) => ({ isMet: false, words })),
    ...(isWithWhatsApp ? [{ isMet: true, words: ours }] : []),
    ...Object.entries(right).flatMap(([check, words]) => (failed.has(check) ? [] : [{ isMet: true, words }])),
  ];
}

/** The version in force beside the draft, both read as the page reads a flow. */
export const readAs = (flow: FlowRead, definition: FlowDefinition): FlowRead => ({ ...flow, definition });
