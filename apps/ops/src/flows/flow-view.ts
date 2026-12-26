// A flow as its page draws it, and what each part of the page does with the rest: a step opened, a path folded, a place
// gone to.

import { dayClock } from "@maneman/web-kit/dates";
import { lostAnswersIn, withKindsAnswers, type LostAnswer } from "@rules/policy/flow-kinds.ts";
import type { FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { timeOfMinute } from "@rules/policy/promotion-times.ts";
import type { components } from "../api-schema.ts";
import { flowPage } from "../content/flows.ts";
import type { Adding, AddKind } from "./adding.ts";
import type { Editing } from "./editing.ts";
import type { FlowTree } from "./flow-tree.ts";

/** As the API answers it. */
export type Flow = components["schemas"]["Flow"];
type Message = Extract<FlowStep, { kind: "message" }>;

export interface FlowView extends Omit<Flow, "links"> {
  readonly links: readonly { readonly setting: string; readonly key?: string; readonly value: number | null }[];
  /** The version drawn, each call finding out what its kind does now. */
  readonly definition: FlowDefinition;
  /** As a release last brought it. */
  readonly brought?: FlowDefinition | undefined;
  /**
   * Whether something is out of order: two waits of a draft, as what else is wrong with it is said where it stands and
   * as it is published; anything in the version in force, or in what the list tells of.
   */
  readonly isOutOfOrder: boolean;
  /** The waits of the version drawn that end after the one they should come before. */
  readonly swapped: Flow["versions"][number]["swapped"];
  /** Whether a draft is drawn that changes anything, what it takes out included. */
  readonly isChanged: boolean;
  /** What the draft drawn changes: a step by its id, a path as `path:<id>`, a fall-off as `fall:<id>`. */
  readonly changed: ReadonlySet<string>;
  /** What its branches ask after that their calls do not find out. */
  readonly lost: readonly LostAnswer[];
}

export type Shown = "draft" | "live";

type Change = NonNullable<Flow["draft_state"]>["changes"][number];

/** Where a change shows; null for what is no longer there to mark, and for the start. */
function changedAt({ steps }: FlowDefinition, change: Change): string | null {
  if ("aside" in change) return `path:aside:${change.aside}`;
  if ("fall" in change) return change.change === "fall_removed" ? null : `fall:${change.fall}`;
  if (change.change === "removed" || change.step === null) return null;
  if (!("path" in change) || change.change === "path_removed") return change.step;
  const isBranch = steps.some(({ id, kind }) => id === change.step && kind === "branch");
  return isBranch ? `path:${change.step}:${String(change.path ?? "else")}` : change.step;
}

/** The draft where there is one and it is asked for, else the version in force; null where it cannot be read. */
export function viewOf(flow: Flow, shown: Shown): FlowView | null {
  const draft = shown === "draft" ? flow.versions.find((each) => each.published_at === null) : undefined;
  const version = draft ?? flow.versions.find((each) => each.version === flow.version) ?? flow.versions[0];
  const kept = version?.definition ?? null;
  if (version === undefined || kept === null) return null;
  const definition = withKindsAnswers(kept, new Map(flow.call_kinds.map(({ id, finds }) => [id, finds])));
  // The rows' own shape: an optional key the API leaves out is left out here.
  const links = flow.links.map(({ setting, key, value }) => ({
    setting,
    value,
    ...(key === undefined ? {} : { key }),
  }));
  const changes = draft === undefined ? [] : (flow.draft_state?.changes ?? []);
  const brought = flow.versions.find((each) => each.published_at !== null && each.published_by === null);
  return {
    ...flow,
    links,
    definition,
    brought: brought?.definition ?? undefined,
    isOutOfOrder: (draft === undefined ? [...version.problems, ...flow.problems] : version.swapped).length > 0,
    swapped: version.swapped,
    isChanged: changes.length > 0,
    changed: new Set(changes.map((change) => changedAt(definition, change)).filter((at) => at !== null)),
    lost: lostAnswersIn(definition),
  };
}

export const isSwapped = ({ swapped }: FlowView, id: string): boolean => swapped.some(({ step }) => step === id);

/** What a step may not change: all of it, or its time and place; null for one with no lock of its own. */
export const lockOf = (flow: FlowView, step: string): "all" | "place" | null =>
  flow.locked || flow.step_locks === null ? "all" : (flow.step_locks[step] ?? null);

export const messageOf = (flow: FlowView, step: Message): Flow["messages"][number] | undefined =>
  flow.messages.find(({ template }) => template === step.template);

/** The hours a promotional message goes in, as they are said, and when those waiting for them get it; null for any other. */
export function hoursOf(flow: FlowView, step: Message) {
  if (messageOf(flow, step)?.promotional !== true) return null;
  const { opens, closes, now } = flow.promotion_hours;
  const [from, to] = [dayClock(timeOfMinute(opens)), dayClock(timeOfMinute(closes))];
  // One that goes from the reminder hour waits for that, whichever hours are on.
  const isHeld = !now && step.goes === "any_time" && (flow.waiting[step.id] ?? 0) > 0;
  return { from, to, until: isHeld ? from : null };
}

/** What a message says in English: a sign-in code's words are WhatsApp's own, and one no template is known for has none. */
export const wordsOf = (said: Flow["messages"][number] | undefined): string =>
  said === undefined ? "" : (said.en?.body ?? flowPage.code);

/** What is chosen on the page: the start, a step, a path or a fall-off, each by its id. */
export type Chosen =
  | { readonly kind: "start" }
  | { readonly kind: "step"; readonly id: string }
  | { readonly kind: "path"; readonly id: string }
  | { readonly kind: "fall"; readonly id: string };

export interface FlowPage {
  readonly flow: FlowView;
  readonly tree: FlowTree;
  /** What may be changed; null where the page only reads. */
  readonly editing: Editing | null;
  /** Reads the flow again, once something kept outside it, as a message's words, has changed. */
  readonly reread: () => Promise<void>;
  readonly chosen: Chosen | null;
  /** Opens it; null closes what is open. */
  readonly choose: (chosen: Chosen | null) => void;
  /** What each place takes, by the place; empty where the page only reads. */
  readonly adds: ReadonlyMap<string, readonly AddKind[]>;
  /** Each place in words. */
  readonly places: ReadonlyMap<string, string>;
  readonly adding: Adding | null;
  /** Opens the drawer of what is to be added, in place of what is open; null closes it. */
  readonly add: (adding: Adding | null) => void;
  /** The paths folded, by id. */
  readonly folded: ReadonlySet<string>;
  readonly fold: (path: string) => void;
  /** The step last gone to, ringed where it stands. */
  readonly lit: string | null;
  readonly go: (step: string) => void;
}

export const isChosen = ({ chosen }: FlowPage, kind: Chosen["kind"], id: string): boolean =>
  chosen !== null && chosen.kind === kind && chosen.kind !== "start" && chosen.id === id;
