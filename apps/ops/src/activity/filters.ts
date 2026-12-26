// What Activity is narrowed to, kept in the page's address so a narrowed log can be linked to and opened again:
// "/activity?area=discount_codes&kind=deleted&from=2026-10-01" (activityPath). A value the API would refuse
// is left out, so a link typed wrong opens the whole log rather than an error.

import type { ActivityAction, ActivityAsked } from "../api.ts";
import { activity } from "../content/activity.ts";
import { actionWords } from "./sentence.ts";

export type Filters = Omit<ActivityAsked, "cursor">;
type ActorKind = NonNullable<Filters["actor_kind"]>;

const words = activity.filters;

/** A table's own names for its choices, in the order it lists them. */
const keysOf = <Key extends string>(named: Readonly<Record<Key, string>>) => Object.keys(named) as Key[];

const ACTORS: readonly ActorKind[] = keysOf(words.kinds);
const AREAS = keysOf(words.areas);
const KINDS = keysOf(words.done);
const ACTIONS: readonly ActivityAction[] = keysOf(activity.actions);

/** What the log calls what nobody did, which the list offers as one: a link of an earlier build's may name either. */
const UNMANNED = ["system", "service"];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Activity narrowed as asked, by the API's own names for each filter: "/activity" for the whole log,
 * "/activity?person=…" for one client's whole record.
 */
export function activityPath(asked: Readonly<Record<string, string | undefined>>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(asked)) {
    if (value !== undefined && value !== "") query.set(name, value);
  }
  const search = query.toString();
  return search === "" ? "/activity" : `/activity?${search}`;
}

/** What the address's query narrows the log to. */
export function filtersOf(search: string): Filters {
  const query = new URLSearchParams(search);
  const text = (name: string) => {
    const value = query.get(name)?.trim() ?? "";
    return value === "" ? undefined : value;
  };
  const date = (name: string) => {
    const value = query.get(name);
    return value !== null && DATE.test(value) ? value : undefined;
  };
  const actorKind = query.get("actor_kind") ?? "";
  return {
    actor_kind: UNMANNED.includes(actorKind) ? "automatic" : ACTORS.find((kind) => kind === actorKind),
    actor: text("actor"),
    action: ACTIONS.find((action) => action === query.get("action")),
    area: AREAS.find((area) => area === query.get("area")),
    kind: KINDS.find((kind) => kind === query.get("kind")),
    person: text("person"),
    visit: text("visit"),
    from: date("from"),
    to: date("to"),
    reads: query.get("reads") === "include" ? "include" : undefined,
  };
}

/** The query the API is asked with: only what is set. */
export function askedOf(filters: Filters, cursor?: string): ActivityAsked {
  const asked: ActivityAsked = {};
  for (const [name, value] of Object.entries(filters)) {
    if (typeof value === "string" && value !== "") Object.assign(asked, { [name]: value });
  }
  return cursor === undefined ? asked : { ...asked, cursor };
}

/** Whether anything narrows the log, beyond the record it stands on and the pages opened shown with it. */
export const narrows = ({ reads: _reads, ...filters }: Filters): boolean => Object.keys(askedOf(filters)).length > 0;

/** The member of staff picked: the only ones the list names, each by their e-mail. */
export const staffPicked = ({ actor }: Filters): string | undefined =>
  actor?.includes("@") === true ? actor : undefined;

const CLIENT = "activityClient";

/**
 * What the client narrowed to is called, as they were picked, their number where they have given no name: kept in the history entry beside the address, as a client's
 * search is (../lib/client-search.ts), so it never reaches an address bar or a log, and is there when Back returns.
 */
function clientNamed(person: string | undefined): string | null {
  const state: unknown = window.history.state;
  if (person === undefined || typeof state !== "object" || state === null || !(CLIENT in state)) return null;
  const kept: unknown = (state as Record<string, unknown>)[CLIENT];
  if (typeof kept !== "object" || kept === null || !("id" in kept) || !("name" in kept)) return null;
  return kept.id === person && typeof kept.name === "string" ? kept.name : null;
}

/** The history entry's state with the client picked, their ID and what they are called alone, or with none. */
export function withClient(client: { readonly id: string; readonly name: string } | null): unknown {
  const state: unknown = window.history.state;
  const others = typeof state === "object" && state !== null ? state : {};
  return { ...others, [CLIENT]: client === null ? null : { id: client.id, name: client.name } };
}

/** A filter with no list of its own in the bar, in words, as its chip says it: "Kabir Mehta", "Visit · 22000000". */
export interface Applied {
  readonly name: keyof Filters;
  readonly words: string;
}

/** The client picked, and what only a link narrows to: a visit, one action, a client or a technician as who did it. */
export function appliedOf(filters: Filters): Applied[] {
  const short = (id: string) => id.slice(0, 8);
  const applied: Applied[] = [];
  if (filters.person !== undefined)
    applied.push({
      name: "person",
      words: clientNamed(filters.person) ?? `${words.person} · ${short(filters.person)}`,
    });
  if (filters.visit !== undefined) applied.push({ name: "visit", words: `${words.visit} · ${short(filters.visit)}` });
  if (filters.action !== undefined) applied.push({ name: "action", words: actionWords(filters.action) });
  if (filters.actor !== undefined && staffPicked(filters) === undefined)
    applied.push({ name: "actor", words: `${words.who} · ${short(filters.actor)}` });
  return applied;
}

/** What the bar's Clear does, all of it taken off at once; nothing where nothing narrows. */
export const clearing = (filters: Filters, onApply: (filters: Filters) => void): (() => void) | undefined =>
  narrows(filters)
    ? () => {
        onApply({ reads: filters.reads });
      }
    : undefined;
