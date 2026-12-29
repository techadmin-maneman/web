// Whoever places our AI calls (docs/decisions/0441-calls-in-the-flows.md), behind one interface. A provider's own names,
// statuses and IDs stay in its own file beside this one: everything else knows a call by our reference and our results.

import type { CallingSettings } from "../../config/calling-settings.ts";
import type { ReadFor } from "../../policy/call-agents.ts";
import type { LineAnswer } from "../../policy/call-scores.ts";
import type { Passed } from "../../policy/calls-to-us.ts";
import type { CallResult, Spoke } from "../../policy/calls.ts";
import type { Ask } from "../../policy/flow-asks.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AgentKeeper } from "./agents.ts";
import { createBolnaAgents } from "./bolna-agents.ts";
import type { AsksUs } from "./bolna-line.ts";
import { createBolnaCalling } from "./bolna.ts";
import { isItsAddress, ITS_NAME } from "./bolna-heard.ts";
import { createStubCalling } from "./stub.ts";

/** The version of an agent a call is to go by, as the provider names both. */
export interface AgentVersion {
  readonly id: string;
  readonly version: string;
}

export interface CallToPlace {
  /** Ours, for this one try: what the provider is asked to give back with whatever it tells of the call. */
  readonly reference: string;
  /** The kind of call it is, whose agent places it; null for a step that names none. */
  readonly kind: string | null;
  /** Null where we have none, or its kind is not told it. */
  readonly firstName: string | null;
  readonly mobileE164: string;
  readonly language: "en" | "hi";
  readonly script: string;
  readonly asks: readonly Ask[];
  /** What its kind says of the person (src/policy/call-told.ts), as the agent is given it; empty where that is nothing. */
  readonly about: string;
}

/**
 * `unknown` where no answer came: the call may have been placed, so it is never placed again. `no_agent` where nobody
 * was called as its kind has none: `missing` is the one the provider no longer has, null where we have none either.
 * `key_refused` is of our key, whoever was to be called.
 */
type PlacedCall =
  | { readonly state: "placed"; readonly id: string; readonly kindVersion: number | null }
  | { readonly state: "refused"; readonly code: string }
  | { readonly state: "no_agent"; readonly missing: AgentInUse | null }
  | { readonly state: "key_refused" }
  | { readonly state: "unknown" };
/** The same of a call by a version named: `gone` where the provider no longer has that. */
export type PlacedTry =
  | { readonly state: "placed"; readonly id: string }
  | { readonly state: "refused"; readonly code: string }
  | { readonly state: "gone" }
  | { readonly state: "key_refused" }
  | { readonly state: "unknown" };

/**
 * Whether calls of a kind are read for a wish not to be called. `no` names the agent they would go by: that was taken
 * out of it at the provider, or it is not there.
 */
export type StopHeard =
  | { readonly state: "yes" }
  | { readonly state: "no"; readonly agent: AgentInUse }
  | { readonly state: "key_refused" | "not_known" };

export interface Turn {
  readonly who: "assistant" | "person";
  readonly said: string;
}

/** Who made a call to us. */
export interface HeardFrom {
  /** Null where the number was hidden, or is not whole. */
  readonly mobileE164: string | null;
  /** Whether Care took it once it was passed to them; null where it was not passed. */
  readonly passed: Passed | null;
  /** When it began; null where that is not told. */
  readonly at: Date | null;
}

/** What they told us on it that is none of its kind's own answers, as the provider gave it, not checked yet. */
export interface ToldUs {
  /** Of something wrong with the patch they wear. */
  readonly problem: boolean;
  /** When they asked to be called back, "2026-10-05" and "16:30". */
  readonly day: string | null;
  readonly time: string | null;
  /** A number to reach them on, as it was heard. */
  readonly number: string | null;
}

/** A call to us just taken, that the provider asks us about: its ID of the call and the agent, and the number shown. */
export interface CallerAsked {
  readonly id: string;
  readonly agent: string;
  /** Null where none is shown, or it is not whole. */
  readonly mobileE164: string | null;
}

/** What the agent is told of whoever calls, before it speaks. */
export interface CallerTold {
  /** Null where we have none, or the kind is not told it. */
  readonly firstName: string | null;
  /** What it may know of them (src/policy/call-told.ts). */
  readonly about: string;
  /** Whether they can be passed to Care now. */
  readonly isCareThere: boolean;
  /** Ours for this call, which is given back with whatever is asked of us on it; null where it is not written down. */
  readonly reference: string | null;
}

/** How a provider asks us what its agent is told of a call to us. */
export interface CallerLookup {
  /** Whether it asks from this address; one it never asks from is somebody with our token. */
  isItsAddress(address: string | null): boolean;
  /** Whether two IDs are of one agent, however each is written. */
  isSame(one: string, other: string): boolean;
  /** Which call it asks about; null for what is no such question. */
  read(query: Readonly<Record<string, string | undefined>>): CallerAsked | null;
  answer(told: CallerTold): Readonly<Record<string, string>>;
}

/** A stretch of the calls made to one agent of ours, a page at a time from 1. */
export interface CallsAsked {
  /** The provider's ID of the agent. */
  readonly agent: string;
  readonly from: Date;
  readonly to: Date;
  readonly page: number;
}
/** One of them, over or not; what became of it is read by its ID. */
export interface CallHeard {
  readonly id: string;
  readonly mobileE164: string | null;
  readonly at: Date;
}
export interface CallsHeard {
  readonly calls: readonly CallHeard[];
  /** How many of those listed could not be read. */
  readonly unread: number;
  readonly hasMore: boolean;
}

export interface EndedCall {
  readonly state: "ended";
  /** Both null or missing for a call we placed. */
  readonly heardFrom?: HeardFrom | null;
  readonly toldUs?: ToldUs | null;
  /** The reference the provider holds; null where it gives none back. */
  readonly reference: string | null;
  readonly result: CallResult;
  /** How long they spoke; 0 where nobody did. */
  readonly seconds: number;
  readonly transcript: readonly Turn[];
  readonly note: string | null;
  /** As the provider gave them, not checked yet against what was asked (../../policy/calls.ts). */
  readonly answers: Readonly<Record<string, unknown>>;
  /** The first name they gave as their own, as it was heard and not checked yet; null or missing where none was. */
  readonly saidName?: string | null;
  /** Who spoke; null or missing where that is not known. */
  readonly spoke?: Spoke | null;
  readonly scored: Scored;
  /** What it cost, in US cents; null or missing where that is not told. */
  readonly costCents?: number | null;
}

/** How a call did by its kind's scorecard, as the provider answered it. */
export interface Scored {
  /** Each line answered, by its key; one with no answer that fits is not known. */
  readonly lines: Readonly<Record<string, LineAnswer>>;
  /** The rules it broke, by their place in the kind's list. */
  readonly broken: readonly number[];
  /** Why, as the provider's reader put it: by a line's key, or a rule's place. One it gave no reason for is missing. */
  readonly why?: {
    readonly lines: Readonly<Record<string, string>>;
    readonly broken: Readonly<Record<number, string>>;
  };
}

/** `unread` where the provider could not be asked, or gave what cannot be read. */
export type CallNow = EndedCall | { readonly state: "under_way" } | { readonly state: "unread" };

/** Which call a provider's message is about, and nothing else of it: what became of the call is read back. */
export interface CallNews {
  readonly id: string;
  readonly reference: string | null;
}

/** A call whose placing was never answered, by what the provider may know it by. */
export interface LostCall {
  readonly reference: string;
  /** The provider's ID of the agent it went by. */
  readonly agent: string;
  readonly mobileE164: string;
  readonly placedAt: Date;
}

export interface CallingProvider {
  /** As CALLING_PROVIDER names it: which of them holds a call placed before a change of provider. */
  readonly name: string;
  /** The kinds of call it can place one of now: those whose agent is ready. Null where it needs no agent. */
  kindsReady(): Promise<readonly string[] | null>;
  /** Asked of the provider before any call of a kind is placed: a wish nobody would hear is worse than a call that waits. */
  hearsStop(kind: string): Promise<StopHeard>;
  place(call: CallToPlace): Promise<PlacedCall>;
  /**
   * Rings one of the team by a version that may not be live (src/domain/calls/ringing-tries.ts), which nothing else may:
   * a client's call goes by what is live, whatever its caller asks.
   */
  placeTry(call: Omit<CallToPlace, "kind">, agent: AgentVersion): Promise<PlacedTry>;
  /**
   * Looks among the calls the provider has for one whose placing was never answered: its ID of each it may be, by our
   * reference, or by the number and the time where it gives none back. Null where it did not say.
   */
  find(call: LostCall): Promise<readonly string[] | null>;
  /** The calls made to us in a stretch of time; null where it did not say. */
  heard(asked: CallsAsked): Promise<CallsHeard | null>;
  /** Stops one the provider has not dialled yet; whether it did. */
  stop(id: string): Promise<boolean>;
  /** What became of it, its answers and score by what its version `asked`; null where that is not known. */
  read(id: string, asked: ReadFor | null): Promise<CallNow>;
  /** What the provider posts to us; null for a body that names no call. */
  newsOf(body: unknown): CallNews | null;
  /** Missing where it asks us nothing as a call comes in. */
  readonly callers?: CallerLookup;
}

/** The agent new calls of a kind go by, as we keep it (src/domain/calls/call-agents.ts). */
export interface AgentInUse extends AgentVersion {
  readonly kind: string;
  readonly kindVersion: number;
}
export type AgentsInUse = () => Promise<readonly AgentInUse[]>;

/** Whoever the one test call goes by (src/routes/hooks/call-bookings.tests.ts), while CALLING_PROVIDER is still "none". */
export const TEST_CALL_BY = { name: ITS_NAME, isItsAddress } as const;

/** Whoever CALLING_PROVIDER names; null for "none", where no call is placed. */
export function createCallingProvider(
  provider: string,
  settings: CallingSettings | null,
  deps: VendorFetchDependencies & { readonly agents: AgentsInUse },
): CallingProvider | null {
  if (provider === "bolna" && settings !== null) return createBolnaCalling(settings, deps);
  if (provider === "stub") return createStubCalling();
  return null;
}

/** Whoever CALL_AGENTS_PROVIDER names, to keep our agents at; null for "none". It places no call. */
export const createAgentKeeper = (
  provider: string,
  settings: (Pick<CallingSettings, "apiKey"> & { readonly environment: string; readonly asks: AsksUs | null }) | null,
  deps: VendorFetchDependencies,
): AgentKeeper | null => (provider === "bolna" && settings !== null ? createBolnaAgents(settings, deps) : null);
