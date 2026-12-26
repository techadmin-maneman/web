// What a flow's draft changes and what stops it going live, each a line of words, for the drawer that publishes it.

import type { PublishFault } from "@rules/policy/flow-checks.ts";
import type { FlowChange, PutOn } from "@rules/policy/flow-diff.ts";
import { deniedIn } from "@rules/policy/flow-timing.ts";
import type { FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { timesNamed } from "@rules/policy/time-words.ts";
import { callSaid } from "../content/call-said.ts";
import { drawers, editing } from "../content/flow-drawers.ts";
import { CHANGES, steps, tree } from "../content/flows.ts";
import {
  afterWhat,
  comesAfter,
  fallTo,
  goalWords,
  howLate,
  ifPast,
  pathAround,
  placeCalled,
  putWords,
  skipWords,
  tellApart,
  watchedWords,
} from "./drawer-words.ts";
import { goneName } from "./branch-reads.ts";
import { dropOf, otherWay, pathOf, treeOf } from "./flow-tree.ts";
import type { FlowView } from "./flow-view.ts";
import { goesWords, lower, placeWords, waitWords, type FlowRead } from "./step-words.ts";
import type { ToApprove } from "./said.ts";

const { changes: copy, faults: wrong, checks: right, ours } = editing;

interface StepChange {
  readonly change: "until" | "goes" | "late" | "off";
  readonly step: string;
}

const stepIn = ({ definition }: FlowRead, id: string): FlowStep | undefined =>
  definition.steps.find((step) => step.id === id);

const named = (flow: FlowRead, id: string): string => placeCalled(flow, id) ?? placeWords(flow, id);

function kindWords(flow: FlowRead, id: string): string {
  const step = stepIn(flow, id);
  if (step === undefined) return named(flow, id);
  const name = named(flow, id);
  return step.kind === "branch" ? copy.kinds.branch(name, step.paths.length + 1) : copy.kinds[step.kind](name);
}

/** Each path of a branch, everyone else's last, by its words and where it leads. */
const pathsOf = (flow: FlowRead, { id, paths, otherwise }: Extract<FlowStep, { kind: "branch" }>) => [
  ...paths.map(({ next }, at) => [pathLabel(flow, id, at), goalWords(flow, next)] as const),
  [pathLabel(flow, id, "else"), goalWords(flow, otherwise)] as const,
];

/** A step added, by its kind and the place it was put; a wait with where it sends whoever it is past for. */
function addedWords(now: FlowRead, { step: id, on }: Extract<FlowChange, { on: PutOn | null }>): string {
  const step = stepIn(now, id);
  const past = step?.kind === "wait" && otherWay(step) !== null ? ifPast(now, step) : null;
  const kind = step?.kind === "branch" ? copy.pathsTo(kindWords(now, id), pathsOf(now, step)) : kindWords(now, id);
  const what = past === null ? kind : copy.waitPast(kind, lower(past));
  const place = on === null ? undefined : putWords(now, on);
  return place === undefined ? copy.added(what) : copy.addedAfter(place, what);
}

/** What something was and is now, by the first words that tell the two apart; that it changed, where none do. */
function nowWords(what: string, ...words: readonly (readonly [before: string, now: string])[]): string {
  const apart = words.find(([before, now]) => before !== now);
  return apart === undefined ? copy.changed(what) : copy.now(what, ...apart);
}

/** The path a step is on, by its branch's question; the flow's own where it is on none. */
function onPath(flow: FlowRead, id: string): string {
  const path = pathAround(flow, id);
  return path === undefined ? copy.after(afterWhat(flow, id)) : copy.after(watchedWords(flow, path));
}

/** Where a wait sends whoever it is past for, or for whom nothing came, by the step's name. */
function pastPlace(flow: FlowRead, id: string): string {
  const step = stepIn(flow, id);
  const to = step !== undefined && "next" in step ? (otherWay(step) ?? step.next) : "";
  return drawers.goesTo(goalWords(flow, to));
}

/** The step a wait or a call sends some elsewhere to; undefined where all go one way. */
function pastTo(flow: FlowRead, id: string): string | undefined {
  const step = stepIn(flow, id);
  return step === undefined ? undefined : (otherWay(step) ?? undefined);
}

/** The same as its drawer says it: that they go straight on, leave, or skip to the next wait. */
function pastWords(flow: FlowRead, id: string): string {
  const step = stepIn(flow, id);
  if (step === undefined || otherWay(step) === null) return lower(drawers.goesStraightOn);
  return lower((step.kind === "wait" ? ifPast(flow, step) : null) ?? pastPlace(flow, id));
}

/** Whether a wait is for a time, which may be past; one for something to come, or a call, may go unanswered. */
function isTimed(flow: FlowRead, id: string): boolean {
  const step = stepIn(flow, id);
  return step?.kind === "wait" && !("events" in step.until);
}

/** One part of a step, as a version has it. */
function partWords(flow: FlowRead, { change, step: id }: StepChange): string {
  const step = stepIn(flow, id);
  if (step?.kind === "message" && change === "goes") return lower(goesWords(flow, step));
  if (step?.kind === "message" && change === "late") return lower(howLate(flow, step));
  if (step?.kind === "wait") return waitWords(flow, step);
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
    return copy.pathLeads(named(now, id), pathLabel(now, id, path ?? "else"), goalWords(now, to));
  }
  return copy.leads(named(now, id), goalWords(now, step !== undefined && "next" in step ? step.next : ""));
}

/** A branch's path added, before which one it is asked where it is not the last, and where it leads. */
function pathAddedWords(now: FlowRead, id: string, path: number): string {
  const step = stepIn(now, id);
  const paths = step?.kind === "branch" ? step.paths : [];
  const [asks, label, to] = [named(now, id), pathLabel(now, id, path), goalWords(now, paths[path]?.next ?? "")];
  if (path >= paths.length - 1) return copy.pathAdded(asks, label, to);
  return copy.pathAddedBefore(asks, label, pathLabel(now, id, path + 1), to);
}

/** A wait by its place among the flow's, those that come at one time told apart; "Wait" where it has no other. */
function whichWait(flow: FlowRead, id: string): string {
  const waits = flow.definition.steps.flatMap((step) =>
    step.kind === "wait" ? [[step.id, waitWords(flow, step)] as const] : [],
  );
  const times = [...new Set(waits.map(([, time]) => time))];
  const placed = waits.map(([wait, time]) => [wait, copy.nth[times.indexOf(time)] ?? drawers.titles.wait] as const);
  if (waits.length < 2) return drawers.titles.wait;
  return tellApart(flow, placed).find(([wait]) => wait === id)?.[1] ?? drawers.titles.wait;
}

/** Where a fall-off led and leads now, on the path it was on; null where it is on another, or waits for something else. */
function fallMoved(was: FlowRead, now: FlowRead, id: string): string | null {
  const [before, after] = [dropOf(treeOf(was), id), dropOf(treeOf(now), id)];
  if (before === null || after === null) return null;
  const { happens } = after.drop.fall;
  if (before.path?.id !== after.path?.id || before.drop.fall.happens !== happens) return null;
  const [from, to] = [fallTo(was, before.drop), fallTo(now, after.drop)];
  if (from === to) return null;
  const on = watchedWords(now, after.path);
  return copy.fallTo(CHANGES[happens], on, from, to === steps.nowhere ? lower(to) : copy.to(to));
}

function fallWords(flow: FlowRead, { change, fall: id }: Extract<FlowChange, { fall: string }>): string {
  const found = dropOf(treeOf(flow), id);
  if (found === null) return "";
  const happens = CHANGES[found.drop.fall.happens];
  if (change === "fall_added") {
    return copy.fallAdded(happens, watchedWords(flow, found.path), lower(fallTo(flow, found.drop)));
  }
  if (change === "fall_removed") return copy.fallRemoved(happens, watchedWords(flow, found.path));
  return copy.fall(happens, watchedWords(flow, found.path), lower(fallTo(flow, found.drop)));
}

/** One change, from the version in force to the draft. */
export function changeWords(was: FlowRead, now: FlowRead, change: FlowChange): string {
  switch (change.change) {
    case "added":
      return addedWords(now, change);
    case "removed":
      return copy.removed(kindWords(was, change.step));
    case "leads":
      return leadsWords(now, change);
    case "path_added":
      return pathAddedWords(now, change.step, change.path);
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
      const [old, aside] = [was, now].map(({ definition }) => definition.asides?.find(({ id }) => id === change.aside));
      if (aside === undefined) return copy.removed(copy.aside(old?.name ?? ""));
      if (old === undefined) return copy.added(copy.aside(aside.name));
      return copy.asideLeads(aside.name, goalWords(now, aside.next));
    }
    case "past": {
      const name = named(now, change.step);
      const [before, after] = [was, now].map((flow) => pastTo(flow, change.step));
      if (after !== undefined && before === after) return copy.stillSkips(name, skipWords(now, after));
      return nowWords(
        isTimed(now, change.step) ? copy.past(name) : copy.unanswered(name, lower(tree.ifItDoesnt)),
        [pastWords(was, change.step), pastWords(now, change.step)],
        [pastPlace(was, change.step), pastPlace(now, change.step)],
        [drawers.goesTo(skipWords(was, before ?? "")), drawers.goesTo(skipWords(now, after ?? ""))],
      );
    }
    case "call_kind": {
      const [had, has] = [was, now].map((flow) => kindName(flow, change.step) ?? copy.noKind);
      return copy.now(kindWords(now, change.step), copy.kind(had ?? ""), has ?? "");
    }
    case "unless":
    case "call":
      return copy.changed(named(now, change.step));
    case "until":
    case "goes":
    case "late":
    case "off": {
      const what = change.change === "until" ? whichWait(was, change.step) : named(now, change.step);
      const part = { change: change.change, step: change.step };
      return nowWords(what, [partWords(was, part), partWords(now, part)]);
    }
    case "moved": {
      const place = (change.on === null ? undefined : putWords(now, change.on)) ?? afterWhat(now, change.step);
      return nowWords(
        named(now, change.step),
        [copy.after(comesAfter(was, change.step)), copy.after(place)],
        [onPath(was, change.step), onPath(now, change.step)],
      );
    }
  }
}

/** Every change of a draft, a line each, so there are as many as the page counts. */
export const changesSaid = (was: FlowRead, now: FlowRead, changes: readonly FlowChange[]): string[] =>
  tellApart(
    now,
    changes.map((change) => ["step" in change ? change.step : null, changeWords(was, now, change)] as const),
  ).map(([, words]) => words);

/** Every message and call whose words are ours to approve, each once: a draft, or ones that never reached WhatsApp. */
export function stepsToApprove(flow: FlowRead, faults: readonly PublishFault[]): ToApprove[] {
  const found = faults.flatMap((fault): ToApprove[] => {
    if (fault.check !== "new_words" || (fault.standing !== "draft" && fault.standing !== "not_received")) return [];
    const step = stepIn(flow, fault.step);
    if (step?.kind === "message") return [{ template: step.template, name: named(flow, step.id) }];
    return step?.kind === "call" ? [{ call: { id: flow.id, step: step.id }, name: named(flow, step.id) }] : [];
  });
  const which = (each: ToApprove): string => ("call" in each ? each.call.step : each.template);
  return found.filter((each, at) => found.findIndex((other) => which(other) === which(each)) === at);
}

/** The messages with a draft of ours, by name: one approval takes them all, so one line tells of them. */
const drafted = (flow: FlowRead, faults: readonly PublishFault[]): string[] => [
  ...new Set(
    faults.flatMap((each) => (each.check === "new_words" && each.standing === "draft" ? [named(flow, each.step)] : [])),
  ),
];

/** The name of a call's kind; null where it has none that is there. */
export function kindName({ definition, call_kinds: kinds = [] }: FlowRead, call: string): string | null {
  const step = definition.steps.find(({ id }) => id === call);
  return step?.kind === "call" ? (kinds.find(({ id }) => id === step.call_kind)?.name ?? null) : null;
}

function faultWords(flow: FlowRead, fault: PublishFault, all: readonly PublishFault[] = []): string {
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
    case "new_words":
      if (fault.standing === "draft") return wrong.newWords.draft(drafted(flow, all));
      return wrong.newWords[fault.standing](named(flow, fault.step));
    case "untrue": {
      const message = named(flow, fault.step);
      if (fault.wait === null) return wrong.untrueNow(message, fault.word);
      return wrong.untrue(message, fault.word, lower(named(flow, fault.wait)));
    }
    case "whole":
      return wrong.whole;
    case "empty":
      return wrong.empty;
    case "no_kind":
      return flow.call_kinds?.length === 0 ? `${callSaid.kind.unapproved}.` : wrong.noKind(named(flow, fault.step));
    case "answer_gone":
      return wrong.answerGone(named(flow, fault.call), kindName(flow, fault.call) ?? "", {
        answer: goneName(flow, fault.answer) ?? fault.answer,
        choice: fault.choice,
      });
    case "calls_off":
      return wrong.callsOff;
    case "day": {
      const isMessage = flow.definition.steps.some(({ id, kind }) => id === fault.step && kind === "message");
      return (isMessage ? wrong.until : wrong.day)(named(flow, fault.step));
    }
    case "unreached":
    case "approved":
    case "words":
      return wrong[fault.check](named(flow, fault.step));
  }
}

/**
 * Why the flow open denies words to be approved, as its publish check says it, or, of ones to be gone back to, as `tell`
 * says it; null where another flow does.
 */
export function deniedWords(
  flow: FlowView,
  message: string,
  texts: readonly string[],
  tell?: (word: string, goes: string) => string,
): string | null {
  const inForce = flow.versions.find(({ version }) => version === flow.version)?.definition ?? null;
  if (inForce === null) return null;
  const denied = deniedIn(inForce, message, texts.flatMap(timesNamed));
  if (denied === null) return null;
  const shown = readAs(flow, inForce);
  if (tell !== undefined && denied.wait !== null) return tell(denied.word, lower(named(shown, denied.wait)));
  return faultWords(shown, { check: "untrue", ...denied });
}

/** Which of the checks a fault fails; null for one that is only told where it is wrong. */
const CHECK_OF = {
  empty: "leads",
  day: "waits",
  waits: "waits",
  launches: "launches",
  nowhere: "leads",
  unreached: "leads",
  whole: "leads",
  approved: "approved",
  words: "approved",
  new_words: "approved",
  no_kind: "kinds",
  answer_gone: "kinds",
  calls_off: null,
  untrue: null,
} as const satisfies Record<PublishFault["check"], keyof typeof right | null>;

export interface Check {
  readonly isMet: boolean;
  readonly words: string;
  /** Whether it leads to where a kind of call is approved. */
  readonly leads?: boolean;
}

/** Every check in words: what is wrong first, then each that is met. */
export function checksOf(flow: FlowRead, faults: readonly PublishFault[]): Check[] {
  const failed = new Set<string | null>(faults.map(({ check }) => CHECK_OF[check]));
  if (!flow.definition.steps.some(({ kind }) => kind === "call")) failed.add("kinds");
  const bad = [...new Set(faults.map((fault) => faultWords(flow, fault, faults)))];
  // With nothing to send, no other check has anything to tell of.
  if (faults.some(({ check }) => check === "empty")) return bad.map((words) => ({ isMet: false, words }));
  const held = faults.flatMap((fault) => (fault.check === "new_words" ? [fault.standing] : []));
  const isWithWhatsApp = held.length > 0 && held.every((each) => each === "approved" || each === "with_whatsapp");
  return [
    ...bad.map((words) => ({ isMet: false, words, ...(words === `${callSaid.kind.unapproved}.` && { leads: true }) })),
    ...(isWithWhatsApp ? [{ isMet: true, words: ours }] : []),
    ...Object.entries(right).flatMap(([check, words]) => (failed.has(check) ? [] : [{ isMet: true, words }])),
  ];
}

/** The version in force beside the draft, both read as the page reads a flow. */
export const readAs = (flow: FlowRead, definition: FlowDefinition): FlowRead => ({ ...flow, definition });
