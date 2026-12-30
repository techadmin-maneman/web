// An entry in the log as a sentence: who, what they did, and the record it touched where the words name it, "Sandeep
// Yadav closed the visit for Neha Kapoor". Apart from ./ActivityScreen.tsx, so the node tests read it and the file.

import { ROUTE_NEEDS } from "@rules/policy/console-routes.ts";
import { indiaDate, indiaTimeOf } from "@maneman/web-kit/dates";
import type { components } from "../api-schema.ts";
import { activity } from "../content/activity.ts";
import { shell } from "../content/shell.ts";
import { staffName } from "../lib/who.ts";
import {
  CLIENT_LOOKS,
  CONSOLE_CALLS,
  DEMO_BOOKED_ON_A_CALL,
  DONE,
  ONE_CODE_MADE,
  OWN_DATA_EXPORTED,
  REMEDY_PAST_LIMIT,
  SESSION_CALLS,
} from "../content/activity-sentences.ts";
import { recordNamed, type Named } from "./record-names.ts";

type Entry = components["schemas"]["ActivityEntry"];

const copy = activity;

export interface Sentence {
  readonly who: Named;
  /** What was done: the words before the record's name, the name, and the words after it. */
  readonly before: string;
  readonly named: Named | null;
  readonly after: string;
  readonly refused: boolean;
}

const PLACE = "{name}";

const TEMPLATES = Object.keys(ROUTE_NEEDS).map((key) => {
  const [method = "", template = ""] = key.split(" ");
  return { method, template, pattern: new RegExp(`^${template.replace(/\{[^}]+\}/g, "[^/]+")}$`) };
});

/** The route a call reached, "/api/tech/jobs/{id}/outcome": as the log names it, else from its path. */
export function routeOf(detail: Entry["detail"]): { readonly method: string; readonly route: string } | null {
  const method = typeof detail?.method === "string" ? detail.method : "";
  if (typeof detail?.route === "string") return { method, route: detail.route.replace(/:(\w+)/g, "{$1}") };
  if (typeof detail?.path !== "string") return null;
  const path = detail.path;
  const known = TEMPLATES.find((each) => each.method === method && each.pattern.test(path));
  return { method, route: known?.template ?? path.replace(/[0-9a-f-]{36}/g, "{id}") };
}

const CALLS: Readonly<Record<string, Readonly<Partial<Record<string, string>>>>> = {
  "ops.call": CONSOLE_CALLS,
  "client.call": SESSION_CALLS,
  "tech.call": SESSION_CALLS,
};

/** A call that only read: a page opened, a client's record or a visit where it names one. */
function readOf(entry: Entry): string {
  if (entry.subject?.kind === "person") {
    const call = routeOf(entry.detail);
    const look = call === null ? undefined : CLIENT_LOOKS[`${call.method} ${call.route}`];
    return look ?? copy.opened.record;
  }
  if (entry.subject?.kind === "appointment") return copy.opened.visit;
  return copy.opened.page[entry.surface];
}

/** The words for what an entry's own detail says more of than its action does; null for the rest. */
function saidMoreOf({ action, actor, detail }: Entry): string | null {
  // A remedy given past the limit, its giver's approval with it.
  if (action === "remedy.give" && detail?.past_limit === true) return REMEDY_PAST_LIMIT;
  if (action === "discount_code.make" && detail?.count === 1) return ONE_CODE_MADE;
  if (action === "visit.book" && typeof detail?.call === "string") return DEMO_BOOKED_ON_A_CALL;
  if (action === "data.export" && actor.kind === "client") return OWN_DATA_EXPORTED;
  return null;
}

/** What was done, with the place for the record's name: by the call made, else by the action logged. */
function phraseOf(entry: Entry): string {
  const calls = CALLS[entry.action];
  if (calls !== undefined) {
    const call = routeOf(entry.detail);
    // A call that only asked what it would do read the terms, and changed nothing.
    if (entry.detail?.asks === true) return readOf(entry);
    const said = call === null ? undefined : calls[`${call.method} ${call.route}`];
    if (said !== undefined) return said;
    if (call?.method === "GET" || /\/(find|search)$/.test(call?.route ?? "")) return readOf(entry);
  }
  const more = saidMoreOf(entry);
  if (more !== null) return more;
  // The log keeps actions an earlier build wrote under names this one no longer has words for.
  return Object.hasOwn(DONE, entry.action) ? DONE[entry.action] : entry.action;
}

/** The actor of what the assistant did on a call (src/domain/leads/call-lead.ts). */
const ON_CALLS = "calls";

/**
 * Who made the entry: a client or a technician by name, with their page; staff by name; our assistant on a call; any other
 * job of ours as System.
 */
function whoOf(actor: Entry["actor"]): Named {
  if (actor.kind === "client") return { words: actor.name ?? copy.aClient, opens: { kind: "client", id: actor.id } };
  if (actor.kind === "technician")
    return { words: actor.name ?? actor.id, opens: { kind: "technician", id: actor.id } };
  if (actor.kind === "system")
    return { words: actor.id === ON_CALLS ? shell.assistant : shell.serviceToken, opens: null };
  // A member of staff by their name, as the redesign names them, where the log has only their e-mail.
  return { words: actor.name ?? (actor.id.includes("@") ? staffName(actor.id) : actor.id), opens: null };
}

/** A client's records, which a client's own entry never names: their words say "their". */
const THEIRS = new Set(["person", "client", "appointment", "visit", "hold", "slot_hold"]);

/** Whether the record is the actor's own, which their sentence never names after their name: their kit, their visit. */
function theirOwn(subject: NonNullable<Entry["subject"]>, actor: Entry["actor"]): boolean {
  if (subject.id === actor.id) return true;
  return actor.kind === "client" && (THEIRS.has(subject.kind) || subject.label === actor.name);
}

/** What the entry touched, by the name its sentence gives it; none where the record is the actor's own, or has none. */
function namedIn(entry: Entry): Named | null {
  return entry.subject !== null && theirOwn(entry.subject, entry.actor) ? null : recordNamed(entry);
}

/** The entry as a sentence. Where the record has no name to give, its place goes, and a word that led to it. */
export function sentenceOf(entry: Entry): Sentence {
  const phrase = phraseOf(entry);
  const who = whoOf(entry.actor);
  const refused = entry.detail?.refused !== undefined;
  const at = phrase.indexOf(PLACE);
  if (at === -1) return { who, before: phrase, named: null, after: "", refused };
  const named = namedIn(entry);
  if (named === null) {
    const before = phrase.slice(0, at).replace(/\s*\b(for|of|on|to|from|with|at|in|by)?\s*$/, "");
    return { who, before, named: null, after: phrase.slice(at + PLACE.length), refused };
  }
  return { who, before: phrase.slice(0, at), named, after: phrase.slice(at + PLACE.length), refused };
}

/** The sentence as words alone, as the file writes it. */
export const sentenceText = (sentence: Sentence): string =>
  `${sentence.who.words} ${sentence.before}${sentence.named?.words ?? ""}${sentence.after}`.trim();

/** An action's name; one an earlier build logged, by its code. */
export const actionWords = (action: Entry["action"]): string =>
  Object.hasOwn(copy.actions, action) ? copy.actions[action] : action;

/** The entries as the file's rows: the sentence, then what a row's details show, one column each. */
export function csvRows(entries: readonly Entry[]): string[][] {
  const columns = copy.columns;
  const head = [
    columns.when,
    columns.who,
    columns.whoIs,
    columns.from,
    columns.what,
    columns.action,
    columns.call,
    columns.path,
    columns.record,
    columns.recordName,
    columns.recordId,
    columns.refused,
  ];
  return [
    head,
    ...entries.map((entry) => {
      const sentence = sentenceOf(entry);
      const call = routeOf(entry.detail);
      return [
        `${indiaDate(entry.at)} ${indiaTimeOf(entry.at)}`,
        // A member of staff by their e-mail, which a spreadsheet can sort and match; the sentence names them.
        entry.actor.kind === "staff" ? entry.actor.id : sentence.who.words,
        copy.actors[entry.actor.kind],
        copy.surfaces[entry.surface],
        sentenceText(sentence),
        actionWords(entry.action),
        call === null ? "" : `${call.method} ${call.route}`,
        typeof entry.detail?.path === "string" ? entry.detail.path : "",
        entry.subject === null ? "" : (copy.kinds[entry.subject.kind] ?? entry.subject.kind),
        entry.subject?.label ?? "",
        entry.subject?.id ?? "",
        sentence.refused ? copy.yes : "",
      ];
    }),
  ];
}
