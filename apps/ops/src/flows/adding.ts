// What may be added at a place in a flow, for its page's menus and their drawers (./AddMenu.tsx, ./AddDrawer.tsx): each
// kind only where the flow would take one. A place is as ./flow-ways.ts names it.

import { answersOf, changesOf } from "@rules/policy/flow-answers.ts";
import type { Fall, FlowDefinition } from "@rules/policy/flows.ts";
import { asksFor, type Condition } from "./conditions.ts";
import { goals, laterThan, placesIn } from "./drawer-words.ts";
import type { Editing } from "./editing.ts";
import {
  BACK,
  branchAdded,
  callAdded,
  countedAt,
  endedAt,
  fallAdded,
  freshId,
  latesOf,
  messageAdded,
  ON,
  OWN,
  pastTo,
  stepsBefore,
  waitAdded,
  type Counted,
  type IfPast,
  type NewMessage,
} from "./flow-edit.ts";
import { pathsAround, type FlowTree } from "./flow-tree.ts";
import { comesByFall, openingAt, watchable } from "./flow-ways.ts";
import type { FlowRead } from "./step-words.ts";

export type AddKind = "message" | "call" | "wait" | "branch" | "fall" | "end";
export interface Adding {
  readonly kind: AddKind;
  readonly place: string;
  /** An end whose place is still to be chosen, as on a phone, which has one button for the whole flow. */
  readonly isOpen?: true;
}

/** What is asked of a flow to add to it. */
export interface AddTo {
  readonly flow: FlowRead;
  readonly tree: FlowTree;
  readonly editing: Editing;
}

/** The step a place comes after: of a path, its branch. */
const stepAt = (place: string): string => /^path:([^:]+):/.exec(place)?.[1] ?? place;

/** What a new wait at a place may count from; of a path, by the messages on the way to its branch. */
export const countsAt = ({ definition }: FlowRead, place: string): Counted[] =>
  countedAt(definition, place, stepAt(place));

/** Where someone may go whose time had come already: on, and elsewhere only where that is not what comes next anyway. */
export function pastsAt(flow: FlowRead, place: string): IfPast[] {
  const next = openingAt(flow, place)?.now;
  if (next === undefined) return ["on"];
  const elsewhere = (["skip", "end"] as const).filter((past) => {
    const to = pastTo(flow.definition, next, past);
    return to !== undefined && to !== next;
  });
  return ["on", ...elsewhere];
}

/** Every condition a new branch at a place may ask. */
export function asksOf(flow: FlowRead, place: string): Condition[] {
  const at = stepAt(place);
  const steps = flow.definition.steps.filter(({ id }) => id === at);
  return asksFor(flow, { id: "", paths: [] }, -1, [...stepsBefore(flow.definition, at), ...steps]);
}

/** The steps a new branch's path may lead to, past the one it would go on to. */
export function leadsAt(flow: FlowRead, place: string): (readonly [step: string, words: string])[] {
  const next = openingAt(flow, place)?.now;
  return next === undefined ? [] : laterThan(flow, next);
}

/** What a new fall-off of a part of the flow may watch for: what none there does already. */
export function changesAt({ definition, id }: FlowRead, at: string): Fall["happens"][] {
  const [head = "", key = ""] = at.split(":");
  const branch = definition.steps.find((step) => step.id === head);
  const its = (): readonly Fall[] | undefined => {
    if (at === "flow") return definition.falls;
    if (head === "aside") return definition.asides?.find((each) => each.id === key)?.falls;
    if (branch?.kind !== "branch") return undefined;
    return key === "else" ? branch.else_falls : branch.paths[Number(key)]?.falls;
  };
  const watched = new Set((its() ?? []).map(({ happens }) => happens));
  return changesOf(id).filter((change) => !watched.has(change));
}

/** Where a new fall-off of a part of the flow may lead, by the keys ./flow-edit.ts gives them. */
export const goesAt = (flow: FlowRead, at: string): string[] => [
  ...(comesByFall(flow.definition, at) ? [BACK] : []),
  OWN,
  ...goals(flow.definition.steps).map(({ id }) => id),
];

/** The part of the flow a fall-off asked for at a place would watch: the nearest path around it, else the whole flow. */
export function watchedAt({ flow, tree }: Omit<AddTo, "editing">, place: string): string {
  const parts = watchable(flow.definition);
  if (place.startsWith("path:")) return place.slice("path:".length);
  return pathsAround(tree, place).findLast((path) => parts.includes(path)) ?? parts[0] ?? "flow";
}

/** The parts of the flow that could have another fall-off. */
export function partsOpen({ flow, editing }: Omit<AddTo, "tree">): string[] {
  const ids = { fall: freshId("fall", editing.versions), end: freshId("end", editing.versions) };
  return watchable(flow.definition).filter((at) => {
    const [happens] = changesAt(flow, at);
    return happens !== undefined && editing.allows(fallAdded(flow.definition, { at, happens, to: OWN }, ids));
  });
}

/** What a new wait there may count from and be taken. */
export function countsOpen({ flow, editing }: Omit<AddTo, "tree">, place: string): Counted[] {
  const id = freshId("wait", editing.versions);
  return countsAt(flow, place).filter((counted) =>
    editing.allows(waitAdded(flow, place, { id, counted, past: "on", unit: "days", many: 1 })),
  );
}

/** A message ops are yet to write, as it would stand at a place. */
function blankMessage({ flow, editing }: Omit<AddTo, "tree">, place: string, goes: NewMessage["goes"]) {
  const id = freshId("message", editing.versions);
  const now = messageAdded(flow, place, { id, template: `own_${"0".repeat(24)}`, goes, late: "any" });
  return editing.allows(now) ? { id, now: editing.kept(now) } : null;
}

/** When a new message at a place may go: at once only where that is not midnight, as a wait in days ends. */
export const goesOpen = (to: Omit<AddTo, "tree">, place: string): NewMessage["goes"][] =>
  (["any_time", "from_reminder_hour"] as const).filter((goes) => {
    const blank = blankMessage(to, place, goes);
    return blank?.now.steps.some((step) => step.id === blank.id && step.kind === "message" && step.goes === goes);
  });

/** How late a new message at a place may still go. */
export function latesOpen(to: Omit<AddTo, "tree">, place: string): ReturnType<typeof latesOf> {
  const blank = blankMessage(to, place, "from_reminder_hour");
  return blank === null ? [] : latesOf(blank.now, blank.id);
}

/** Whether a new call may stand at a place, whatever it is to say. */
function takesCall({ flow, editing }: Omit<AddTo, "tree">, place: string): boolean {
  const blank = { id: "added_call", name: "-", tries: 1, hours_apart: 1, longest: { hours: 24 } } as const;
  return editing.allows(callAdded(flow, place, blank));
}

function withBranch({ flow, editing }: Omit<AddTo, "tree">, place: string): FlowDefinition | null {
  const [first] = asksOf(flow, place);
  const id = freshId("branch", editing.versions);
  return first === undefined
    ? null
    : branchAdded(flow, place, { id, paths: [{ when: [first], to: ON }], otherwise: ON });
}

/** The flow ended at a place; null where it ends there already, or may not. */
export function endingAt({ flow, editing }: Omit<AddTo, "tree">, place: string): FlowDefinition | null {
  const now = endedAt(flow, place, freshId("end", editing.versions));
  return editing.allows(now) ? now : null;
}

/** Sends the flow with something added; one it would not take goes nowhere, for a reason the form has words for. */
export const sendAdded = (
  editing: Editing,
  now: FlowDefinition | null,
  why = "unknown",
): ReturnType<Editing["send"]> => (editing.allows(now) ? editing.send(now) : Promise.resolve({ ok: false, code: why }));

/**
 * Sends a step whose words are kept already. Where someone changed the flow first, or no answer came, the flow is read
 * again under the form, so that the next press adds to it as it is now. A step in it by then is one an earlier press
 * added.
 */
export async function sendSaid(
  { flow, editing }: AddTo,
  isIt: (step: FlowDefinition["steps"][number]) => boolean,
  now: FlowDefinition | null,
  reread: () => Promise<void>,
): ReturnType<Editing["send"]> {
  if (flow.definition.steps.some(isIt)) return { ok: true, body: null };
  const answer = await sendAdded(editing, now, "held");
  if (!answer.ok && (answer.code === "superseded" || answer.code === "unconfirmed")) await reread();
  return answer;
}

/**
 * The kinds that may be added at a place. None in a flow whose messages go at once: nobody waits in it for the next.
 * `parts` are the flow's that could have another fall-off, given where many places are asked of.
 */
export function addsAt(to: AddTo, place: string, parts?: readonly string[]): AddKind[] {
  const { flow, editing } = to;
  if (answersOf(flow.id).length === 0 || openingAt(flow, place) === null) return [];
  return [
    ...(goesOpen(to, place).length > 0 ? (["message"] as const) : []),
    ...(takesCall(to, place) ? (["call"] as const) : []),
    ...(countsOpen(to, place).length > 0 ? (["wait"] as const) : []),
    ...(editing.allows(withBranch(to, place)) ? (["branch"] as const) : []),
    ...((parts ?? partsOpen(to)).includes(watchedAt(to, place)) ? (["fall"] as const) : []),
    ...(endingAt(to, place) === null ? [] : (["end"] as const)),
  ];
}

/** The places one of a kind may be put, each by its words. */
export const placesFor = (to: AddTo, kind: Exclude<AddKind, "fall">): (readonly [place: string, words: string])[] =>
  placesIn(to.flow, to.tree).filter(([place]) => addsAt(to, place, []).includes(kind));

/** Where the one button of a phone adds a kind first: after the flow's last message that takes one, else the last place. */
export function firstPlaceFor(
  kind: AddKind,
  adds: ReadonlyMap<string, readonly AddKind[]>,
  { steps }: FlowDefinition,
): string | undefined {
  const takes = (place: string): boolean => adds.get(place)?.includes(kind) ?? false;
  const message = steps.findLast((step) => step.kind === "message" && takes(step.id));
  return message?.id ?? [...adds.keys()].findLast((place) => takes(place));
}

/** Every place that takes something, with what it takes. */
export function addsIn(to: AddTo): ReadonlyMap<string, readonly AddKind[]> {
  const parts = partsOpen(to);
  const all = placesIn(to.flow, to.tree).map(([place]) => [place, addsAt(to, place, parts)] as const);
  return new Map(all.filter(([, kinds]) => kinds.length > 0));
}
