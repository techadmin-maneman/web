// What a flow may start from and be only for, as ops choose them: the starts by group, which flows have each already,
// how often each may take someone, and whom a flow may be for (docs/decisions/0436-flows-as-data.md).

import { dayOfStart, mayBothTake, sharedStarts, type FlowEvent, type StartEvent } from "@rules/policy/flow-starts.ts";
import { conditionsOf, FLOW_AUDIENCE, type FlowDefinition, type OnlyFor } from "@rules/policy/flows.ts";
import { startWords as copy } from "../content/flow-making.ts";
import { AUDIENCE, EVENTS, FACTS, flowPage, ONCE_FOR } from "../content/flows.ts";
import { eitherWords, upper } from "./step-words.ts";

type Often = FlowDefinition["starts"][number]["often"];

/** The starts in the order of a client's time with us. */
export const START_GROUPS: Readonly<Record<keyof typeof copy.groups, readonly StartEvent[]>> = {
  people: ["number_left", "messaged_us", "tryon_done", "area_not_served", "area_opened", "site_booking_answered"],
  booking: ["visit_booked", "visit_moved", "move_proposed", "visit_cancelled", "booking_given_back"],
  day: [
    "technician_on_the_way",
    "technician_at_gate",
    "technician_running_late",
    "technician_arrived",
    "client_not_home",
    "no_show_ruled",
    "dispute_ruled",
  ],
  after: ["demo_done", "fit_done", "service_done", "own_patch_service_done"],
  coming: ["service_due", "credits_ending"],
  money: ["payment_asked", "payment_made", "nothing_to_pay", "refund_made"],
  clients: ["friend_fitted", "referral_ruled", "own_patch_marked", "batch_recalled"],
};

export const startName = (event: StartEvent): string => upper(EVENTS[event]);

interface Started {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
  readonly starts: readonly FlowEvent[];
  readonly only_for: readonly OnlyFor[];
}

/** The flows on now that start from an event. */
export const startedBy = (flows: readonly Started[], event: StartEvent): Started[] =>
  flows.filter(({ on, starts }) => on && starts.includes(event));

/** What is said beneath a start others have: those that may take the same person; undefined where none may. */
export function tooWords(flows: readonly Started[], event: StartEvent, only: readonly OnlyFor[]): string | undefined {
  const names = startedBy(flows, event)
    .filter((flow) => mayBothTake(only, flow.only_for))
    .map(({ name }) => name);
  return names.length === 0 ? undefined : copy.too(names);
}

interface Beside extends Started {
  readonly locked: boolean;
  readonly made: boolean;
}

/** What decides whom a flow takes. */
type Taking = Pick<FlowDefinition, "starts" | "only_for">;

export interface SharedStart<Other extends Beside> {
  readonly flow: Other;
  readonly events: readonly FlowEvent[];
  /** Whether it is chosen if the other stays on; a locked one always does. */
  readonly isAsked: boolean;
}

/**
 * The flows on that come to share a start with one as it goes on or is published, as the server asks of them
 * (src/domain/flows/sharing.ts): none it shared already with `was`, and no two that a release brought.
 */
export function sharedWith<Other extends Beside>(
  flows: readonly Other[],
  { id, made }: { readonly id: string; readonly made: boolean },
  { was, now }: { readonly was: Taking | null; readonly now: Taking },
): SharedStart<Other>[] {
  return flows.flatMap((flow) => {
    if (!flow.on || flow.id === id || (!made && !flow.made)) return [];
    const other = { starts: flow.starts.map((event) => ({ event })), only_for: flow.only_for };
    const before = was === null ? [] : sharedStarts(was, other);
    const events = sharedStarts(now, other).filter((event) => !before.includes(event));
    return events.length === 0 ? [] : [{ flow, events, isAsked: !flow.locked }];
  });
}

/** How often a start may take someone, the likeliest first: a visit moved a second time starts its flow again. */
export function oftenOf(event: StartEvent): readonly [Often, ...Often[]] {
  if (event === "visit_moved") return ["anew", "once_a_subject", "once_a_person", "every_time"];
  if (event === "visit_booked") return ["once_a_subject", "once_a_person", "every_time", "anew"];
  if (dayOfStart(event) !== null || ONCE_FOR[event] !== undefined) {
    return ["once_a_subject", "once_a_person", "every_time"];
  }
  return ["once_a_person", "every_time"];
}

/** How often, as it is chosen beside a start. */
export interface OftenDraft {
  readonly often: Often;
  /** The start chosen last, whose words it is offered in while another is typed. */
  readonly about: StartEvent;
  /** Whether it was picked by hand. */
  readonly isPicked: boolean;
}

export const NEW_OFTEN: OftenDraft = { often: oftenOf("visit_booked")[0], about: "visit_booked", isPicked: false };

/** Another start takes the likeliest it offers, but one picked by hand stays wherever that start offers it too. */
export function oftenAfter(draft: OftenDraft, event: StartEvent | null): OftenDraft {
  if (event === null || event === draft.about) return draft;
  const offered = oftenOf(event);
  const stays = draft.isPicked && offered.includes(draft.often);
  return { about: event, often: stays ? draft.often : offered[0], isPicked: stays };
}

export interface NamedLink {
  readonly id: string;
  readonly name: string;
}

/** What tells one choice of whom a flow is for from another. */
export const onlyKey = (only: OnlyFor): string => (typeof only === "string" ? only : `link:${only.came_by}`);

const OF_A_VISIT = ["demo", "a_fit", "a_service"] as const satisfies readonly OnlyFor[];
const isOfAVisit = (only: OnlyFor): boolean => OF_A_VISIT.some((each) => each === only);

/** One of whom a flow is for, in words; a link nothing names is said to be one. */
export function onlyName(only: OnlyFor, links: readonly NamedLink[]): string {
  if (typeof only !== "string") {
    const link = links.find(({ id }) => id === only.came_by);
    return link === undefined ? flowPage.cameByLink : copy.cameBy(link.name);
  }
  return only in AUDIENCE ? AUDIENCE[only as keyof typeof AUDIENCE] : FACTS[only as keyof typeof FACTS];
}

/** Whom a flow is for, as one line: all of these at once. */
export const onlyWords = (only: readonly OnlyFor[], links: readonly NamedLink[]): string =>
  only.length === 0
    ? flowPage.everyone
    : eitherWords(
        only.map((each) => onlyName(each, links)),
        "and",
      );

/** Whom a flow may be for: what a visit is for is asked only where every start is about one. */
export function onlyChoices(events: readonly StartEvent[], links: readonly NamedLink[]): readonly OnlyFor[] {
  const aboutVisits = events.length > 0 && events.every((event) => dayOfStart(event) === "visit");
  const all: readonly OnlyFor[] = [
    ...FLOW_AUDIENCE.filter((each) => !isOfAVisit(each)),
    ...OF_A_VISIT,
    ...links.map(({ id }) => ({ came_by: id })),
  ];
  return all.filter((only) => aboutVisits || !isOfAVisit(only));
}

/** One of whom a flow is for, from its key. */
export const onlyOf = (key: string): OnlyFor =>
  key.startsWith("link:") ? { came_by: key.slice("link:".length) } : (key as Exclude<OnlyFor, object>);

/** What one of several boxes offers: what is offered, and what it holds, that may be true of someone the others take. */
export const onlyBeside = (offered: readonly OnlyFor[], held: readonly string[], at: number): readonly OnlyFor[] => {
  const others = held.filter((key, each) => each !== at && key !== "");
  const own = held[at] ?? "";
  const all = own === "" || offered.some((only) => onlyKey(only) === own) ? offered : [onlyOf(own), ...offered];
  return all.filter((only) => !others.includes(onlyKey(only)) && mayBothTake(others.map(onlyOf), [only]));
};

/** Whether whom a flow is for is asked of a visit, by a flow with a start about none: it would take nobody by that one. */
export const asksOfNoVisit = ({ starts, only_for: only }: Taking): boolean =>
  only.some((each) => isOfAVisit(each) || each === "second_service") &&
  starts.some(({ event }) => dayOfStart(event) !== "visit");

type Start = FlowDefinition["starts"][number];

/** A flow with a start changed, taken out where there is no other in its place, or added past the last. */
export const startChanged = (flow: FlowDefinition, at: number, now: Start | null): FlowDefinition => ({
  ...flow,
  starts: flow.starts.toSpliced(at, 1, ...(now === null ? [] : [now])),
});

/** Whether a step asks about a start taken out, which could then never be so. */
export const asksOfLostStart = (was: FlowDefinition, now: FlowDefinition): boolean => {
  const lost = was.starts.map(({ event }) => event).filter((event) => !now.starts.some((each) => each.event === event));
  return now.steps.some((step) => conditionsOf(step).some((each) => "event" in each && lost.includes(each.event)));
};

/** The box's choices, everyone first. */
export const onlyOptions = (
  offered: readonly OnlyFor[],
  links: readonly NamedLink[],
): readonly (readonly [string, string])[] => [
  ["", flowPage.everyone],
  ...offered.map((only) => [onlyKey(only), onlyName(only, links)] as const),
];
