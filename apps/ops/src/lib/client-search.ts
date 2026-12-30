// A client search, kept in the history entry rather than the address, so Back finds its results and a number never
// reaches an address bar or a log. The people opened this session, their ids, names and where they stand alone, are
// kept in sessionStorage for the Clients page and the header's search, and cleared on sign-out.

import type { ClientRecord, ClientsFound } from "../api.ts";

/** The words searched for, and what they found; null until the search has answered. */
export interface KeptSearch {
  readonly text: string;
  readonly found: ClientsFound | null;
}

interface RecentClient {
  readonly id: string;
  readonly name: string;
  /** Their stage when opened; none for one kept before it was. */
  readonly stage?: ClientRecord["stage"];
  /** Whether Care have marked them not a client, which stands in the stage's place. */
  readonly notAClient?: boolean;
  /** Whether Clients lists them, having been fitted; none for one kept before it was. */
  readonly inClients?: boolean;
}

const SEARCH = "clientSearch";
const RECENT = "ops.recent-clients";
const RECENT_KEPT = 6;

/** The search this history entry holds, if it holds one. */
export function keptSearch(): KeptSearch | null {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null || !(SEARCH in state)) return null;
  const kept: unknown = (state as Record<string, unknown>)[SEARCH];
  if (typeof kept !== "object" || kept === null || !("text" in kept) || typeof kept.text !== "string") return null;
  const found = "found" in kept && typeof kept.found === "object" ? (kept.found as ClientsFound | null) : null;
  return { text: kept.text, found };
}

/** Keeps what a search found in this history entry, beside anything else the entry holds. */
export function keepSearch(search: KeptSearch): void {
  const state: unknown = window.history.state;
  const others = typeof state === "object" && state !== null ? state : {};
  window.history.replaceState({ ...others, [SEARCH]: search }, "");
}

/** Lets go of the search this history entry holds, once it is cleared. */
export function dropSearch(): void {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null || !(SEARCH in state)) return;
  window.history.replaceState({ ...state, [SEARCH]: undefined }, "");
}

const STAGES: readonly unknown[] = ["lead", "consulted", "fitted", "active"] satisfies ClientRecord["stage"][];

const isRecent = (each: unknown): each is RecentClient =>
  typeof each === "object" &&
  each !== null &&
  "id" in each &&
  typeof each.id === "string" &&
  "name" in each &&
  typeof each.name === "string" &&
  (!("stage" in each) || STAGES.includes(each.stage)) &&
  (!("inClients" in each) || typeof each.inClients === "boolean");

/** The clients opened this session, the latest first. Empty where the browser keeps nothing for a page. */
export function recentClients(): RecentClient[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(kept) ? kept.filter(isRecent) : [];
  } catch {
    return [];
  }
}

function keepRecent(clients: readonly RecentClient[]): void {
  try {
    sessionStorage.setItem(RECENT, JSON.stringify(clients.slice(0, RECENT_KEPT)));
  } catch {
    // A browser that keeps nothing for a page simply offers no recent clients.
  }
}

export function rememberClient(client: RecentClient): void {
  keepRecent([client, ...recentClients().filter((each) => each.id !== client.id)]);
}

/** One marked not a client from their chat, or the mark taken back: said so among those opened, where they are one. */
export function markRecent(id: string, notAClient: boolean): void {
  keepRecent(recentClients().map((each) => (each.id === id ? { ...each, notAClient } : each)));
}

/** One erased, or merged into another client's record, offered no more. */
export function forgetClient(id: string): void {
  keepRecent(recentClients().filter((each) => each.id !== id));
}

export function forgetClients(): void {
  try {
    sessionStorage.removeItem(RECENT);
  } catch {
    // Nothing was kept to forget.
  }
}
